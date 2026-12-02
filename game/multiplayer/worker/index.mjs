/**
 * Climboria GAME ONLY — authenticated Jarrell's Peak registered-player room gateway.
 * The owner-approved Game Worker has deployment evidence; public Game source
 * currently enables a registered-account multiplayer/World Chat pilot. These
 * facts do not prove real two-account acceptance or physical mobile performance.
 * Supabase authentication remains server-side before one-use WS tickets.
 * No browser-supplied health, damage, inventory, loot or payment values
 * authorize gameplay state. PvP damage and grabbing remain disabled.
 */
import {PresenceRoom} from '../presence-room.mjs';
import {modernItem,quoteWeaponEnhancement,weaponEnhancementStats} from '../../modern-gear.mjs';
import {createPrivatePersonalStorage} from '../private-personal-storage.mjs';
import {createPrivateCpEconomy} from '../private-cp-economy.mjs';
import {createRegisteredMasteryProfile} from '../private-mastery-ledger.mjs';
import {ServerCombatState} from '../server-combat-state.mjs';

const ROOM='jarrell-peak';
const CP_OBJECT='climboria-global-cp-v1',CP_AUTHORITY='preview-cp-economy-fixture';
const STORAGE_AUTHORITY='preview-personal-storage-fixture';
function masteryThresholds(env){
 const raw=env?.GAME_MASTERY_RANK_THRESHOLDS;
 if(env?.GAME_MASTERY_PROFILE_ENABLED!=='true'||typeof raw!=='string'||!/^\d+,\d+,\d+,\d+$/.test(raw))return null;
 const values=raw.split(',').map(Number);
 return values.every((value,index)=>Number.isSafeInteger(value)&&value>(values[index-1]??0))?values:null;
}
function registeredMastery(storage,accountId,thresholds){
 return createRegisteredMasteryProfile({storage,thresholds,resolveOwner:registeredOwner(accountId)});
}
const profileEnabled=env=>masteryThresholds(env)!==null||env?.GAME_CP_PROFILE_ENABLED==='true'||env?.GAME_STORAGE_PROFILE_ENABLED==='true';
const storageMovementEnabled=env=>env?.GAME_STORAGE_MOVEMENT_ENABLED==='true'&&env?.GAME_STORAGE_PROFILE_ENABLED==='true';
function approvedCpProvisioning(body,env){
 return typeof env?.GAME_CP_PROVISIONING_QUEUE==='string'&&env.GAME_CP_PROVISIONING_QUEUE.length>0&&
  typeof env.GAME_CP_PROVISIONING_ID==='string'&&/^[A-Za-z0-9_-]{32,100}$/.test(env.GAME_CP_PROVISIONING_ID)&&
  body?.type==='initialize-cp-ledger'&&body.approvalId===env.GAME_CP_PROVISIONING_ID;
}
const storageEnrollmentEnabled=env=>env?.GAME_STORAGE_ENROLLMENT_ENABLED==='true'&&
 env?.GAME_STORAGE_PROFILE_ENABLED==='true';
const storageUpgradeEnabled=env=>env?.GAME_STORAGE_UPGRADES_ENABLED==='true'&&
 env?.GAME_STORAGE_PROFILE_ENABLED==='true'&&env?.GAME_CP_PROFILE_ENABLED==='true';
const storageEquipmentEnabled=env=>env?.GAME_STORAGE_PROFILE_ENABLED==='true'&&env?.GAME_STORAGE_EQUIPMENT_ENABLED==='true';
function registeredOwner(accountId){
 return (sessionId,roomId)=>sessionId===accountId?
  {sessionId,roomId,accountId,registered:true,actorType:'player'}:null;
}
function registeredStorage(storage,accountId,resolveSeed,resolveUpgrade=null){
 return createPrivatePersonalStorage({roomId:STORAGE_AUTHORITY,storage,resolveOwner:registeredOwner(accountId),
  resolveTransfer:()=>null,resolveSeed,resolveUpgrade,
  resolveItem(id){
   const item=modernItem(id);
   return item?.weightGrams&&['weapon','shield'].includes(item.kind)?
    {id,weightGrams:item.weightGrams,stackLimit:1,slot:item.kind==='weapon'?'main-hand':'off-hand'}:null;
  }
 });
}
const TRUSTED_ORIGINS=new Set(['https://climboria.fun','https://www.climboria.fun']);
const MAX_AUTH_BYTES=4096,MAX_JSON_BYTES=1024,BODY_READ_DEADLINE_MS=5000,SESSION_TTL=30_000,MAX_PENDING=32,MAX_PENDING_PER_USER=2;
// Bound abusive socket bursts; normal Game presence publishes movement at ~4 Hz.
const MESSAGE_WINDOW_MS=1000,MAX_MESSAGES_PER_WINDOW=24;
// Authenticated, room-only WORLD CHAT. Never persist chat or trust client identity.
const CHAT_COOLDOWN_MS=2500,CHAT_MAX_CHARACTERS=160,CHAT_MAX_WIRE_BYTES=384;
const AUTH_DEADLINE_MS=6500,TICKET_ISSUE_DEADLINE_MS=3500;
const chatForbidden=/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
const allowedName=/^[A-Za-z0-9 _-]{2,24}$/;
const allowedModels=new Set(['Adventurer','Jarrell','Lheiz']);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const verifiedPeerId=/^s_[a-f0-9]{32}$/;
const SERVER_RESUME_AGE_MS=30*86400000,SERVER_RESUME_WRITE_MS=6000;
const validResumePosition=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]))&&
 Math.abs(p.x)<=10000&&Math.abs(p.z)<=10000&&p.y>=-200&&p.y<=2000;
