import {authoredJarrellForestColliderCandidates} from './jarrell-terrain-reference.mjs';
import {createJarrellDryRegionPrototype} from './jarrell-dry-region-prototype.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createPrivatePlayerResources} from './private-player-resources.mjs';

const ROOM='preview-player-resources-fixture', STORAGE_ROOM='preview-personal-storage-fixture';
const MAX_GAP=100, RANGE=5, FOREST_LOG_INDEX=2;
const deny=reason=>({ok:false,reason});

// The protected room owns this runtime, including tick cadence and the site
// configuration. Session commands carry direction or an interaction intent.
export function createPrivateForestGatheringRuntime({
 storage,spawn,resolveOwner,resolveItem,resolveSeed,
 gatherMs,regrowthTickMs,clock=Date.now,newId=()=>crypto.randomUUID(),
}={}){
 const site=authoredJarrellForestColliderCandidates().filter(site=>site.kind==='fallenLog')[FOREST_LOG_INDEX];
 if(!site||!Number.isSafeInteger(gatherMs)||gatherMs<MAX_GAP||
    !Number.isSafeInteger(regrowthTickMs)||regrowthTickMs<MAX_GAP||
    [resolveOwner,resolveItem,resolveSeed,clock,newId].some(fn=>typeof fn!=='function'))
  throw Error('Explicit protected forest gathering configuration required');
 const {x,z}=site;
 const {collision,sampleWalkableGround}=createJarrellDryRegionPrototype({
  roomId:ROOM,bounds:{minX:x-30,maxX:x+30,minZ:z-30,maxZ:z+30},
 });
 const movement=new ServerGroundMovement({roomId:ROOM,clock,spawn,collision,sampleWalkableGround});
 const sessions=new Map(),casts=new Map();
 let tickProof=null,actionProof=null,nextGrowthTick=null,busy=false;
 function verified(sessionId){
  const owner=resolveOwner(sessionId,ROOM);
  return owner?.registered===true&&owner.actorType==='player'&&owner.sessionId===sessionId&&
   owner.roomId===ROOM&&typeof owner.accountId==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(owner.accountId)
   ? owner.accountId:null;
 }
 function owner(sessionId,roomId){
  const accountId=sessions.get(sessionId);
  return accountId&&verified(sessionId)===accountId
   ? {sessionId,roomId,accountId,registered:true,actorType:'player'}:null;
 }
 function contact(sessionId,now){
  const snapshot=movement.trustedSnapshot(sessionId,ROOM);
  return owner(sessionId,ROOM)&&snapshot&&now>=snapshot.observedAtMs&&
   now-snapshot.observedAtMs<=MAX_GAP&&Math.hypot(snapshot.position.x-x,snapshot.position.z-z)<=RANGE
   ? snapshot.observedAtMs:null;
 }
 function resolveAction(sessionId,actionId,roomId){
  return actionProof?.sessionId===sessionId&&actionProof.actionId===actionId&&
   owner(sessionId,roomId)?.accountId===actionProof.accountId&&contact(sessionId,clock())!==null
   ? {...actionProof,roomId}:null;
 }
 const inventory=createPrivatePersonalStorage({
  roomId:STORAGE_ROOM,storage,resolveOwner:owner,resolveItem,resolveSeed,resolveTransfer:()=>null,
  resolveResourceMaterial:resolveAction,
 });
 const resources=createPrivatePlayerResources({
  roomId:ROOM,storage,resolveOwner:owner,resolveAction,
  resolveTick:id=>tickProof?.tickId===id?tickProof:null,
  materialAward:inventory.applyResourceMaterialInTransaction,
 });
 function join(sessionId){
  const accountId=verified(sessionId);
  if(!accountId||[...sessions.values()].includes(accountId))return deny('unverified-resource-owner');
  const joined=movement.join(sessionId);
  if(joined.ok)sessions.set(sessionId,accountId);
  return joined;
 }
 function leave(sessionId){
  sessions.delete(sessionId);
  casts.delete(sessionId);
  movement.disconnect(sessionId);
  if(!sessions.size)nextGrowthTick=null;
 }
 function begin(sessionId){
  const now=clock(),observedAt=contact(sessionId,now);
  if(observedAt===null)return deny('unverified-resource-contact');
  if(casts.has(sessionId))return deny('already-gathering');
  casts.set(sessionId,{now,observedAt,startedAt:now});
  return {ok:true};
 }
 async function tick(){
  if(busy)return deny('resource-tick-in-progress');
  busy=true;
  try{
   for(const sessionId of sessions.keys())if(!owner(sessionId,ROOM))leave(sessionId);
   const moved=movement.tick();
   if(!moved.ok)return moved;
   const now=clock(),awards=[];
   for(const [sessionId,cast] of casts){
    const observedAt=contact(sessionId,now);
    if(observedAt===null||now<cast.now||now-cast.now>MAX_GAP||
       (now>cast.now&&observedAt<=cast.observedAt)){
     casts.delete(sessionId);
     awards.push({sessionId,result:deny('gathering-interrupted')});
     continue;
    }
    cast.now=now;
    cast.observedAt=observedAt;
    if(now-cast.startedAt<gatherMs)continue;
    casts.delete(sessionId);
    const world=await resources.inspect(sessionId);
    if(!world.ok){awards.push({sessionId,result:world});continue}
    actionProof={sessionId,accountId:sessions.get(sessionId),actionId:newId(),action:'gather',
     site:'forest-log',revision:world.revision,completed:true,inRangeThroughout:true,verified:true};
    try{awards.push({sessionId,result:await resources.act(sessionId,actionProof.actionId)})}
    finally{actionProof=null}
   }
   const [sessionId]=sessions.keys();
   if(sessionId!==undefined){
    nextGrowthTick??=now+regrowthTickMs;
    if(now>=nextGrowthTick){
     const world=await resources.inspect(sessionId);
     if(!world.ok)return {...world,awards};
     tickProof={roomId:ROOM,tickId:newId(),sequence:world.tick+1};
     try{
      const advanced=await resources.advance(tickProof.tickId);
      if(!advanced.ok)return {...advanced,awards};
     }finally{tickProof=null}
     nextGrowthTick=now+regrowthTickMs;
    }
   }
   return {ok:true,awards};
  }finally{busy=false}
 }
 return Object.freeze({
  join,leave,begin,tick,inspect:resources.inspect,inspectBackpack:inventory.inspect,
  initializeBackpack:inventory.initialize,
  input:(sessionId,input)=>owner(sessionId,ROOM)?movement.input(sessionId,input):deny('unverified-resource-owner'),
  site:Object.freeze({x,z}),reviewedForProduction:false,
 });
}
