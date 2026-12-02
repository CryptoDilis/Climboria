/**
 * Private fishing preview Worker candidate. No deployment configuration or
 * public route. Separate DO storage; never bind to production player storage.
 * Disabled unless explicitly enabled with two verified accounts and a fixed
 * authored dry-bank configuration. No CP, token, mastery or public admission.
 */
import {createPrivateFishingGateway} from '../private-fishing-gateway.mjs';
import {createPrivateFishingSocketLifecycle} from '../private-fishing-socket-lifecycle.mjs';
import {createPrivateFishingCatalog} from '../private-fishing-catalog.mjs';
import {createPrivatePersonalStorage} from '../private-personal-storage.mjs';
const HOST='https://game-fishing-preview.climboria.fun',INTERNAL='https://fishing-preview.internal';
const AUTH='https://unadepiwbovblkfjlksk.supabase.co/auth/v1/user',PROTOCOL='climboria-fishing-preview-v1';
const UID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TICKET=/^[a-f0-9]{64}$/;
const ROOM='preview-personal-storage-fixture',KEY='game:preview:fishing-budget:v1';
const WINDOW=300000,LIMITS=Object.freeze({auth:24,ticket:24,admission:12,action:600});
const deny=reason=>({ok:false,reason});
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-WINDOW;
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
function accounts(env){
 const raw=env?.FISHING_PREVIEW_ACCOUNT_ALLOWLIST;
 if(typeof raw!=='string'||raw.length>200)return null;
 const ids=raw.split(',').map(s=>s.trim().toLowerCase());
 return ids.length===2&&ids.every(id=>UID.test(id))&&new Set(ids).size===2?new Set(ids):null;
}
function enabled(env){return env?.FISHING_PREVIEW_ENABLED==='true'&&!!accounts(env)}
function allowed(env,id){return enabled(env)&&typeof id==='string'&&accounts(env).has(id)}
function configuration(env){
 const raw=env?.FISHING_PREVIEW_CONFIGURATION;
 if(typeof raw!=='string'||raw.length>4096)return null;
 try{
  const c=JSON.parse(raw);
  if(!c||Object.keys(c).sort().join(',')!=='limits,siteId,spawn'||typeof c.siteId!=='string'||
   !c.spawn||Object.keys(c.spawn).sort().join(',')!=='x,z'||![c.spawn.x,c.spawn.z].every(Number.isFinite))return null;
  return c;
 }catch{return null}
}
function ticketFrom(req){
 const p=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(s=>s.trim());
 if(p.length!==2||!p.includes(PROTOCOL))return null;
 const token=p.find(s=>s.startsWith('t-'));
 return token&&TICKET.test(token.slice(2))?token.slice(2):null;
}
async function bounded(task,ms){
 const controller=new AbortController();let timer;
 try{return await Promise.race([Promise.resolve().then(()=>task(controller.signal)),new Promise((_,reject)=>{
  timer=setTimeout(()=>{controller.abort();reject(Error('fishing-preview-timeout'))},ms);
 })])}finally{clearTimeout(timer)}
}
// Durable one-shot budget, isolated from the combat pilot. No automatic reset.
export function createFishingPreviewBudget({storage,clock=Date.now}={}){
 if(typeof storage?.transaction!=='function'||typeof clock!=='function')throw Error('Fishing budget storage required');
 let unavailable=false;
 async function reserve(kind){
  if(unavailable||!Object.hasOwn(LIMITS,kind))return deny('fishing-budget-denied');
  try{return await storage.transaction(async tx=>{
   const now=clock();if(!time(now))return deny('fishing-budget-denied');
   let row=await tx.get(KEY);
   if(row===undefined){
    if(kind!=='auth')return deny('fishing-budget-not-started');
    row={version:1,startedAt:now,lastAt:now,counts:{auth:0,ticket:0,admission:0,action:0}};
   }
   if(row?.version!==1||!time(row.startedAt)||!time(row.lastAt)||row.lastAt<row.startedAt||
    row.lastAt>row.startedAt+WINDOW||now<row.lastAt||
    !row.counts||Object.keys(row.counts).length!==4||
    !Object.keys(LIMITS).every(k=>Number.isSafeInteger(row.counts[k])&&row.counts[k]>=0&&row.counts[k]<=LIMITS[k]))
    return deny('fishing-budget-denied');
   const expiresAt=row.startedAt+WINDOW;
   if(now>=expiresAt){
    if(row.lastAt<expiresAt)await tx.put(KEY,{...row,lastAt:expiresAt});
    return deny('fishing-budget-expired');
   }
   if(row.counts[kind]>=LIMITS[kind])return deny('fishing-budget-denied');
   await tx.put(KEY,{...row,lastAt:now,counts:{...row.counts,[kind]:row.counts[kind]+1}});
   return {ok:true,expiresAt};
  })}catch{unavailable=true;return deny('fishing-budget-unavailable')}
 }
 return Object.freeze({reserve});
}
const chooseIndex=(_site,choices)=>{
 const max=2**32-(2**32%choices.length);
 let v;do{v=crypto.getRandomValues(new Uint32Array(1))[0]}while(v>=max);
 return v%choices.length;
};
export function createFishingPreviewRoom({storage,config,allowAccount,clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 if(!config||typeof allowAccount!=='function')throw Error('Explicit private preview configuration required');
 const budget=createFishingPreviewBudget({storage,clock});
 const catalog=createPrivateFishingCatalog({limits:config.limits,chooseIndex});
 const provision=createPrivatePersonalStorage({roomId:ROOM,storage,resolveOwner:()=>null,resolveTransfer:()=>null,
  resolveSeed:intent=>UID.test(intent)&&allowAccount(intent)===true?{intent,roomId:ROOM,accountId:intent,verified:true,backpack:[]}:null,
  resolveItem:catalog.resolveItem,clock});
 const gateway=createPrivateFishingGateway({storage,clock,allowAccount,siteId:config.siteId,spawn:config.spawn,limits:config.limits,chooseIndex});
 let deadline=0,failed=false;
 const validLease=()=>!failed&&time(clock())&&clock()<deadline;
 async function permit(kind){
  if(failed)return deny('fishing-budget-denied');
  const p=await budget.reserve(kind);
  if(!p.ok){failed=true;lifecycle.quarantine();return p}
  deadline=p.expiresAt;return p;
 }
 const wrapped={reviewedForProduction:false,tick:()=>validLease()?gateway.tick():deny('fishing-budget-expired'),
  async connect(ticket){
   const p=await permit('admission');if(!p.ok)return p;
   const session=await gateway.connect(ticket);
   if(!session.ok)return session;
   if(!validLease()){session.close();return deny('fishing-budget-expired')}
   return {...session,expiresInMs:Math.min(session.expiresInMs,deadline-clock()),
    async receive(raw){
     const reserved=await permit('action');
     if(!reserved.ok||!validLease()){session.close();return deny('fishing-session-closed')}
     return session.receive(raw);
    }};
  }};
 const lifecycle=createPrivateFishingSocketLifecycle({gateway:wrapped,clock,setTimer,clearTimer});
 async function issueVerifiedAccount(id){
  if(typeof id!=='string'||!UID.test(id)||allowAccount(id)!==true)return deny('fishing-account-denied');
  const p=await permit('ticket');if(!p.ok)return p;
  // Empty isolated fixture inventory, never imported from production.
  const seeded=await provision.initialize(id);
  if(!seeded.ok&&seeded.reason!=='storage-already-initialized')return deny('fishing-inventory-unavailable');
  if(!validLease()||allowAccount(id)!==true)return deny('fishing-account-denied');
  return gateway.issueVerifiedAccount(id);
 }
 return Object.freeze({reserveAuth:()=>permit('auth'),issueVerifiedAccount,connect:lifecycle.connect,
  quarantine:()=>{failed=true;lifecycle.quarantine()},reviewedForProduction:false});
}
export function createFishingPreviewWorker({fetchUser=(url,options)=>fetch(url,options)}={}){
 return {async fetch(req,env){
  if(!enabled(env))return response(503,{error:'preview-disabled'});
  const url=new URL(req.url);
  if(url.origin!==HOST||req.headers.get('Origin')!==HOST)return response(403,{error:'preview-origin-denied'});
  if(!configuration(env)||!env.FISHING_PREVIEW_ROOMS||typeof env.SUPABASE_PUBLISHABLE_KEY!=='string'||
   env.SUPABASE_PUBLISHABLE_KEY.length<16||env.SUPABASE_PUBLISHABLE_KEY.length>512)
   return response(503,{error:'preview-unconfigured'});
  try{
   const stub=env.FISHING_PREVIEW_ROOMS.get(env.FISHING_PREVIEW_ROOMS.idFromName('fishing-preview-v1'));
   if(url.pathname==='/ticket'&&req.method==='POST'){
    const auth=req.headers.get('Authorization')||'';
    if(!/^Bearer [A-Za-z0-9._-]{1,4096}$/.test(auth))return response(401,{error:'login-required'});
    const permit=await bounded(signal=>stub.fetch(new Request(INTERNAL+'/_auth',{method:'POST',signal})),3500);
    if(permit.status!==204)return response(429,{error:'preview-budget-denied'});
    const user=await bounded(async signal=>{
     const r=await fetchUser(AUTH,{headers:{Authorization:auth,apikey:env.SUPABASE_PUBLISHABLE_KEY,Accept:'application/json'},signal,redirect:'error'});
     return r.ok?await r.json():null;
    },6500);
    if(!user||typeof user.id!=='string'||user.is_anonymous!==false||user.app_metadata?.provider==='anonymous'||
     !allowed(env,user.id.toLowerCase()))return response(403,{error:'preview-account-denied'});
    return await bounded(signal=>stub.fetch(new Request(INTERNAL+'/_ticket',{method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({userId:user.id.toLowerCase()}),signal})),3500);
   }
   if(url.pathname==='/ws'&&req.method==='GET'&&/^websocket$/i.test(req.headers.get('Upgrade')||'')){
    if(!ticketFrom(req))return response(401,{error:'invalid-preview-ticket'});
    return stub.fetch(new Request(INTERNAL+'/ws',{headers:req.headers}));
   }
   return response(404,{error:'not-found'});
  }catch{return response(503,{error:'preview-unavailable'})}
 }};
}
export default createFishingPreviewWorker();
export class FishingPreviewRoom{
 constructor(state,env){
  this.env=env;this.room=null;
  const config=configuration(env);
  if(enabled(env)&&config){
   try{this.room=createFishingPreviewRoom({storage:state.storage,config,allowAccount:id=>allowed(this.env,id)})}catch{}
  }
 }
 async fetch(req){
  if(!enabled(this.env)||!this.room){this.room?.quarantine();return response(503,{error:'preview-disabled'})}
  const url=new URL(req.url);
  if(url.origin!==INTERNAL)return response(403,{error:'preview-internal-only'});
  try{
   if(url.pathname==='/_auth'&&req.method==='POST'){
    const p=await this.room.reserveAuth();
    return p.ok?new Response(null,{status:204,headers:{'cache-control':'no-store'}}):response(429,{error:p.reason});
   }
   if(url.pathname==='/_ticket'&&req.method==='POST'){
    const raw=await req.text();if(raw.length>128)return response(400,{error:'invalid-request'});
    const data=JSON.parse(raw);
    if(!data||Object.keys(data).length!==1||!allowed(this.env,data.userId))return response(403,{error:'preview-account-denied'});
    const r=await this.room.issueVerifiedAccount(data.userId);
    return r.ok?response(200,{ticket:r.ticket,protocol:PROTOCOL,ttlSeconds:30}):response(429,{error:r.reason});
   }
   if(url.pathname==='/ws'&&req.method==='GET'&&/^websocket$/i.test(req.headers.get('Upgrade')||'')){
    const ticket=ticketFrom(req);
    if(!ticket)return response(401,{error:'invalid-preview-ticket'});
    const pair=new WebSocketPair(),socket=pair[1];socket.accept();
    const r=await this.room.connect(ticket,socket);
    if(!r.ok){try{socket.close(1008,'preview-admission-denied')}catch{}return response(403,{error:r.reason})}
    return new Response(null,{status:101,webSocket:pair[0],headers:{'Sec-WebSocket-Protocol':PROTOCOL,'cache-control':'no-store'}});
   }
   return response(404,{error:'not-found'});
  }catch{return response(503,{error:'preview-unavailable'})}
 }
}