const isValidResumeRecord=r=>r&&validResumePosition(r.position)&&Number.isFinite(r.at)&&
 r.at<=Date.now()+60000&&Date.now()-r.at<=SERVER_RESUME_AGE_MS;
const response=(status,data,origin)=>new Response(JSON.stringify(data),{
 status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store',
  ...(TRUSTED_ORIGINS.has(origin)?{'access-control-allow-origin':origin,'vary':'Origin'}:{})}
});
function validOrigin(request){return TRUSTED_ORIGINS.has(request.headers.get('Origin'))}
// AbortSignal alone cannot bound a hung fetch, response body parse or DO
// operation that ignores abort. The actual wall-clock deadline encompasses
// the whole stage and returns a safe 503 instead of hanging room login.
async function withGatewayDeadline(task,ms){
 const controller=new AbortController();
 let timer;
 try{
  const deadline=new Promise((_,reject)=>{
   timer=setTimeout(()=>{
    controller.abort();
    reject(Error('game-room-upstream-timeout'));
   },ms);
  });
  return await Promise.race([Promise.resolve().then(()=>task(controller.signal)),deadline]);
 }finally{clearTimeout(timer)}
}
async function readBoundedJSON(req){
 // Enforce the actual UTF-8 WIRE byte budget while reading. A forged or
 // missing Content-Length must never let us buffer an unbounded request.
 // A slow client can also hold reader.read() forever without exceeding
 // MAX_JSON_BYTES; bound the entire stream and never await a blocked cancel.
 const header=req.headers.get('content-length');
 if(header!==null&&(!/^\d+$/.test(header)||Number(header)>MAX_JSON_BYTES))
  return null;
 if(!req.body)return null;
 const reader=req.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 const cancel=reason=>{
  try{void Promise.resolve(reader.cancel(reason)).catch(()=>{})}catch{}
 };
 let bytes=0,text='',timer;
 const readWork=(async()=>{
  try{
   while(true){
    const {value,done}=await reader.read();
    if(done)break;
    if(!(value instanceof Uint8Array))throw Error('invalid-body-chunk');
    bytes+=value.byteLength;
    if(bytes>MAX_JSON_BYTES){
     cancel('body-too-large');
     return null;
    }
    text+=decoder.decode(value,{stream:true});
   }
   text+=decoder.decode();
   return JSON.parse(text);
  }catch{
   cancel('invalid-body');
   return null;
  }
 })();
 const timedOut=new Promise(resolve=>{
  timer=setTimeout(()=>{
   cancel('body-deadline');
   resolve(null);
  },BODY_READ_DEADLINE_MS);
 });
 try{return await Promise.race([readWork,timedOut])}
 finally{clearTimeout(timer)}
}
async function verifyRegisteredUser(authorization,env,origin){
 let verifiedUser;
 try{
  const endpoint=new URL('/auth/v1/user',env.SUPABASE_URL);
  if(endpoint.protocol!=='https:'||endpoint.hostname!=='unadepiwbovblkfjlksk.supabase.co')
    return response(503,{error:'auth-provider-misconfigured'},origin);
  const authResult=await withGatewayDeadline(async signal=>{
   const userResponse=await fetch(endpoint,{headers:{
    Authorization:authorization,apikey:env.SUPABASE_PUBLISHABLE_KEY,Accept:'application/json'
   },signal});
   if(!userResponse.ok)return {ok:false};
   return {ok:true,user:await userResponse.json()};
  },AUTH_DEADLINE_MS);
  if(!authResult.ok)return response(401,{error:'invalid-auth-session'},origin);
  verifiedUser=authResult.user;
 }catch{return response(503,{error:'auth-service-unavailable'},origin)}
 if(!uuid.test(verifiedUser?.id||''))return response(401,{error:'invalid-auth-identity'},origin);
 // Supabase anonymous sign-ins may have real UUIDs and valid short-lived
 // bearer tokens. A verified UUID alone is not a registered Game account.
 // Each signed-in Game endpoint requires a registered account.
 if(verifiedUser.is_anonymous===true||verifiedUser.app_metadata?.provider==='anonymous')
  return response(401,{error:'registered-game-account-required'},origin);
 return verifiedUser;
}
export const gateway={
 async queue(batch,env){
  if(!env?.GAME_CP_PROVISIONING_QUEUE||batch.queue!==env.GAME_CP_PROVISIONING_QUEUE)return;
  for(const message of batch.messages){
   if(!approvedCpProvisioning(message.body,env)){
    message.ack();
    continue;
   }
   try{
    const result=await withGatewayDeadline(signal=>{
     const cp=env.ROOMS.get(env.ROOMS.idFromName(CP_OBJECT));
     return cp.fetch(new Request('https://room.internal/_cp-provision',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({
       type:message.body.type,approvalId:message.body.approvalId
      }),signal
     }));
    },TICKET_ISSUE_DEADLINE_MS);
    if(result.ok){message.ack();continue}
    if(result.status===409){
     console.warn('Game CP provisioning refused because existing ledger state is incomplete.');
     message.ack();
     continue;
    }
   }catch{}
   message.retry();
  }
 },
 async fetch(req,env,ctx){
  const origin=req.headers.get('Origin');
  const url=new URL(req.url);
  if(url.pathname==='/health'&&req.method==='GET')
   return response(200,{service:'climboria-game-room',deployedGateway:true,nearbyChatEnabled:true,gameplayPvP:false},origin);
  // /health proves only that code is deployed. /ready must also contact
  // the real ROOM durable object and perform a bounded read of its storage.
  // An installed binding alone cannot certify migration/storage availability.
  // No authentication tokens, accounts or public gameplay state are used.
  if(url.pathname==='/ready'&&req.method==='GET'){
   const configured=!!(env?.ROOMS&&typeof env.ROOMS.get==='function'&&
    typeof env.ROOMS.idFromName==='function'&&
    typeof env.SUPABASE_PUBLISHABLE_KEY==='string'&&
    env.SUPABASE_PUBLISHABLE_KEY.length>=16&&
    env.SUPABASE_PUBLISHABLE_KEY.length<=512&&
    env.SUPABASE_URL==='https://unadepiwbovblkfjlksk.supabase.co');
   let durableObjectReady=false;
   if(configured){
    const abort=new AbortController();
    let deadlineTimer;
    try{
     // A Request.signal alone does not guarantee a response: a broken
     // Durable Object stub or a stalled response.json() may ignore abort.
     // Bound the entire internal storage probe with a real deadline, and
     // never claim staging ready when the probe is late or malformed.
     const probeWork=(async()=>{
      const stub=env.ROOMS.get(env.ROOMS.idFromName(ROOM));
      const probe=await stub.fetch(new Request('https://room.internal/_ready',{
       method:'GET',signal:abort.signal
      }));
      if(probe.status!==200)return false;
      const data=await probe.json();
      return data?.durableObjectReady===true;
     })();
     const timedOut=new Promise(resolve=>{
      deadlineTimer=setTimeout(()=>{
       abort.abort();
       resolve(false);
      },3500);
     });
     durableObjectReady=(await Promise.race([probeWork,timedOut]))===true;
    }catch{
     // Fail closed on missing migration, Durable Object storage errors,
     // unavailable object, stalled storage response or malformed JSON.
    }finally{
     clearTimeout(deadlineTimer);
    }
   }
   return response(configured&&durableObjectReady?200:503,{
    service:'climboria-game-room',bindingsConfigured:configured,
    durableObjectReady,gameplayPvP:false
   },origin);
  }
  if(!validOrigin(req))return response(403,{error:'origin-not-allowed'},origin);
  if(url.pathname==='/cp/profile'||url.pathname==='/storage/equipment'||url.pathname==='/storage/upgrade'||url.pathname==='/mastery/profession'){
   const equipmentWrite=url.pathname==='/storage/equipment',upgradeWrite=url.pathname==='/storage/upgrade';
   const professionWrite=url.pathname==='/mastery/profession';
   const mutation=equipmentWrite||upgradeWrite||professionWrite;
   const enabled=professionWrite?masteryThresholds(env)!==null:equipmentWrite?storageEquipmentEnabled(env):upgradeWrite?storageUpgradeEnabled(env):profileEnabled(env);
   if(!enabled)return response(404,{error:'not-found'},origin);
   if(req.method==='OPTIONS')
    return new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'vary':'Origin',
     'access-control-allow-methods':mutation?'POST,OPTIONS':'GET,OPTIONS',
     'access-control-allow-headers':mutation?'authorization,content-type':'authorization',
     'cache-control':'no-store'}});
   if(req.method!==(mutation?'POST':'GET')||url.search)return response(400,{error:'invalid-request'},origin);
   if(!env.ROOMS||!env.SUPABASE_PUBLISHABLE_KEY||!env.SUPABASE_URL)
    return response(503,{error:'cp-unavailable'},origin);
   const authorization=req.headers.get('Authorization')||'';
   const match=/^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization);
   if(!match||match[1].length>MAX_AUTH_BYTES)return response(401,{error:'login-required'},origin);
   const user=await verifyRegisteredUser(authorization,env,origin);
   if(user instanceof Response)return user;
   const payload={accountId:user.id};
   if(mutation){
    const intent=await readBoundedJSON(req);
    if(!intent||typeof intent!=='object')return response(400,{error:'invalid-request'},origin);
    if(equipmentWrite)Object.assign(payload,{slot:intent.slot,index:intent.index,revision:intent.revision});
    else if(professionWrite)Object.assign(payload,{id:intent.id,selected:intent.selected,revision:intent.revision});
    else Object.assign(payload,{purpose:intent.purpose,id:intent.id,revision:intent.revision});
   }
   try{
    const path=professionWrite?'/_mastery-profession':equipmentWrite?'/_storage-equipment':upgradeWrite?'/_storage-upgrade':'/_cp-profile';
    const result=await withGatewayDeadline(async signal=>{
     const cp=env.ROOMS.get(env.ROOMS.idFromName(CP_OBJECT));
     const reply=await cp.fetch(new Request('https://room.internal'+path,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),signal
     }));
     return {status:reply.status,body:reply.ok?await reply.json():null};
    },TICKET_ISSUE_DEADLINE_MS);
    if(result.body?.ok===true)return response(200,result.body,origin);
    if(mutation&&result.status===409)return response(409,{error:professionWrite?'profession-changed':equipmentWrite?'equipment-changed':'upgrade-unavailable'},origin);
   }catch{}
   return response(503,{error:professionWrite?'mastery-unavailable':mutation?'storage-unavailable':'cp-unavailable'},origin);
  }
  if(url.pathname==='/ticket'&&req.method==='OPTIONS')
   return new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'vary':'Origin',
    'access-control-allow-methods':'POST,OPTIONS','access-control-allow-headers':'authorization,content-type',
    'access-control-max-age':'300','cache-control':'no-store'}});
  if(!env?.ROOMS||!env?.SUPABASE_PUBLISHABLE_KEY||!env?.SUPABASE_URL)
   return response(503,{error:'trusted-game-room-unconfigured'},origin);
  const stub=env.ROOMS.get(env.ROOMS.idFromName(ROOM));
  if(url.pathname==='/ticket'&&req.method==='POST'){
   const authorization=req.headers.get('Authorization')||'';
   const match=/^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization);
   if(!match||match[1].length>MAX_AUTH_BYTES)return response(401,{error:'login-required'},origin);
   const payload=await readBoundedJSON(req);
   if(!payload||typeof payload!=='object')return response(400,{error:'invalid-request'},origin);
   const identity=await verifyRegisteredUser(authorization,env,origin);
   if(identity instanceof Response)return identity;
   const verifiedUser=identity;
   const ticket=crypto.randomUUID().replace(/-/g,'')+crypto.randomUUID().replace(/-/g,'');
   const name=allowedName.test(payload.name||'')?payload.name:'Explorer';
   const model=allowedModels.has(payload.model)?payload.model:'Adventurer';
   let issued;
   try{
    issued=await withGatewayDeadline(async signal=>{
     const res=await stub.fetch('https://room.internal/_ticket',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({ticket,userId:verifiedUser.id,name,model}),signal
     });
     return {res,body:res.ok?await res.json():null};
    },TICKET_ISSUE_DEADLINE_MS);
   }catch{
    // A late Durable Object reply must never expose a stale ticket, even
    // when the underlying stub ignores cancellation. This ticket's random
    // value is not returned to any client on timeout.
    return response(503,{error:'room-unavailable'},origin);
   }
   // A full room or per-account ticket cap is a temporary capacity limit,
   // not a service outage. Keep internal room details private, and do not
   // promote an unexpected internal status to the public API.
   if(!issued.res.ok){
    if(issued.res.status===429)return response(429,{error:'room-busy'},origin);
    return response(503,{error:'room-unavailable'},origin);
   }
   if(storageEnrollmentEnabled(env)&&typeof ctx?.waitUntil==='function'){
    ctx.waitUntil(withGatewayDeadline(async signal=>{
     const account=env.ROOMS.get(env.ROOMS.idFromName(CP_OBJECT));
     const reply=await account.fetch(new Request('https://room.internal/_storage-enroll',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({accountId:verifiedUser.id}),signal
     }));
     if(!reply.ok)throw Error('Registered storage enrollment unavailable');
    },TICKET_ISSUE_DEADLINE_MS).catch(()=>{
     // Admission stays usable. A later authenticated admission retries without changing existing inventory.
    }));
   }
   return response(200,{ticket,protocol:'climboria-v1',ttlSeconds:30,
    ...(storageMovementEnabled(env)?{encumbranceEnabled:true}:{}),
    ...(validResumePosition(issued.body?.resumePosition)?{resumePosition:issued.body.resumePosition}:{})},origin);
  }
  if(url.pathname==='/ws'&&req.method==='GET'&&/websocket/i.test(req.headers.get('Upgrade')||'')){
   return stub.fetch(new Request('https://room.internal/ws',{method:'GET',headers:req.headers}));
  }
  return response(404,{error:'not-found'},origin);
 }
};

