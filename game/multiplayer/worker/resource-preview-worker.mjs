/**
 * Isolated resource preview only. Never bind production inventory or room
 * storage. No public route, CP, token or marketplace operations.
 */
import {createPrivateResourceSocketGateway} from '../private-resource-socket-gateway.mjs';
const HOST='https://game-resource-preview.climboria.fun',INTERNAL='https://resource-preview.internal';
const AUTH='https://unadepiwbovblkfjlksk.supabase.co/auth/v1/user',PROTOCOL='climboria-resource-preview-v1';
const UID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const TICKET=/^[a-f0-9]{64}$/;
const BUDGET_KEY='game:preview:resource-budget:v1',WINDOW=300000,ADMISSION_HEADROOM=65000;
const LIMITS=Object.freeze({auth:24,ticket:24,admission:12});
const deny=reason=>({ok:false,reason});
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-WINDOW;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
function allowlist(env){
 const raw=env?.RESOURCE_PREVIEW_ACCOUNT_ALLOWLIST;
 if(typeof raw!=='string'||raw.length>200)return null;
 const ids=raw.split(',').map(s=>s.trim().toLowerCase());
 return ids.length===2&&ids.every(id=>UID.test(id))&&new Set(ids).size===2?new Set(ids):null;
}
function enabled(env){return env?.RESOURCE_PREVIEW_ENABLED==='true'&&!!allowlist(env)}
function allowed(env,id){return enabled(env)&&typeof id==='string'&&allowlist(env).has(id)}
const coordinate=p=>exact(p,['x','z'])&&Number.isFinite(p.x)&&Number.isFinite(p.z);
function validConfig(c){
 return exact(c,['site','spawn','terraceSpawn','gatherMs','regrowthTickMs','items'])&&
  ['forest-log','farm-plot'].includes(c.site)&&coordinate(c.spawn)&&
  (c.terraceSpawn===null||coordinate(c.terraceSpawn))&&
  (c.site!=='farm-plot'||c.terraceSpawn!==null)&&
  integer(c.gatherMs,100,60000)&&integer(c.regrowthTickMs,100,60000)&&
  exact(c.items,['wood','fiber'])&&Object.values(c.items).every(i=>exact(i,['weightGrams','stackLimit'])&&
   integer(i.weightGrams,1,100000)&&integer(i.stackLimit,1,10000));
}
function configuration(env){
 const raw=env?.RESOURCE_PREVIEW_CONFIGURATION;
 if(typeof raw!=='string'||raw.length>4096)return null;
 try{const c=JSON.parse(raw);return validConfig(c)?c:null}catch{return null}
}
function ticketFrom(req){
 const parts=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(s=>s.trim());
 if(parts.length!==2||!parts.includes(PROTOCOL))return null;
 const token=parts.find(p=>p.startsWith('t-'));
 return token&&TICKET.test(token.slice(2))?token.slice(2):null;
}
async function bounded(task,ms){
 const controller=new AbortController();let timer;
 try{return await Promise.race([Promise.resolve().then(()=>task(controller.signal)),new Promise((_,reject)=>{
  timer=setTimeout(()=>{controller.abort();reject(Error('resource-preview-timeout'))},ms);
 })])}finally{clearTimeout(timer)}
}
// A separate durable, non-renewing pilot budget. The admission cap,
// two-session limit, 60-second lifetime and socket rate limit jointly
// bound the number of resource commands; no new budget on restart.
export function createResourcePreviewBudget({storage,clock=Date.now}={}){
 if(typeof storage?.transaction!=='function'||typeof clock!=='function')
  throw Error('Isolated resource budget storage required');
 let failed=false;
 async function reserve(kind){
  if(failed||!Object.hasOwn(LIMITS,kind))return deny('resource-budget-denied');
  try{return await storage.transaction(async tx=>{
   const now=clock();if(!validTime(now))return deny('resource-budget-denied');
   let row=await tx.get(BUDGET_KEY);
   if(row===undefined){
    if(kind!=='auth')return deny('resource-budget-not-started');
    row={version:1,startedAt:now,lastAt:now,counts:{auth:0,ticket:0,admission:0}};
   }
   if(!exact(row,['version','startedAt','lastAt','counts'])||row.version!==1||
    !validTime(row.startedAt)||!validTime(row.lastAt)||row.lastAt<row.startedAt||
    now<row.lastAt||row.lastAt>row.startedAt+WINDOW||
    !exact(row.counts,Object.keys(LIMITS))||
    !Object.keys(LIMITS).every(k=>integer(row.counts[k],0,LIMITS[k])))
    return deny('resource-budget-denied');
   const expiresAt=row.startedAt+WINDOW;
   if(now>=expiresAt){
    if(row.lastAt<expiresAt)await tx.put(BUDGET_KEY,{...row,lastAt:expiresAt});
    return deny('resource-budget-expired');
   }
   if(kind==='admission'&&expiresAt-now<ADMISSION_HEADROOM)
    return deny('resource-budget-expired');
   if(row.counts[kind]>=LIMITS[kind])return deny('resource-budget-denied');
   await tx.put(BUDGET_KEY,{...row,lastAt:now,counts:{...row.counts,[kind]:row.counts[kind]+1}});
   return {ok:true,expiresAt};
  })}catch{failed=true;return deny('resource-budget-unavailable')}
 }
 return Object.freeze({reserve});
}
export function createResourcePreviewRoom({storage,config,allowAccount,clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 if(!validConfig(config)||typeof allowAccount!=='function')throw Error('Explicit isolated resource configuration required');
 // Only the fixed fixture catalog may resolve items. Copy the configured
 // values to prevent caller mutation of an already admitted room.
 const c=structuredClone(config),budget=createResourcePreviewBudget({storage,clock});
 let failed=false,deadline=0,last=clock();
 if(!validTime(last))throw Error('Invalid resource preview clock');
 function live(){
  const at=clock();
  if(!validTime(at)||at<last){failed=true;return false}
  last=at;return !failed&&at<deadline;
 }
 function allowedAccount(id){return live()&&allowAccount(id)===true}
 const gateway=createPrivateResourceSocketGateway({storage,site:c.site,spawn:c.spawn,terraceSpawn:c.terraceSpawn,
  gatherMs:c.gatherMs,regrowthTickMs:c.regrowthTickMs,clock,setTimer,clearTimer,allowAccount:allowedAccount,
  resolveItem:id=>Object.hasOwn(c.items,id)?{id,...c.items[id]}:null});
 function quarantine(){failed=true;gateway.quarantine()}
 async function permit(kind){
  if(failed)return deny('resource-budget-denied');
  const p=await budget.reserve(kind);
  if(!p.ok){quarantine();return p}
  deadline=p.expiresAt;
  if(!live()){quarantine();return deny('resource-budget-expired')}
  return p;
 }
 async function issueVerifiedAccount(id){
  if(typeof id!=='string'||!UID.test(id)||allowAccount(id)!==true)return deny('resource-account-denied');
  const p=await permit('ticket');if(!p.ok)return p;
  return gateway.issueVerifiedAccount(id);
 }
 async function connect(ticket,socket){
  if(typeof ticket!=='string'||!TICKET.test(ticket))return deny('invalid-resource-ticket');
  const p=await permit('admission');if(!p.ok)return p;
  return gateway.connect(ticket,socket);
 }
 return Object.freeze({reserveAuth:()=>permit('auth'),issueVerifiedAccount,connect,quarantine,reviewedForProduction:false});
}
export function createResourcePreviewWorker({fetchUser=(url,options)=>fetch(url,options)}={}){
 return {async fetch(req,env){
  if(!enabled(env))return response(503,{error:'preview-disabled'});
  const url=new URL(req.url);
  if(url.origin!==HOST||req.headers.get('Origin')!==HOST)return response(403,{error:'preview-origin-denied'});
  if(!configuration(env)||!env.RESOURCE_PREVIEW_ROOMS||typeof env.SUPABASE_PUBLISHABLE_KEY!=='string'||
   env.SUPABASE_PUBLISHABLE_KEY.length<16||env.SUPABASE_PUBLISHABLE_KEY.length>512)
   return response(503,{error:'preview-unconfigured'});
  try{
   const stub=env.RESOURCE_PREVIEW_ROOMS.get(env.RESOURCE_PREVIEW_ROOMS.idFromName('resource-preview-v1'));
   if(url.pathname==='/ticket'&&req.method==='POST'&&!url.search){
    const auth=req.headers.get('Authorization')||'';
    if(!/^Bearer [A-Za-z0-9._-]{1,4096}$/.test(auth))return response(401,{error:'login-required'});
    const p=await bounded(signal=>stub.fetch(new Request(INTERNAL+'/_auth',{method:'POST',signal})),3500);
    if(p.status!==204)return response(429,{error:'preview-budget-denied'});
    const user=await bounded(async signal=>{
     const r=await fetchUser(AUTH,{headers:{Authorization:auth,apikey:env.SUPABASE_PUBLISHABLE_KEY,Accept:'application/json'},signal,redirect:'error'});
     return r.ok?await r.json():null;
    },6500);
    if(!user||typeof user.id!=='string'||user.is_anonymous!==false||user.app_metadata?.provider==='anonymous'||
     !allowed(env,user.id.toLowerCase()))return response(403,{error:'preview-account-denied'});
    return await bounded(signal=>stub.fetch(new Request(INTERNAL+'/_ticket',{method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({userId:user.id.toLowerCase()}),signal})),3500);
   }
   if(url.pathname==='/ws'&&!url.search&&req.method==='GET'&&/^websocket$/i.test(req.headers.get('Upgrade')||'')){
    if(!ticketFrom(req))return response(401,{error:'invalid-preview-ticket'});
    return stub.fetch(new Request(INTERNAL+'/ws',{headers:req.headers}));
   }
   return response(404,{error:'not-found'});
  }catch{return response(503,{error:'preview-unavailable'})}
 }};
}
export default createResourcePreviewWorker();
export class ResourcePreviewRoom{
 constructor(state,env){
  this.env=env;this.room=null;this.config=env?.RESOURCE_PREVIEW_CONFIGURATION;
  const c=configuration(env);
  if(enabled(env)&&c){
   try{this.room=createResourcePreviewRoom({storage:state.storage,config:c,allowAccount:id=>allowed(this.env,id)})}catch{}
  }
 }
 async fetch(req){
  if(!enabled(this.env)||!this.room||this.config!==this.env.RESOURCE_PREVIEW_CONFIGURATION){
   this.room?.quarantine();return response(503,{error:'preview-disabled'});
  }
  const url=new URL(req.url);
  if(url.origin!==INTERNAL||url.search)return response(403,{error:'preview-internal-only'});
  try{
   if(url.pathname==='/_auth'&&req.method==='POST'){
    const p=await this.room.reserveAuth();
    return p.ok?new Response(null,{status:204,headers:{'cache-control':'no-store'}}):response(429,{error:p.reason});
   }
   if(url.pathname==='/_ticket'&&req.method==='POST'){
    const raw=await req.text();if(raw.length>128)return response(400,{error:'invalid-request'});
    const data=JSON.parse(raw);
    if(!exact(data,['userId'])||!allowed(this.env,data.userId))return response(403,{error:'preview-account-denied'});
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
