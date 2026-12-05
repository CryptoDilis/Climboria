/**
 * Private, ticket-bound fishing transport capability. No public Worker
 * import. The server authenticates accounts before issuing tickets and
 * explicitly supplies bounded site, spawn and catalog configuration.
 */
import {createPrivateFishingSessionRuntime} from './private-fishing-session-runtime.mjs';
import {createPreviewTicketStore} from './worker/preview-ticket-store.mjs';
const ROOM='jarrell-peak',TICKET_ROOM='preview-fishing-station-v1',TTL=60000;
const uid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const sid=/^s_[a-f0-9]{32}$/;
const deny=reason=>({ok:false,reason});
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-TTL;
const exact=(m,keys)=>Object.keys(m).length===keys.length&&keys.every(k=>Object.hasOwn(m,k));
export function createPrivateFishingGateway({storage,clock,allowAccount,sessionId=()=> 's_'+crypto.randomUUID().replace(/-/g,''),...configuration}={}){
 if(typeof storage?.transaction!=='function'||typeof clock!=='function'||typeof allowAccount!=='function'||
  typeof sessionId!=='function'||Object.keys(configuration).some(k=>!['siteId','spawn','limits','chooseIndex','chooseBiteDelay','newId','masteryThresholds','resolveOtherItem'].includes(k)))
  throw Error('Explicit private fishing gateway authority required');
 const sessions=new Map(),accounts=new Map(),usedIds=new Set();
 let last=clock(),failed=!validTime(last);
 function time(){
  const now=clock();
  if(failed||!validTime(now)||now<last){failed=true;return null}
  last=now;return now;
 }
 function allowed(account){
  try{return typeof account==='string'&&uid.test(account)&&allowAccount(account)===true}catch{return false}
 }
 function owner(id){
  const p=sessions.get(id),now=time();
  return p&&now!==null&&now<p.deadline&&allowed(p.accountId)?
   {sessionId:id,roomId:ROOM,accountId:p.accountId,registered:true,actorType:'player'}:null;
 }
 const runtime=createPrivateFishingSessionRuntime({...configuration,storage,clock,resolveSession:owner});
 const tickets=createPreviewTicketStore({storage,roomId:TICKET_ROOM,clock});
 function close(id){
  const p=sessions.get(id);if(!p)return;
  sessions.delete(id);
  if(accounts.get(p.accountId)===id)accounts.delete(p.accountId);
  runtime.detach(id);
 }
 function sweep(){for(const id of sessions.keys())if(!owner(id))close(id)}
 async function issueVerifiedAccount(account){
  if(typeof account!=='string'||!allowed(account.toLowerCase())||time()===null)return deny('fishing-account-denied');
  return tickets.issueVerifiedAccount(account.toLowerCase());
 }
 async function connect(ticket){
  if(time()===null)return deny('invalid-server-time');
  let proof;try{proof=await tickets.consumeTicket(ticket)}catch{return deny('fishing-ticket-unavailable')}
  const now=time();
  if(now===null||!proof||!allowed(proof.userId)||!validTime(proof.expiresAt)||proof.expiresAt<=now)
   return deny('invalid-fishing-ticket');
  sweep();
  const id=sessionId();
  if(typeof id!=='string'||!sid.test(id)||usedIds.has(id)||usedIds.size>=256||
   accounts.has(proof.userId)||sessions.size>=2)return deny('fishing-session-unavailable');
  const p={accountId:proof.userId,deadline:now+TTL,window:now,count:0,busy:false};
  usedIds.add(id);sessions.set(id,p);accounts.set(p.accountId,id);
  const joined=runtime.attach(id);
  if(!joined.ok){close(id);return joined}
  async function receive(raw){
   const at=time();
   if(sessions.get(id)!==p)return deny('fishing-session-closed');
   if(at===null||!owner(id)){close(id);return deny('fishing-session-closed')}
   if(at-p.window>=1000){p.window=at;p.count=0}
   if(++p.count>24||typeof raw!=='string'||raw.length>512||new TextEncoder().encode(raw).byteLength>512){
    close(id);return deny('fishing-message-limit');
   }
   if(p.busy)return deny('fishing-action-pending');
   let m;try{m=JSON.parse(raw)}catch{return deny('invalid-fishing-packet')}
   if(!m||typeof m!=='object'||Array.isArray(m))return deny('invalid-fishing-packet');
   p.busy=true;
   try{
    let result;
    if(m.type==='input'&&exact(m,['type','x','z','sequence','sprint']))
     result=runtime.input(id,{x:m.x,z:m.z,sequence:m.sequence,sprint:m.sprint});
    else if(['begin','reel','recover','status','position','inspect'].includes(m.type)&&exact(m,['type']))
     result=await runtime[m.type](id);
    else return deny('invalid-fishing-packet');
    if(sessions.get(id)!==p)return deny('fishing-session-closed');
    if(!owner(id)){close(id);return deny('fishing-session-closed')}
    return result;
   }catch{if(sessions.get(id)===p)close(id);return deny('fishing-action-unavailable')}
   finally{p.busy=false}
  }
  return Object.freeze({ok:true,id,site:runtime.site,snapshot:joined.snapshot,expiresInMs:TTL,receive,
   close:()=>{if(sessions.get(id)===p)close(id)}});
 }
 function tick(){
  sweep();if(failed)return deny('invalid-server-time');
  const result=runtime.tick();
  if(!result.ok){failed=true;for(const id of sessions.keys())close(id)}
  return result;
 }
 return Object.freeze({issueVerifiedAccount,connect,tick,reviewedForProduction:false});
}
