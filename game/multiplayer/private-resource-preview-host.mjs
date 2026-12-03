import {createPreviewTicketStore} from './worker/preview-ticket-store.mjs';
import {createPrivateResourceActivityRuntime} from './private-resource-activity-runtime.mjs';
import {createPrivateResourceSessionCommands} from './private-resource-session-commands.mjs';
import {attachPrivateResourceSocket} from './private-resource-socket.mjs';

const SESSION_MS=60000, TICK_MS=50;
const deny=reason=>({ok:false,reason});
const UID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

// The upstream Worker must verify registration before issuing a ticket.
export function createPrivateResourcePreviewHost({
 storage,allowAccount,siteForAccount,resolveItem,spawn,terraceSpawn,gatherMs,regrowthTickMs,
 clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,
}={}){
 if(![allowAccount,siteForAccount,clock,setTimer,clearTimer].every(fn=>typeof fn==='function'))
  throw Error('Explicit resource preview admission required');
 const sessions=new Map();
 let timer=null,failed=false,running=false,last=clock();
 const allowed=id=>typeof id==='string'&&UID.test(id)&&allowAccount(id)===true;
 const tickets=createPreviewTicketStore({storage,clock,roomId:'preview-resource-station-v1'});
 function now(){
  const time=clock();
  if(!Number.isSafeInteger(time)||time<0||time<last||time>Number.MAX_SAFE_INTEGER-SESSION_MS){close();return null}
  last=time;
  return time;
 }
 function owner(sessionId,roomId){
  const entry=sessions.get(sessionId),time=now();
  return entry&&time!==null&&time<entry.deadline&&allowed(entry.accountId)?
   {sessionId,roomId,accountId:entry.accountId,registered:true,actorType:'player'}:null;
 }
 const runtime=createPrivateResourceActivityRuntime({
  storage,clock,spawn,terraceSpawn,gatherMs,regrowthTickMs,resolveItem,resolveOwner:owner,
  resolveSeed:(accountId,roomId)=>allowed(accountId)?
   {intent:accountId,roomId,accountId,verified:true,backpack:[]}:null,
 });
 const commands=createPrivateResourceSessionCommands({runtime});
 function release(id,code=1000,reason='resource-session-closed'){
  const entry=sessions.get(id);
  if(!entry)return;
  sessions.delete(id);
  entry.socket?.close(code,reason);
  if(!sessions.size&&timer!==null){clearTimer(timer);timer=null}
 }
 function close(){
  failed=true;
  for(const id of sessions.keys())release(id,1011,'resource-room-unavailable');
 }
 function schedule(){
  if(!failed&&!running&&timer===null&&sessions.size)timer=setTimer(run,TICK_MS);
 }
 async function run(){
  timer=null;
  if(running||failed)return;
  running=true;
  try{
   for(const id of sessions.keys())if(!owner(id,'room'))release(id,1008,'resource-session-denied');
   if(sessions.size&&!(await commands.tick()).ok)close();
  }catch{close()}
  finally{running=false;schedule()}
 }
 async function issueVerifiedAccount(accountId){
  if(failed||now()===null||!allowed(accountId))return deny('resource-account-denied');
  const seeded=await runtime.initializeBackpack(accountId);
  if(!seeded.ok&&seeded.reason!=='storage-already-initialized')return deny('resource-inventory-unavailable');
  if(failed||now()===null||!allowed(accountId))return deny('resource-account-denied');
  return tickets.issueVerifiedAccount(accountId);
 }
 async function connect(ticket,socket){
  if(failed||now()===null)return deny('resource-room-unavailable');
  let proof;
  try{proof=await tickets.consumeTicket(ticket)}catch{return deny('resource-ticket-unavailable')}
  const time=now();
  if(failed||time===null||!proof||proof.expiresAt<=time||!allowed(proof.userId))
   return deny('resource-ticket-denied');
  if(sessions.size>=2||[...sessions.values()].some(entry=>entry.accountId===proof.userId))
   return deny('resource-room-full');
  const site=siteForAccount(proof.userId);
  if(site!=='forest-log'&&site!=='farm-plot')return deny('resource-site-denied');
  const id='s_'+crypto.randomUUID().replace(/-/g,'');
  const entry={accountId:proof.userId,deadline:time+SESSION_MS,socket:null};
  sessions.set(id,entry);
  try{
   const attached=attachPrivateResourceSocket({commands,sessionId:id,site,socket,clock,onClosed:()=>release(id)});
   if(!attached.ok){release(id);return attached}
   entry.socket=attached;
   schedule();
   return {ok:true};
  }catch{release(id);return deny('resource-session-unavailable')}
 }
 return Object.freeze({issueVerifiedAccount,connect,close,reviewedForProduction:false});
}
