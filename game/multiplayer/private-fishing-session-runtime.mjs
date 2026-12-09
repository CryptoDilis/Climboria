/**
 * Private single-bank Game runtime. Authenticated session resolver and
 * scheduler must be owned by a trusted gateway. No public Worker import,
 * client-selected spawn, account, reward, clock or proof. Fixture only.
 */
import {createJarrellFreshwaterFishingContact} from './jarrell-freshwater-fishing-contact.mjs';
import {createJarrellCoastalFishingContact} from './jarrell-coastal-fishing-contact.mjs';
import {authoredJarrellFreshwaterFishingSites} from './jarrell-terrain-reference.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createServerFishingCompletion} from './server-fishing-completion.mjs';
import {createPrivateFishingCatalog} from './private-fishing-catalog.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
const ROOM='jarrell-peak',STORAGE='preview-personal-storage-fixture';
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v);
const deny=reason=>({ok:false,reason});
export function createPrivateFishingSessionRuntime({storage,resolveSession,siteId,spawn,limits,chooseIndex,
 clock=()=>Date.now(),chooseBiteDelay,newId,masteryThresholds=null,resolveOtherItem=()=>null}={}){
 if(typeof storage?.transaction!=='function'||typeof resolveSession!=='function'||typeof resolveOtherItem!=='function'||
  typeof clock!=='function')throw Error('Explicit private fishing runtime authority required');
 const fresh=authoredJarrellFreshwaterFishingSites().some(s=>s.id===siteId);
 const contact=fresh?createJarrellFreshwaterFishingContact({siteId}):createJarrellCoastalFishingContact({siteId});
 const [site]=contact.sites;
 const y=contact.sampleWalkableGround(spawn?.x,spawn?.z,ROOM);
 if(!Number.isFinite(y)||!contact.verifyContact({x:spawn.x,y,z:spawn.z},site,ROOM))
  throw Error('Private fishing spawn must be verified dry bank');
 const movement=new ServerGroundMovement({roomId:ROOM,clock,spawn:{x:spawn.x,z:spawn.z},
  sampleWalkableGround:contact.sampleWalkableGround,collision:contact.collision});
 const catalog=createPrivateFishingCatalog({limits,chooseIndex});
 const sessions=new Map(),busy=new Set();
 // One bounded server-observed sprint pulse per admitted session. This is
 // historical evidence, not current stamina, input authority or a reward.
 const sprintObservations=new Map();
 function external(session){
  if(!idOk(session))return null;
  try{
   const p=resolveSession(session);
   return p?.sessionId===session&&p.roomId===ROOM&&p.registered===true&&p.actorType==='player'&&idOk(p.accountId)?p.accountId:null;
  }catch{return null}
 }
 function active(session){
  const account=sessions.get(session);
  return account&&external(session)===account?account:null;
 }
 function owner(session,roomId){
  if(roomId!==ROOM&&roomId!==STORAGE)return null;
  const accountId=active(session);
  return accountId?{sessionId:session,roomId,accountId,registered:true,actorType:'player'}:null;
 }
 const fishing=createServerFishingCompletion({storage,resolveOwner:owner,movement,clock,sites:contact.sites,
  verifyContact:contact.verifyContact,selectItem:catalog.selectItem,chooseBiteDelay,newId,masteryThresholds});
 // Existing private backpack namespace; never seeds or creates an inventory
 // through fishing. The gateway must have provisioned the account separately.
 const inventory=createPrivatePersonalStorage({roomId:STORAGE,storage,resolveOwner:owner,
  resolveTransfer:()=>null,resolveSeed:()=>null,resolveItem:(id,room)=>catalog.resolveItem(id)??resolveOtherItem(id,room),
  durableFishing:fishing.settlement,clock});
 function detach(session){
  sessions.delete(session);sprintObservations.delete(session);fishing.cancel(session);movement.disconnect(session);
 }
 function attach(session){
  const account=external(session);
  if(!account||busy.has(account)||sessions.has(session)||[...sessions.values()].includes(account))
   return deny('fishing-session-denied');
  const result=movement.join(session);
  if(!result.ok)return result;
  if(external(session)!==account){movement.disconnect(session);return deny('fishing-session-denied')}
  sessions.set(session,account);return result;
 }
 function input(session,packet){
  if(!active(session))return deny('fishing-session-denied');
  if(!packet||typeof packet!=='object'||Array.isArray(packet)||
   Object.keys(packet).some(k=>!['x','z','sequence','sprint'].includes(k)))return deny('invalid-fishing-input');
  const result=movement.input(session,packet);
  if(!result.ok)return result;
  const prior=sprintObservations.get(session);
  sprintObservations.delete(session);
  if(packet.sprint===true&&(packet.x!==0||packet.z!==0)){
   const snapshot=movement.snapshot(session,ROOM);
   if(snapshot)sprintObservations.set(session,{sequence:packet.sequence,minimumStamina:snapshot.stamina});
  }else if(prior&&packet.sprint!==true&&packet.x===0&&packet.z===0){
   return {...result,sprintObservation:{...prior,stopSequence:packet.sequence}};
  }
  return result;
 }
 // Called by private server scheduler ONLY; packet handlers never call tick.
 function tick(){
  for(const session of sessions.keys())if(!active(session))detach(session);
  const moved=movement.tick();
  if(!moved.ok){for(const session of sessions.keys())fishing.cancel(session);return moved}
  for(const [session,observation] of sprintObservations){
   const snapshot=movement.snapshot(session,ROOM);
   if(snapshot)observation.minimumStamina=Math.min(observation.minimumStamina,snapshot.stamina);
  }
  return {ok:true,movement:moved,fishing:fishing.tick()};
 }
 async function action(session,run){
  const account=active(session);
  if(!account||busy.has(account))return deny('fishing-session-denied');
  busy.add(account);
  try{return await run()}
  catch{return deny('fishing-runtime-unavailable')}
  finally{busy.delete(account)}
 }
 async function begin(session){
  return action(session,()=>fishing.begin(session,site.id));
 }
 async function reel(session){
  return action(session,async()=>{
   const result=await fishing.reel(session);
   if(!result.ok)return result;
   const settled=await inventory.settleFishingCatch(session,result.completionId);
   return settled.ok?settled:{...settled,pending:true,completionId:result.completionId};
  });
 }
 async function recover(session){
  return action(session,async()=>{
   const result=await fishing.pending(session);
   if(!result.ok||!result.completionId)return result;
   return inventory.settleFishingCatch(session,result.completionId);
  });
 }
 function status(session){
  return active(session)?fishing.status(session):deny('fishing-session-denied');
 }
 function position(session){
  if(!active(session))return deny('fishing-session-denied');
  const snap=movement.trustedSnapshot(session,ROOM),now=clock();
  if(!snap||!Number.isSafeInteger(now)||now<snap.observedAtMs||now-snap.observedAtMs>100)
   return deny('fishing-position-unavailable');
  return {ok:true,position:snap.position,observedAtMs:snap.observedAtMs,stamina:snap.stamina,sprintExhausted:snap.sprintExhausted};
 }
 function inspect(session){return action(session,()=>inventory.inspect(session))}
 return Object.freeze({attach,detach,input,tick,begin,reel,recover,status,position,inspect,site,reviewedForProduction:false});
}