export default gateway;

export class JarrellRoom {
 constructor(state,env){
  this.state=state;this.env=env;
  if(!state?.storage)throw Error('Durable Object storage required for one-use session tickets');
  this.room=new PresenceRoom({roomId:ROOM,limit:32});
  // Registered pilot is enabled. This state handles invitation consent only;
  // no ATTACK packet is ever passed to ServerCombatState.attack.
  this.combat=new ServerCombatState({room:this.room});
  this.lastPunch=new Map();
  this.lastChat=new Map();
  this.userSockets=new Map();
  this.spawned=new Set();
  this.lastResumeWrite=new Map();
 }
 async fetch(req){
  const url=new URL(req.url);
  if(url.pathname==='/_cp-provision'&&req.method==='POST'){
   const body=await readBoundedJSON(req);
   if(!approvedCpProvisioning(body,this.env))return response(403,{error:'cp-provisioning-denied'});
   const cp=createPrivateCpEconomy({
    roomId:CP_AUTHORITY,storage:this.state.storage,resolveOwner:()=>null,resolveEarn:()=>null,
    resolveSpend:()=>null,resolveInitialization:intent=>intent===body.approvalId
   });
   const result=await cp.initialize(body.approvalId);
   if(result.ok)return response(200,{initialized:true});
   if(result.reason==='cp-already-initialized'){
    const current=await cp.supply();
    if(current.ok)return response(200,{initialized:true});
    if(current.reason!=='cp-storage-unavailable')return response(409,{error:'cp-existing-state-invalid'});
   }
   return response(503,{error:'cp-provisioning-unavailable'});
  }
  if(url.pathname==='/_storage-enroll'&&req.method==='POST'){
   if(!storageEnrollmentEnabled(this.env))return response(404,{error:'not-found'});
   const payload=await readBoundedJSON(req);
   if(typeof payload?.accountId!=='string'||!uuid.test(payload.accountId))return response(400,{error:'invalid-account'});
   const {accountId}=payload;
   const inventory=registeredStorage(this.state.storage,accountId,intent=>intent===accountId?
    {roomId:STORAGE_AUTHORITY,intent,verified:true,accountId,backpack:[]}:null);
   const result=await inventory.initialize(accountId);
   if(result.ok||result.reason==='storage-already-initialized')return response(200,{ok:true});
   return response(503,{error:'storage-enrollment-unavailable'});
  }
  if(url.pathname==='/_storage-equipment'&&req.method==='POST'){
   if(!storageEquipmentEnabled(this.env))return response(404,{error:'not-found'});
   const payload=await readBoundedJSON(req);
   if(typeof payload?.accountId!=='string'||!uuid.test(payload.accountId))return response(400,{error:'invalid-account'});
   const {accountId,slot,index,revision}=payload;
   const inventory=registeredStorage(this.state.storage,accountId,()=>null);
   const result=await inventory.setEquipment(accountId,{slot,index,revision});
   if(result.ok)return response(200,{ok:true});
   if(result.reason==='personal-storage-unavailable')return response(503,{error:'equipment-unavailable'});
   return response(409,{error:'equipment-changed'});
  }
  if(url.pathname==='/_storage-upgrade'&&req.method==='POST'){
   if(!storageUpgradeEnabled(this.env))return response(404,{error:'not-found'});
   const intent=await readBoundedJSON(req);
   if(typeof intent?.accountId!=='string'||!uuid.test(intent.accountId)||typeof intent.id!=='string'||!uuid.test(intent.id)||
      !['bag-expansion','vault-expansion'].includes(intent.purpose)||!Number.isSafeInteger(intent.revision)||intent.revision<0)
    return response(409,{error:'upgrade-unavailable'});
   const {accountId,purpose,revision}=intent,orderId=accountId+'_'+intent.id;
   const owner=registeredOwner(accountId);
   const storage=this.state.storage;
   const inventory=registeredStorage(storage,accountId,()=>null,(sessionId,order,roomId)=>sessionId===accountId&&order===orderId?
    {roomId,sessionId,accountId,orderId,purpose,revision,eligible:true}:null);
   const view=await inventory.inspect(accountId);
   const quote=view.upgrades?.[purpose==='bag-expansion'?'bag':'vault'];
   if(!view.ok||view.revision!==revision||!quote)return response(409,{error:'upgrade-unavailable'});
   const cp=createPrivateCpEconomy({roomId:CP_AUTHORITY,storage,resolveOwner:owner,
    resolveEarn:()=>null,resolveInitialization:()=>false,applyStorageUpgrade:inventory.applyUpgradeInTransaction,
    resolveSpend:(sessionId,order,roomId)=>sessionId===accountId&&order===orderId?
     {roomId,sessionId,accountId,orderId,purpose,cost:quote.cost,verified:true}:null
   });
   const result=await cp.spend(accountId,orderId);
   if(result.ok)return response(200,{ok:true});
   if(result.reason==='cp-storage-unavailable')return response(503,{error:'upgrade-unavailable'});
   return response(409,{error:'upgrade-unavailable'});
  }
  if(url.pathname==='/_mastery-profession'&&req.method==='POST'){
   const thresholds=masteryThresholds(this.env);
   if(!thresholds)return response(404,{error:'not-found'});
   const intent=await readBoundedJSON(req);
   if(typeof intent?.accountId!=='string'||!uuid.test(intent.accountId))return response(400,{error:'invalid-account'});
   const {accountId,id,selected,revision}=intent;
   const result=await registeredMastery(this.state.storage,accountId,thresholds).setProfession(accountId,id,selected,revision);
   if(result.ok)return response(200,{ok:true});
   if(result.reason==='mastery-storage-unavailable')return response(503,{error:'mastery-unavailable'});
   return response(409,{error:'profession-changed'});
  }
  if(url.pathname==='/_cp-profile'&&req.method==='POST'){
   if(!profileEnabled(this.env))return response(404,{error:'not-found'});
   const data=await readBoundedJSON(req);
   if(!uuid.test(data?.accountId||''))return response(400,{error:'invalid-account'});
   const accountId=data.accountId;
   const resolveOwner=registeredOwner(accountId);
   try{
    const profile=await this.state.storage.transaction(async tx=>{
     const storage={transaction:read=>read(tx)};
     const fields={};
     const thresholds=masteryThresholds(this.env);
     if(thresholds){
      const mastery=await registeredMastery(storage,accountId,thresholds).inspectProfile(accountId);
      if(mastery.ok)fields.mastery=mastery;
     }
     if(this.env.GAME_CP_PROFILE_ENABLED==='true'){
      const cp=createPrivateCpEconomy({roomId:CP_AUTHORITY,storage,resolveOwner,
       resolveEarn:()=>null,resolveSpend:()=>null,resolveInitialization:()=>false});
      const result=await cp.inspect(accountId);
      if(result.ok){
       const {currency,max,balance,unmined,circulating}=result;
       Object.assign(fields,{currency,max,balance,unmined,circulating});
      }
     }
     if(this.env.GAME_STORAGE_PROFILE_ENABLED==='true'){
      const inventory=registeredStorage(storage,accountId,()=>null);
      const result=await inventory.inspect(accountId);
      if(result.ok){
       const {occupied,slots,grams,capacityGrams,movementPenalty,attackSpeedPenalty,staminaCostIncrease}=result.backpack;
       const projectGear=({item:id,quantity,enhancementLevel=0,enhancementHistory,durability})=>{
        const {name,kind,weightGrams,damage,speed,blockPercent}=modernItem(id);
        const enhanced=weaponEnhancementStats(id,enhancementLevel);
        const quote=quoteWeaponEnhancement(id,enhancementLevel);
        return {name,kind,quantity,weightGrams,damage,speed,blockPercent,
         ...(enhanced?{enhancementLevel:enhanced.level,damageHundredths:enhanced.damageHundredths}:{}),
         ...(durability!==undefined?{durability}:{}),...(enhancementHistory?{enhancementHistory}:{}),
         ...(quote?{nextEnhancement:{level:quote.next.level,costCp:quote.costCp,chanceBasisPoints:quote.chanceBasisPoints}}:{})};
       };
       fields.storage={occupied,slots,grams,capacityGrams,movementPenalty,attackSpeedPenalty,staminaCostIncrease,
        vaultOccupied:result.vault.occupied,vaultSlots:result.vault.slots,backpackItems:result.backpack.stacks.map(projectGear),
        vaultItems:result.vault.stacks.map(projectGear),
        ...(storageMovementEnabled(this.env)?{affectsGameplay:true}:{})};
       if(this.env.GAME_STORAGE_DEATH_HISTORY_ENABLED==='true'&&result.deathHistory)
        fields.storage.deaths=result.deathHistory;
       if(storageUpgradeEnabled(this.env)&&Object.hasOwn(fields,'balance')&&result.upgrades){
        fields.storage.upgrades={revision:result.revision,...result.upgrades};
       }
       if(storageEquipmentEnabled(this.env)){
        const itemIndex=slot=>result.backpack.stacks.findIndex(stack=>stack.id===result.equipment[slot]);
        fields.storage.equipment={revision:result.revision,mainHand:itemIndex('main-hand'),offHand:itemIndex('off-hand')};
       }
      }
     }
     return fields;
    });
    if(Object.keys(profile).length)return response(200,{ok:true,...profile});
   }catch{}
   return response(503,{error:'cp-unavailable'});
  }
  if(url.pathname==='/_ready'&&req.method==='GET'){
   // Server-internal, read-only storage probe: neither mints tickets nor
   // advertises that Supabase accounts/GLBs/World Chat were actually tested.
   try{
    await this.state.storage.get('climboria-game-room-readiness-probe');
    return response(200,{durableObjectReady:true});
   }catch{return response(503,{durableObjectReady:false})}
  }
  if(url.pathname==='/_ticket'&&req.method==='POST'){
   const data=await readBoundedJSON(req);
   if(!data||!new RegExp('^[a-f0-9]{64}$').test(data.ticket||'')||
      !uuid.test(data.userId||'')||!allowedName.test(data.name||'')||!allowedModels.has(data.model))
    return response(400,{error:'invalid-ticket-data'});
   // One authenticated Supabase user must not fill all 32 pending tickets
   // and deny the room to everybody else. Count, prune and issue atomically;
   // multiple simultaneous ticket requests cannot race the limit.
   const result=await this.state.storage.transaction(async txn=>{
    const now=Date.now();
    const tickets=await txn.list({prefix:'ticket:'});
    let pending=0,owned=0;
    for(const [key,entry] of tickets){
     if(!entry||entry.expiresAt<=now){
      await txn.delete(key);
     }else{
      pending++;
      if(entry.userId===data.userId)owned++;
     }
    }
    if(pending>=MAX_PENDING||this.room.members.size>=32)
     return {status:429,error:'room-full'};
    // Two pending tickets permit a brief reconnect while still bounding
    // abuse from a single account; tickets expire after only 30 seconds.
    if(owned>=MAX_PENDING_PER_USER)
     return {status:429,error:'account-ticket-limit'};
    if(await txn.get('ticket:'+data.ticket))
     return {status:409,error:'duplicate-ticket'};
    const last=await txn.get('resume:'+data.userId);
    // New device/tab must receive the freshest validated in-room position,
    // not an older 6-second DO snapshot, even while another tab is active.
    const live=this.userSockets.get(data.userId);
    const liveMember=live&&this.spawned.has(live.id)?this.room.members.get(live.id):null;
    const resumePosition=validResumePosition(liveMember?.position)?
     {...liveMember.position}:isValidResumeRecord(last)?last.position:null;
    await txn.put('ticket:'+data.ticket,{...data,expiresAt:now+SESSION_TTL,
     ...(resumePosition?{resumePosition}:{})});
    return {status:201,ok:true,resumePosition};
   });
   return response(result.status,result.ok?{ok:true,
    ...(validResumePosition(result.resumePosition)?{resumePosition:result.resumePosition}:{})}:{error:result.error});
  }
  if(url.pathname!=='/ws'||!(/websocket/i.test(req.headers.get('Upgrade')||'')))
   return response(404,{error:'not-found'});
  const parts=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim());
  const ticketPart=parts.find(x=>/^t-[a-f0-9]{64}$/.test(x));
  if(!parts.includes('climboria-v1')||!ticketPart)
   return response(401,{error:'invalid-upgrade-ticket'});
  const ticket=ticketPart.slice(2);
  // Durable Object storage transaction prevents ticket loss on a cold restart
  // and atomically consumes it so concurrent WebSocket replays cannot join.
  const entry=await this.state.storage.transaction(async txn=>{
   const key='ticket:'+ticket,record=await txn.get(key);
   if(record)await txn.delete(key);
   return record;
  });
  if(!entry||entry.expiresAt<=Date.now())return response(401,{error:'expired-or-used-ticket'});
  const pair=new WebSocketPair(),client=pair[0],socket=pair[1];
  socket.accept();
  const id='s_'+crypto.randomUUID().replace(/-/g,'');
  // Bind one visible peer to one *server-verified* Supabase user identity.
  // Reconnecting from a second tab/device replaces the prior live socket.
  const prior=this.userSockets.get(entry.userId);
  if(prior){
   const priorMember=this.room.members.get(prior.id);
   if(this.spawned.has(prior.id)&&validResumePosition(priorMember?.position)){
    entry.resumePosition={...priorMember.position};
    await this.state.storage.put('resume:'+entry.userId,{
     position:entry.resumePosition,at:Date.now()
    }).catch(()=>{});
   }
   this.userSockets.delete(entry.userId);
   this.combat.disconnect(prior.id);
   this.room.disconnect(prior.id);
   this.lastPunch.delete(prior.id);
   this.lastChat.delete(prior.id);
   this.spawned.delete(prior.id);
   try{prior.socket.close(4001,'replaced-by-same-account')}catch{}
  }
  const connected=this.room.connect({
   trustedSessionId:id,name:entry.name,model:entry.model,
   announceImmediately:false, // not visible until valid Sanctuary spawn
   send:packet=>socket.send(JSON.stringify(packet))
  });
  if(!connected.ok){socket.close(1013,'room-unavailable');return response(503,{error:connected.reason})}
  this.userSockets.set(entry.userId,{id,socket});
  const persistPosition=force=>{
   const member=this.room.members.get(id),now=Date.now();
   if(!this.spawned.has(id)||!validResumePosition(member?.position))return;
   if(!force&&now-(this.lastResumeWrite.get(entry.userId)||0)<SERVER_RESUME_WRITE_MS)return;
   this.lastResumeWrite.set(entry.userId,now);
   // Persist only the room's validated coordinates, never browser claims.
   const write=this.state.storage.put('resume:'+entry.userId,{
    position:{...member.position},at:now
   }).catch(()=>{});
   // A socket close can be the last request for this Durable Object.
   // Keep the DO alive until the server-authoritative checkpoint commits.
   if(typeof this.state.waitUntil==='function')this.state.waitUntil(write);
  };
  const cleanup=()=>{
   if(this.userSockets.get(entry.userId)?.id===id)persistPosition(true);
   this.combat.disconnect(id);
   this.room.disconnect(id);this.lastPunch.delete(id);this.lastChat.delete(id);this.spawned.delete(id);
   if(this.userSockets.get(entry.userId)?.id===id){
    this.userSockets.delete(entry.userId);this.lastResumeWrite.delete(entry.userId);
   }
  };
  let windowStart=Date.now(),messagesThisWindow=0;
  socket.addEventListener('message',event=>{
   const receivedAt=Date.now();
   if(receivedAt-windowStart>=MESSAGE_WINDOW_MS){
    windowStart=receivedAt;messagesThisWindow=0;
   }
   if(++messagesThisWindow>MAX_MESSAGES_PER_WINDOW){
    // Attack/movement spam must not become unbounded parser work or denial-
    // response amplification. End this authenticated session and all consent.
    socket.close(1008,'message-rate-limit');cleanup();return;
   }
   if(typeof event.data!=='string'||event.data.length>512){socket.close(1009,'message-too-large');cleanup();return}
   let message;
   try{message=JSON.parse(event.data)}catch{socket.send(JSON.stringify({type:'rejected',reason:'invalid-json'}));return}
   if(!message||typeof message!=='object')return;
   if(message.type==='spawn'){
    const p=message.position;
    // First admission is Sanctuary-only. Existing registered players may
    // resume only at a previously server-validated coordinate bound to
    // their verified Supabase user ID, not arbitrary browser coordinates.
    const trustedResume=validResumePosition(entry.resumePosition)?entry.resumePosition:null;
    const initialValid=p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)&&
      (trustedResume?Math.hypot(p.x-trustedResume.x,p.y-trustedResume.y,p.z-trustedResume.z)<=3:
       Math.hypot(p.x,p.z+30)<=6&&p.y>=0&&p.y<=45);
    if(this.spawned.has(id)||!initialValid){
      socket.send(JSON.stringify({type:'rejected',reason:'invalid-initial-spawn'}));return;
    }
    const member=this.room.members.get(id);
    if(!member)return;
    member.position=trustedResume?{...trustedResume}:{x:p.x,y:p.y,z:p.z};
    member.lastMoveAt=Date.now();
    this.spawned.add(id);
    persistPosition(true);
    // The validated server-approved initial position is the first moment
    // other explorers may see this peer in 3D, the field map or chat roster.
    this.room.announce(id);
    // A real server acknowledgement lets the client enable World Chat only
    // after the initial spawn has been accepted, never just on WS upgrade.
    // A pending socket may have missed peer joins while waiting to spawn.
    // Reconcile only currently server-validated peers in the acceptance ack.
    const peers=this.room.snapshot().filter(peer=>peer.id!==id);
    socket.send(JSON.stringify({type:'spawn-accepted',id,position:{...member.position},peers,
      nearbyChatEnabled:true}));
    this.room.broadcast({type:'player-moved',id,position:{...member.position}},id);
    return;
   }
   if(message.type==='move'&&!this.spawned.has(id)){
    socket.send(JSON.stringify({type:'rejected',reason:'spawn-required'}));return;
   }
   if(message.type==='world-chat'||message.type==='nearby-chat'){
    const chatSeq=message.chatSeq;
    if(chatSeq!==undefined &&
       (!Number.isSafeInteger(chatSeq)||chatSeq<1||chatSeq>2147483647)){
     socket.send(JSON.stringify({type:'rejected',reason:'world-chat-invalid-text'}));return;
    }
    // Attach the validated per-message sequence to BOTH positive echoes
    // and rejections, so delayed cooldown failures cannot cancel a retry.
    const rejectChat=reason=>socket.send(JSON.stringify({type:'rejected',reason,
     ...(chatSeq===undefined?{}:{chatSeq})}));
    if(!this.spawned.has(id)){
     rejectChat('spawn-required');return;
    }
    if(typeof message.text!=='string'||message.text.length>320){
     rejectChat('world-chat-invalid-text');return;
    }
    // Optional validated sequence preserves legacy/manual QA clients.
    const text=message.text.trim().normalize('NFC');
    // Unicode and emoji are allowed; control/bidi characters and oversized
    // messages are rejected before reaching other authenticated peers.
    if(!text||[...text].length>CHAT_MAX_CHARACTERS||chatForbidden.test(text)||
       new TextEncoder().encode(text).byteLength>CHAT_MAX_WIRE_BYTES){
     rejectChat('world-chat-invalid-text');return;
    }
    const now=Date.now();
    if(now-(this.lastChat.get(id)??-Infinity)<CHAT_COOLDOWN_MS){
     rejectChat('world-chat-rate-limit');return;
    }
    const member=this.room.members.get(id);
    if(!member)return;
    this.lastChat.set(id,now);
    // Include the sender for a server-confirmed echo; never accept client IDs,
    // account info, timestamps, player HP, wallet, inventory or payment fields.
    const packet={type:message.type,id,name:member.name,text,at:now,
     ...(chatSeq===undefined?{}:{chatSeq})};
    if(message.type==='nearby-chat')this.room.broadcastNearby(packet,id,20);
    else this.room.broadcast(packet);
    return;
   }
   // Authenticated duel invitations are CONSENT SIGNALS, not HP damage.
   // The server binds the requesting identity to this socket's trusted id.
   // Client-supplied actorId/health/damage are always ignored.
   if(message.type==='duel-request'){
    if(!this.spawned.has(id)){
     socket.send(JSON.stringify({type:'rejected',reason:'spawn-required'}));return;
    }
    if(!verifiedPeerId.test(message.targetId||'')||!this.spawned.has(message.targetId)){
     socket.send(JSON.stringify({type:'rejected',reason:'invalid-or-unspawned-peer'}));return;
    }
    const result=this.combat.request(id,message.targetId);
    if(!result.ok){socket.send(JSON.stringify({type:'rejected',reason:result.reason}));return}
    try{
     const target=this.room.members.get(message.targetId);
     if(!target)throw Error('recipient-disconnected');
     target.send({type:'duel-invitation',fromId:id,expiresInMs:30000,combatDamageEnabled:false});
     socket.send(JSON.stringify({type:'duel-request-sent',targetId:message.targetId,combatDamageEnabled:false}));
    }catch{
     this.combat.cancel(id);
     socket.send(JSON.stringify({type:'rejected',reason:'duel-peer-unreachable'}));
    }
    return;
   }
   if(message.type==='duel-response'){
    if(!this.spawned.has(id)){
     socket.send(JSON.stringify({type:'rejected',reason:'spawn-required'}));return;
    }
    if(!verifiedPeerId.test(message.challengerId||'')||typeof message.accepted!=='boolean'){
     socket.send(JSON.stringify({type:'rejected',reason:'invalid-duel-response'}));return;
    }
    const result=this.combat.respond(id,message.challengerId,message.accepted);
    if(!result.ok){socket.send(JSON.stringify({type:'rejected',reason:result.reason}));return}
    // Acceptance records mutual intent ONLY. Real ATTACK damage remains
    // disabled: browser positions are not authoritative terrain physics.
    const data={type:'duel-response-received',fromId:id,accepted:message.accepted,combatDamageEnabled:false};
    const challenger=this.room.members.get(message.challengerId);
    try{
     if(!challenger)throw Error('challenger-disconnected');
     challenger.send(data);
    }catch{
     // Never acknowledge an accepted duel if the other socket cannot be
     // notified; withdraw consent and let a later authenticated invite retry.
     this.combat.cancel(id);
     socket.send(JSON.stringify({type:'rejected',reason:'duel-peer-unreachable'}));
     return;
    }
    socket.send(JSON.stringify({type:'duel-response-sent',challengerId:message.challengerId,accepted:message.accepted,combatDamageEnabled:false}));
    return;
   }
   if(message.type==='duel-cancel'){
    const state=this.combat.cancel(id);
    if(!state.ok){socket.send(JSON.stringify({type:'rejected',reason:state.reason}));return}
    const counterpart=this.room.members.get(state.counterpartId);
    if(counterpart){
     try{counterpart.send({type:'duel-cancelled',fromId:id,combatDamageEnabled:false})}catch{}
    }
    socket.send(JSON.stringify({type:'duel-cancelled',fromId:id,combatDamageEnabled:false}));
    return;
   }
   if(message.type==='punch'){
    if(!this.spawned.has(id))return;
    const now=Date.now(),last=this.lastPunch.get(id)??0;
    if(now-last<950)return;
    this.lastPunch.set(id,now);
    // A remote punch is an animation event, not a hit/damage calculation.
    this.room.broadcast({type:'player-punched',id,at:now},id);
    return;
   }
   const result=this.room.receive(id,message);
   if(result.ok&&message.type==='move')persistPosition(false);
   if(!result.ok)socket.send(JSON.stringify({type:'rejected',reason:result.reason}));
  });
  socket.addEventListener('close',cleanup);
  socket.addEventListener('error',cleanup);
  return new Response(null,{status:101,webSocket:client,
   headers:{'Sec-WebSocket-Protocol':'climboria-v1','cache-control':'no-store'}});
 }
}
