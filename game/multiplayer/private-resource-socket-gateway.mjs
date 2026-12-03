import {createPreviewTicketStore} from './worker/preview-ticket-store.mjs';
import {createPrivateResourceActivityRuntime} from './private-resource-activity-runtime.mjs';
import {createPrivateResourceSessionCommands} from './private-resource-session-commands.mjs';
import {createPrivateResourceSocketLifecycle} from './private-resource-socket-lifecycle.mjs';

// Isolated private host capability. Caller supplies verified account and
// fixed site. Never bind its storage to a production inventory or room.
const UID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SID=/^s_[a-f0-9]{32}$/;
const TTL=60000,MAX_SESSIONS=2,MAX_IDS=256;
const deny=reason=>({ok:false,reason});
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-TTL;
export function createPrivateResourceSocketGateway({
 storage,site,spawn,terraceSpawn=null,resolveItem,allowAccount,gatherMs,regrowthTickMs,
 clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,
 sessionId=()=> 's_'+crypto.randomUUID().replace(/-/g,''),
}={}){
 if(typeof storage?.transaction!=='function'||!['forest-log','farm-plot'].includes(site)||
    (site==='farm-plot'&&!terraceSpawn)||
    [allowAccount,resolveItem,clock,sessionId].some(fn=>typeof fn!=='function'))
  throw Error('Explicit isolated resource gateway configuration required');
 const sessions=new Map(),usedIds=new Set();
 let pending=0,last=clock(),failed=false;
 if(!validTime(last))throw Error('Invalid resource gateway clock');
 function now(){
  const t=clock();
  if(failed||!validTime(t)||t<last){failed=true;return null}
  last=t;return t;
 }
 function allowed(id){
  try{return typeof id==='string'&&UID.test(id)&&allowAccount(id)===true}catch{return false}
 }
 function owner(id,roomId){
  const p=sessions.get(id),at=now();
  return p&&at!==null&&at<p.deadline&&allowed(p.accountId)?
   {sessionId:id,roomId,accountId:p.accountId,registered:true,actorType:'player'}:null;
 }
 const runtime=createPrivateResourceActivityRuntime({
  storage,spawn,terraceSpawn,resolveItem,gatherMs,regrowthTickMs,clock,resolveOwner:owner,
  resolveSeed:(intent,roomId)=>allowed(intent)&&now()!==null?
   {intent,roomId,accountId:intent,verified:true,backpack:[]}:null,
 });
 const commands=createPrivateResourceSessionCommands({runtime});
 const tickets=createPreviewTicketStore({storage,roomId:'preview-resource-'+site+'-v1',clock});
 const wrapped={reviewedForProduction:false,
  attach(id,region){
   const joined=commands.attach(id,region);
   if(!joined.ok)return joined;
   return {...joined,close(){
    sessions.delete(id);
    joined.close();
   }};
  },
  async tick(){
   // Any revocation quarantines this tiny private room; no stale session
   // can receive a material or use a protected inventory capability.
   try{
    if(now()===null||[...sessions.keys()].some(id=>!owner(id,'preview-player-resources-fixture'))){
     failed=true;return deny('resource-account-denied');
    }
    const result=await commands.tick();
    if(!result.ok)failed=true;
    return result;
   }catch{failed=true;return deny('resource-gateway-unavailable')}
  },
 };
 const lifecycle=createPrivateResourceSocketLifecycle({commands:wrapped,clock,setTimer,clearTimer});
 function quarantine(){failed=true;lifecycle.quarantine()}
 async function issueVerifiedAccount(id){
  if(typeof id!=='string')return deny('resource-account-denied');
  const account=id.toLowerCase();
  try{
   if(now()===null||!allowed(account))return deny('resource-account-denied');
   const seeded=await runtime.initializeBackpack(account);
   if(!seeded.ok&&seeded.reason!=='storage-already-initialized')return deny('resource-inventory-unavailable');
   if(now()===null||!allowed(account))return deny('resource-account-denied');
   return await tickets.issueVerifiedAccount(account);
  }catch{quarantine();return deny('resource-gateway-unavailable')}
 }
 async function connect(ticket,socket){
  if(!socket||['send','close','addEventListener','removeEventListener'].some(k=>typeof socket[k]!=='function'))
   return deny('invalid-resource-socket');
  if(pending+sessions.size>=MAX_SESSIONS)return deny('resource-room-full');
  pending++;
  let id=null,entry=null;
  try{
   if(now()===null){quarantine();return deny('resource-gateway-unavailable')}
   const proof=await tickets.consumeTicket(ticket),at=now();
   if(at===null){quarantine();return deny('resource-gateway-unavailable')}
   if(!proof||!allowed(proof.userId)||proof.expiresAt<=at)
    return deny('invalid-resource-ticket');
   if([...sessions.values()].some(p=>p.accountId===proof.userId))return deny('resource-account-active');
   id=sessionId();
   if(typeof id!=='string'||!SID.test(id)||usedIds.has(id)||usedIds.size>=MAX_IDS)
    return deny('resource-session-unavailable');
   usedIds.add(id);entry={accountId:proof.userId,deadline:at+TTL};sessions.set(id,entry);
   const admitted=lifecycle.connect({sessionId:id,site,socket});
   if(!admitted.ok){
    if(sessions.get(id)===entry)sessions.delete(id);
    if(admitted.reason==='resource-room-unavailable')quarantine();
    return admitted;
   }
   return {ok:true};
  }catch{
   if(entry&&sessions.get(id)===entry)sessions.delete(id);
   quarantine();return deny('resource-gateway-unavailable');
  }finally{pending--}
 }
 return Object.freeze({issueVerifiedAccount,connect,quarantine,reviewedForProduction:false});
}
