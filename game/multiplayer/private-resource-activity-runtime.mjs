import {authoredJarrellForestColliderCandidates} from './jarrell-terrain-reference.mjs';
import {createJarrellDryRegionPrototype} from './jarrell-dry-region-prototype.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createPrivatePlayerResources} from './private-player-resources.mjs';

const ROOM='preview-player-resources-fixture', STORAGE_ROOM='preview-personal-storage-fixture';
const MAX_GAP=100, RANGE=5;
const TERRACE_PLOT=Object.freeze({x:552,z:322});
const deny=reason=>({ok:false,reason});

// The protected room owns this runtime, including tick cadence and the site
// configuration. Session commands carry direction or an interaction intent.
export function createPrivateResourceActivityRuntime({
 storage,spawn,terraceSpawn=null,resolveOwner,resolveItem,resolveSeed,
 gatherMs,regrowthTickMs,clock=Date.now,newId=()=>crypto.randomUUID(),
}={}){
 const site=authoredJarrellForestColliderCandidates().find(site=>site.kind==='fallenLog'&&site.x===0&&site.z===697);
 if(!site||!Number.isSafeInteger(gatherMs)||gatherMs<MAX_GAP||
    !Number.isSafeInteger(regrowthTickMs)||regrowthTickMs<MAX_GAP||
    [resolveOwner,resolveItem,resolveSeed,clock,newId].some(fn=>typeof fn!=='function'))
  throw Error('Explicit protected forest gathering configuration required');
 function createRegion({x,z},origin){
  const {collision,sampleWalkableGround}=createJarrellDryRegionPrototype({
   roomId:ROOM,bounds:{minX:x-30,maxX:x+30,minZ:z-30,maxZ:z+30},
  });
  return {x,z,movement:new ServerGroundMovement({roomId:ROOM,clock,spawn:origin,collision,sampleWalkableGround})};
 }
 const regions=new Map([['forest-log',createRegion(site,spawn)]]);
 if(terraceSpawn!==null)regions.set('farm-plot',createRegion(TERRACE_PLOT,terraceSpawn));
 const sessions=new Map(),activities=new Map();
 let tickProof=null,actionProof=null,actionAdmission=null,nextGrowthTick=null,growthPending=null,busy=false;
 // Only this isolated runtime mutates the resource ledger. Null requires
 // a durable read after construction or the last session leaving.
 const rememberGrowth=world=>{if(world?.ok)growthPending=!world.woodReady||world.plot==='growing'};
 function verified(sessionId){
  const owner=resolveOwner(sessionId,ROOM);
  return owner?.registered===true&&owner.actorType==='player'&&owner.sessionId===sessionId&&
   owner.roomId===ROOM&&typeof owner.accountId==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(owner.accountId)
   ? owner.accountId:null;
 }
 function owner(sessionId,roomId){
  const accountId=sessions.get(sessionId)?.accountId;
  return accountId&&verified(sessionId)===accountId
   ? {sessionId,roomId,accountId,registered:true,actorType:'player'}:null;
 }
 function contact(sessionId,now){
  const region=regions.get(sessions.get(sessionId)?.site);
  const snapshot=region?.movement.trustedSnapshot(sessionId,ROOM);
  return owner(sessionId,ROOM)&&snapshot&&now>=snapshot.observedAtMs&&
   now-snapshot.observedAtMs<=MAX_GAP&&Math.hypot(snapshot.position.x-region.x,snapshot.position.z-region.z)<=RANGE
   ? snapshot.observedAtMs:null;
 }
 function resolveAction(sessionId,actionId,roomId){
  return actionProof?.sessionId===sessionId&&actionProof.actionId===actionId&&sessions.get(sessionId)===actionAdmission&&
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
 // The host chooses the admitted region. A movement or action packet cannot
 // change regions, move the player across the map, or choose coordinates.
 function join(sessionId,site='forest-log'){
  const accountId=verified(sessionId),region=regions.get(site);
  if(!region||!accountId||sessions.has(sessionId)||[...sessions.values()].some(session=>session.accountId===accountId))
   return deny('unverified-resource-owner');
  const joined=region.movement.join(sessionId);
  if(joined.ok)sessions.set(sessionId,{accountId,site});
  return joined;
 }
 function leave(sessionId){
  const region=regions.get(sessions.get(sessionId)?.site);
  sessions.delete(sessionId);
  activities.delete(sessionId);
  region?.movement.disconnect(sessionId);
  if(!sessions.size){nextGrowthTick=null;growthPending=null}
 }
 function status(sessionId){
  if(!owner(sessionId,ROOM))return deny('unverified-resource-owner');
  const {site}=sessions.get(sessionId),region=regions.get(site);
  const snapshot=region.movement.trustedSnapshot(sessionId,ROOM);
  if(!snapshot)return deny('unverified-resource-position');
  return {ok:true,site,position:{...snapshot.position},inRange:contact(sessionId,clock())!==null,
   pendingAction:activities.get(sessionId)?.action??null};
 }
 function begin(sessionId,action='gather'){
  if(!owner(sessionId,ROOM))return deny('unverified-resource-owner');
  const site=sessions.get(sessionId)?.site;
  if(site==='forest-log'?action!=='gather':site!=='farm-plot'||!['plant','harvest','clear'].includes(action))
   return deny('invalid-site-action');
  const now=clock(),observedAt=contact(sessionId,now);
  if(observedAt===null)return deny('unverified-resource-contact');
  if(activities.has(sessionId))return deny('resource-action-in-progress');
  activities.set(sessionId,{now,observedAt,startedAt:now,action});
  return {ok:true};
 }
 async function tick(){
  if(busy)return deny('resource-tick-in-progress');
  busy=true;
  try{
   for(const sessionId of sessions.keys())if(!owner(sessionId,ROOM))leave(sessionId);
   for(const region of regions.values()){
    const moved=region.movement.tick();
    if(!moved.ok)return moved;
   }
   const now=clock(),awards=[];
   for(const [sessionId,cast] of [...activities]){
    if(activities.get(sessionId)!==cast)continue;
    const observedAt=contact(sessionId,now);
    if(observedAt===null||now<cast.now||now-cast.now>MAX_GAP||
       (now>cast.now&&observedAt<=cast.observedAt)){
     // Private runtime diagnostics only: no identity, coordinates, tokens
     // or caller data. Keep the public denial contract unchanged.
     console.warn('private-resource-interruption',JSON.stringify({
      action:cast.action,tickGapMs:now-cast.now,elapsedMs:now-cast.startedAt,
      contactVerified:observedAt!==null,observationAdvanced:observedAt!==null&&observedAt>cast.observedAt,
      observationAgeMs:observedAt===null?null:now-observedAt
     }));
     activities.delete(sessionId);
     awards.push({sessionId,result:deny('gathering-interrupted')});
     continue;
    }
    cast.now=now;
    cast.observedAt=observedAt;
    if(now-cast.startedAt<gatherMs)continue;
    const admission=sessions.get(sessionId);
    try{
     const world=await resources.inspect(sessionId);
     if(sessions.get(sessionId)!==admission)continue;
     if(!world.ok){awards.push({sessionId,result:world});continue}
     rememberGrowth(world);
     const {accountId,site}=admission;
     actionAdmission=admission;
     actionProof={sessionId,accountId,actionId:newId(),action:cast.action,
      site,revision:world.revision,completed:true,inRangeThroughout:true,verified:true};
     const result=await resources.act(sessionId,actionProof.actionId);
     if(sessions.size)rememberGrowth(result);
     awards.push({sessionId,result});
    }finally{
     if(activities.get(sessionId)===cast)activities.delete(sessionId);
     actionProof=null;
     actionAdmission=null;
    }
   }
   const [sessionId]=sessions.keys();
   if(sessionId!==undefined){
    nextGrowthTick??=now+regrowthTickMs;
    if(now>=nextGrowthTick){
     // A ready log and empty/ripe crop need no durable clock writes.
     // Keep the same cadence for future growth; never credit skipped steps.
     if(growthPending!==false){
      const world=await resources.inspect(sessionId);
      if(!world.ok)return {...world,awards};
      rememberGrowth(world);
      if(growthPending){
       tickProof={roomId:ROOM,tickId:newId(),sequence:world.tick+1};
       try{
        const advanced=await resources.advance(tickProof.tickId);
        if(!advanced.ok)return {...advanced,awards};
        growthPending=advanced.growthPending;
       }finally{tickProof=null}
      }
     }
     if(sessions.size)nextGrowthTick=now+regrowthTickMs;
     else{nextGrowthTick=null;growthPending=null}
    }
   }
   return {ok:true,awards};
  }finally{busy=false}
 }
 return Object.freeze({
  join,leave,begin,tick,status,inspect:resources.inspect,inspectBackpack:inventory.inspect,
  initializeBackpack:inventory.initialize,
  input(sessionId,input){
   if(!owner(sessionId,ROOM))return deny('unverified-resource-owner');
   return regions.get(sessions.get(sessionId).site).movement.input(sessionId,input);
  },
  site:Object.freeze({x:site.x,z:site.z}),reviewedForProduction:false,
 });
}
