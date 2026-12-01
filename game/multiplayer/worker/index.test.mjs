import test from 'node:test';
import assert from 'node:assert/strict';
import gateway,{JarrellRoom} from './index.mjs';
import {createPrivatePersonalStorage} from '../private-personal-storage.mjs';
import {createPrivateCpEconomy} from '../private-cp-economy.mjs';

const ORIGIN='https://climboria.fun',uid='f3ead054-abb4-47ba-b311-5aa7fe483f10';
const token='eyJ.abcdef.signature',uid2='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const mkRequest=(path,{method='GET',headers={},body}={})=>new Request('https://game-room.example'+path,{method,headers:{Origin:ORIGIN,...headers},body});
const env=(doStub)=>({
 SUPABASE_URL:'https://unadepiwbovblkfjlksk.supabase.co',
 SUPABASE_PUBLISHABLE_KEY:'public-only',
 ROOMS:{idFromName:name=>name,get:id=>doStub}
});
test('staging /ready is fail-closed without required bindings, never claims real multiplayer QA',async()=>{
 const health=await gateway.fetch(mkRequest('/health'),{});
 assert.equal(health.status,200,'deployed gateway health alone is not authenticated-room readiness');
 assert.equal((await health.json()).nearbyChatEnabled,true,'health advertises deployed Nearby Chat without any credentials');
 const unknown=await gateway.fetch(mkRequest('/ready'),{});
 assert.equal(unknown.status,503,'empty environment cannot claim configured room');
 assert.deepEqual(await unknown.json(),{
  service:'climboria-game-room',bindingsConfigured:false,
  durableObjectReady:false,gameplayPvP:false
 });
 let probed=false;
 const bindings={
  ...env({fetch:async(request)=>{
   assert.equal(request.url,'https://room.internal/_ready');
   assert.equal(request.method,'GET');
   assert.ok(request.signal,'staging probe must be time bounded');
   probed=true;
   return new Response(JSON.stringify({durableObjectReady:true}),{status:200});
  }}),
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_TEST1234567890'
 };
 const ready=await gateway.fetch(mkRequest('/ready'),bindings);
 assert.equal(ready.status,200);
 assert.equal(probed,true,'installed Durable Object binding alone is not sufficient');
 assert.equal(ready.headers.get('cache-control'),'no-store');
 assert.deepEqual(await ready.json(),{
  service:'climboria-game-room',bindingsConfigured:true,
  durableObjectReady:true,gameplayPvP:false
 },'readiness checks only bindings + real Durable Object storage, NOT live two-account QA');
 const malformed=await gateway.fetch(mkRequest('/ready'),{
  ...bindings,SUPABASE_URL:'https://forged.example'
 });
 assert.equal(malformed.status,503,'wrong Supabase origin must be rejected');
 const missingRoom=await gateway.fetch(mkRequest('/ready'),{...bindings,ROOMS:null});
 assert.equal(missingRoom.status,503,'absent Durable Object binding must be rejected');
 const storageUnavailable=await gateway.fetch(mkRequest('/ready'),{
  ...bindings,ROOMS:{
   idFromName:name=>name,
   get:()=>({fetch:async()=>new Response(JSON.stringify({durableObjectReady:false}),{status:503})})
  }
 });
 assert.equal(storageUnavailable.status,503,'Durable Object migration/storage error must deny staging ready');
 assert.equal((await storageUnavailable.json()).durableObjectReady,false);
 const bogus=await gateway.fetch(mkRequest('/ready'),{
  ...bindings,ROOMS:{
   idFromName:name=>name,
   get:()=>({fetch:async()=>new Response(JSON.stringify({ready:true}),{status:200})})
  }
 });
 assert.equal(bogus.status,503,'successful HTTP alone cannot counterfeit an internal storage probe');
 const missingMigration=await gateway.fetch(mkRequest('/ready'),{
  ...bindings,ROOMS:{idFromName:name=>name,get:()=>{throw Error('missing Durable Object migration')}}
 });
 assert.equal(missingMigration.status,503,'binding exists but DO cannot be initialized');
 const shortKey=await gateway.fetch(mkRequest('/ready'),{
  ...bindings,SUPABASE_PUBLISHABLE_KEY:'short'
 });
 assert.equal(shortKey.status,503,'an unset/invalid placeholder cannot appear configured');
 const blob=JSON.stringify(await shortKey.json());
 assert.equal(blob.includes('sb_publishable'),false,'no credential material is included in readiness replies');
});

test('staging readiness fails closed if Durable Object fetch or JSON parsing ignores abort',async()=>{
 const originalTimeout=globalThis.setTimeout;
 const base={
  ...env({fetch:async()=>new Response(JSON.stringify({durableObjectReady:true}),{status:200})}),
  SUPABASE_PUBLISHABLE_KEY:'sb_publishable_TEST1234567890'
 };
 // Speed up only the server's exact 3,500ms deadline in this focused Node
 // test; production stays unchanged. A separate real watchdog prevents a
 // hanging probe regression from hanging the entire Gateway suite.
 globalThis.setTimeout=(callback,ms,...args)=>
  originalTimeout(callback,ms===3500?25:ms,...args);
 const bounded=operation=>Promise.race([
  operation,
  new Promise((_,reject)=>originalTimeout(()=>reject(Error('readiness deadline never returned')),500))
 ]);
 try{
  let signal,release;
  const stalled=new Promise(resolve=>{release=resolve});
  const blockedFetch={
   ...base,ROOMS:{idFromName:name=>name,get:()=>({fetch:async request=>{
    signal=request.signal;
    return stalled; // Intentionally ignores AbortSignal.
   }})}
  };
  const res=await bounded(gateway.fetch(mkRequest('/ready'),blockedFetch));
  assert.equal(res.status,503,'hung DO fetch must never leave /ready unresolved');
  assert.deepEqual(await res.json(),{
   service:'climboria-game-room',bindingsConfigured:true,
   durableObjectReady:false,gameplayPvP:false
  });
  assert.equal(signal?.aborted,true,'deadline must cancel the outbound DO request');
  release(new Response(JSON.stringify({durableObjectReady:true}),{status:200}));
  assert.equal(res.status,503,'late DO success must never upgrade a failed readiness reply');

  let parseSignal;
  const stalledJson={
   ...base,ROOMS:{idFromName:name=>name,get:()=>({fetch:async request=>{
    parseSignal=request.signal;
    return {status:200,json:async()=>new Promise(()=>{})};
   }})}
  };
  const parseResult=await bounded(gateway.fetch(mkRequest('/ready'),stalledJson));
  assert.equal(parseResult.status,503,'stalled JSON must obey the same deadline');
  assert.equal((await parseResult.json()).durableObjectReady,false);
  assert.equal(parseSignal?.aborted,true);
 }finally{
  globalThis.setTimeout=originalTimeout;
 }
});

test('Durable Object internal readiness probes its actual storage without issuing tickets',async()=>{
 let reads=0;
 const storage={async get(key){
  assert.equal(key,'climboria-game-room-readiness-probe');
  reads++;return undefined;
 }};
 const room=new JarrellRoom({storage},{});
 const probe=await room.fetch(mkRequest('/_ready'));
 assert.equal(probe.status,200);
 assert.deepEqual(await probe.json(),{durableObjectReady:true});
 assert.equal(reads,1);
 assert.equal(room.room.members.size,0,'storage probe must not spawn fake peers');
 const unavailable=new JarrellRoom({storage:{async get(){throw Error('DO storage unavailable')}}},{});
 const failed=await unavailable.fetch(mkRequest('/_ready'));
 assert.equal(failed.status,503,'a broken storage read must not be hidden as configured');
 assert.deepEqual(await failed.json(),{durableObjectReady:false});
});

test('zero fake live claim: gateway health says damage disabled, bad origin rejected',async()=>{
 const status=await gateway.fetch(mkRequest('/health'),{});
 assert.equal((await status.json()).gameplayPvP,false);
 const rejected=await gateway.fetch(new Request('https://game-room.example/ticket',{method:'POST',headers:{Origin:'https://evil.example'}}),{});
 assert.equal(rejected.status,403);
});
test('ticket issuance needs verified authenticated Supabase user, never trusts client userId',async()=>{
 const oldFetch=globalThis.fetch;let recorded=null;
 globalThis.fetch=async(request,options)=>{
  assert.match(String(request),/unadepiwbovblkfjlksk\.supabase\.co\/auth\/v1\/user/);
  assert.equal(options.headers.Authorization,'Bearer '+token);
  return new Response(JSON.stringify({id:uid,email:'redacted@example.test'}),{status:200});
 };
 try{
  const stub={fetch:async(url,options)=>{
   recorded=JSON.parse(options.body);
   return new Response(JSON.stringify({ok:true,resumePosition:{x:70,y:9.55,z:-30}}),{status:201});
  }};
  const response=await gateway.fetch(mkRequest('/ticket',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
   body:JSON.stringify({name:'Jarrell',model:'Jarrell',userId:'forged-account',damage:999})}),env(stub));
  const data=await response.json();
  assert.equal(response.status,200);assert.equal(data.ticket.length,64);
  assert.equal(recorded.userId,uid);assert.equal(recorded.name,'Jarrell');
  assert.equal(recorded.model,'Jarrell');assert.equal(recorded.ticket,data.ticket);
  assert.deepEqual(data.resumePosition,{x:70,y:9.55,z:-30},
   'server-issued ticket may carry ONLY the trusted room resume coordinate');
  assert.equal(JSON.stringify(data).includes(token),false);
 }finally{globalThis.fetch=oldFetch}
});
test('authenticated room ticket fails closed on stalled Supabase fetch, JSON or DO issuance',async()=>{
 const originalFetch=globalThis.fetch,originalTimeout=globalThis.setTimeout;
 // Accelerate only the exact production auth (6.5s) and ticket (3.5s)
 // deadlines. An independent real watchdog catches regressions where
 // upstream AbortSignal is ignored and a request never resolves.
 globalThis.setTimeout=(fn,ms,...args)=>originalTimeout(fn,
  (ms===6500||ms===3500)?25:ms,...args);
 const bounded=promise=>Promise.race([promise,new Promise((_,reject)=>
  originalTimeout(()=>reject(Error('upstream Gateway request hung')),500))]);
 const request=()=>mkRequest('/ticket',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({name:'Explorer A',model:'Jarrell'})
 });
 const normalUser=()=>new Response(JSON.stringify({id:uid,is_anonymous:false}),{status:200});
 const readyStub={fetch:async()=>new Response('{}',{status:201})};
 try{
  let authSignal;
  globalThis.fetch=async(_endpoint,options)=>{
   authSignal=options.signal;
   return new Promise(()=>{}); // Intentionally ignores abort.
  };
  const authTimeout=await bounded(gateway.fetch(request(),env(readyStub)));
  assert.equal(authTimeout.status,503);
  assert.deepEqual(await authTimeout.json(),{error:'auth-service-unavailable'});
  assert.equal(authSignal?.aborted,true,'timeout should abort the Supabase fetch');

  let parseSignal;
  globalThis.fetch=async(_endpoint,options)=>{
   parseSignal=options.signal;
   return {ok:true,json:async()=>new Promise(()=>{})}; // Stalled body.
  };
  const jsonTimeout=await bounded(gateway.fetch(request(),env(readyStub)));
  assert.equal(jsonTimeout.status,503,'hung auth JSON cannot hold the room login');
  assert.equal(parseSignal?.aborted,true);
  assert.deepEqual(await jsonTimeout.json(),{error:'auth-service-unavailable'});

  globalThis.fetch=async()=>normalUser();
  let ticketSignal,lateResolve;
  const stuckTicket=new Promise(resolve=>{lateResolve=resolve});
  const blockedStub={fetch:async(_url,options)=>{
   ticketSignal=options.signal;
   return stuckTicket; // DO stub deliberately ignores cancellation.
  }};
  const late=await bounded(gateway.fetch(request(),env(blockedStub)));
  assert.equal(late.status,503,'hung Durable Object ticket issuer cannot hold login');
  const lateBody=await late.text();
  assert.deepEqual(JSON.parse(lateBody),{error:'room-unavailable'});
  assert.equal(ticketSignal?.aborted,true);
  assert.equal(lateBody.includes(token),false,'never reveal bearer token');
  lateResolve(new Response('{}',{status:201}));
  assert.equal(late.status,503,'late DO success cannot turn an expired request into a ticket');

  const valid=await bounded(gateway.fetch(request(),env(readyStub)));
  assert.equal(valid.status,200,'healthy authentication and DO still issue tickets');
  const data=await valid.json();
  assert.match(data.ticket,/^[a-f0-9]{64}$/);
  assert.equal(data.ttlSeconds,30);
 }finally{
  globalThis.fetch=originalFetch;
  globalThis.setTimeout=originalTimeout;
 }
});

test('gateway distinguishes bounded ticket capacity from unavailable room without leaking internal errors',async()=>{
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>new Response(JSON.stringify({id:uid,is_anonymous:false}),{status:200});
 const request=()=>mkRequest('/ticket',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({name:'Jarrell',model:'Jarrell'})
 });
 try{
  for(const [internalStatus,publicStatus,publicError] of [
   [429,429,'room-busy'],
   [409,503,'room-unavailable'],
   [503,503,'room-unavailable']
  ]){
   const stub={fetch:async()=>new Response(JSON.stringify({error:'private-room-detail'}),{status:internalStatus})};
   const res=await gateway.fetch(request(),env(stub));
   assert.equal(res.status,publicStatus,'gateway must preserve only expected public capacity status');
   assert.deepEqual(await res.json(),{error:publicError});
   assert.equal(res.headers.get('cache-control'),'no-store');
   assert.equal(res.headers.get('access-control-allow-origin'),ORIGIN);
  }
 }finally{globalThis.fetch=oldFetch}
});

test('verified Supabase anonymous guests cannot obtain multiplayer or World Chat tickets',async()=>{
 const oldFetch=globalThis.fetch,issued=[];
 const stub={fetch:async(_url,request)=>{issued.push(JSON.parse(request.body));return new Response('{}',{status:201})}};
 const request=()=>mkRequest('/ticket',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({name:'Guest Explorer',model:'Jarrell'})
 });
 let identity={id:uid,is_anonymous:true,app_metadata:{provider:'anonymous'}};
 globalThis.fetch=async()=>new Response(JSON.stringify(identity),{status:200});
 try{
  const guest=await gateway.fetch(request(),env(stub));
  assert.equal(guest.status,401);
  assert.deepEqual(await guest.json(),{error:'registered-game-account-required'});
  assert.equal(issued.length,0,'a guest must never reach the Durable Object ticket issuer');
  identity={id:uid,is_anonymous:false,app_metadata:{provider:'anonymous'}};
  const legacy=await gateway.fetch(request(),env(stub));
  assert.equal(legacy.status,401,'anonymous provider is denied even with missing/stale is_anonymous flag');
  assert.equal(issued.length,0,'anonymous provider must not mint a one-use ticket');
  identity={id:uid,is_anonymous:true,app_metadata:{provider:'email'}};
  const inconsistent=await gateway.fetch(request(),env(stub));
  assert.equal(inconsistent.status,401,'true anonymous state cannot be bypassed by forged provider metadata');
  assert.equal(issued.length,0);
  identity={id:uid,is_anonymous:false,app_metadata:{provider:'email'}};
  const signedIn=await gateway.fetch(request(),env(stub));
  assert.equal(signedIn.status,200,'normal registered account still obtains a valid room ticket');
  assert.equal(issued.length,1);
  assert.equal(issued[0].userId,uid,'server-supplied Supabase ID stays authoritative');
  assert.equal(JSON.stringify(await signedIn.json()).includes(token),false);
 }finally{globalThis.fetch=oldFetch}
});

test('invalid bearer and oversized untrusted payload are fail-closed',async()=>{
 const stub={fetch:async()=>{throw Error('must not reach room')}};
 const noToken=await gateway.fetch(mkRequest('/ticket',{method:'POST',body:'{}'}),env(stub));
 assert.equal(noToken.status,401);
 const oversized=await gateway.fetch(mkRequest('/ticket',{method:'POST',headers:{Authorization:'Bearer '+token},body:'x'.repeat(1200)}),env(stub));
 assert.equal(oversized.status,400);
});
test('streaming oversized JSON without Content-Length is cancelled before buffering unbounded bytes',async()=>{
 let cancelled=0;const body=new ReadableStream({
  start(controller){
   controller.enqueue(new TextEncoder().encode('a'.repeat(600)));
   controller.enqueue(new TextEncoder().encode('b'.repeat(600)));
  },
  cancel(){cancelled++}
 });
 const request=new Request('https://game-room.example/ticket',{method:'POST',duplex:'half',
  headers:{Origin:ORIGIN,Authorization:'Bearer '+token,'Content-Type':'application/json'},body});
 assert.equal(request.headers.get('content-length'),null);
 const response=await gateway.fetch(request,env({fetch:async()=>{throw Error('must not issue ticket')}}));
 assert.equal(response.status,400);
 assert.equal(cancelled,1,'oversized request stream must be cancelled early');
});
test('ticket JSON body returns bounded invalid-request when client stalls and abort ignores cancellation',async()=>{
 const originalTimeout=globalThis.setTimeout;
 globalThis.setTimeout=(fn,ms,...args)=>originalTimeout(fn,ms===5000?20:ms,...args);
 const guarded=operation=>Promise.race([
  operation,
  new Promise((_,reject)=>originalTimeout(()=>reject(Error('stalled ticket stream deadline never returned')),500))
 ]);
 const request=body=>new Request('https://game-room.example/ticket',{
  method:'POST',duplex:'half',
  headers:{Origin:ORIGIN,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body
 });
 const noAuthEnv=env({fetch:async()=>{throw Error('bad body must never issue a ticket')}});
 try{
  for(const partial of ['', '{"name":"Jar']){
   let cancelled=0;
   const body=new ReadableStream({
    start(controller){
     if(partial)controller.enqueue(new TextEncoder().encode(partial));
     // Client deliberately never closes, even after the partial JSON chunk.
    },
    cancel(){
     cancelled++;
     return new Promise(()=>{}); // Deliberately ignore stream cancellation.
    }
   });
   const res=await guarded(gateway.fetch(request(body),noAuthEnv));
   assert.equal(res.status,400,'stalled or partial streamed JSON must fail closed');
   assert.deepEqual(await res.json(),{error:'invalid-request'});
   assert.equal(cancelled,1,'deadline must attempt to cancel untrusted request body');
  }
 }finally{globalThis.setTimeout=originalTimeout}
});

test('oversized streamed ticket JSON does not wait for a blocked body cancellation',async()=>{
 let cancelled=0;
 const body=new ReadableStream({
  start(controller){
   controller.enqueue(new Uint8Array(600));
   controller.enqueue(new Uint8Array(600));
  },
  cancel(){
   cancelled++;
   return new Promise(()=>{}); // Slow request stream cancellation cannot block 400.
  }
 });
 const req=new Request('https://game-room.example/ticket',{
  method:'POST',duplex:'half',
  headers:{Origin:ORIGIN,Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body
 });
 const res=await Promise.race([
  gateway.fetch(req,env({fetch:async()=>{throw Error('oversized ticket must be denied')}})),
  new Promise((_,reject)=>setTimeout(()=>reject(Error('oversized body stuck awaiting cancel')),500))
 ]);
 assert.equal(res.status,400);
 assert.deepEqual(await res.json(),{error:'invalid-request'});
 assert.equal(cancelled,1,'oversized body is cancelled promptly despite stalled cancel promise');
});

test('multibyte UTF-8 payload uses wire-byte cap, not JavaScript character count',async()=>{
 const payload=JSON.stringify({name:'€'.repeat(360)});
 assert.ok(payload.length<1024);
 assert.ok(new TextEncoder().encode(payload).length>1024);
 const request=mkRequest('/ticket',{method:'POST',headers:{Authorization:'Bearer '+token},body:payload});
 assert.equal((await gateway.fetch(request,env({fetch:async()=>{throw Error('must not issue ticket')}}))).status,400);
});
test('valid numeric Content-Length permits authenticated JSON ticket requests',async()=>{
 const payload=JSON.stringify({name:'Jarrell',model:'Jarrell'});
 const bytes=new TextEncoder().encode(payload).length;
 const oldFetch=globalThis.fetch;
 let ticketCalls=0;
 globalThis.fetch=async(url,options)=>{
  assert.match(String(url),/\/auth\/v1\/user$/);
  assert.equal(options.headers.Authorization,'Bearer '+token);
  return new Response(JSON.stringify({id:uid}),{status:200});
 };
 try{
  const stub={fetch:async()=>{ticketCalls++;return new Response('{}',{status:201})}};
  const request=mkRequest('/ticket',{method:'POST',headers:{
   Authorization:'Bearer '+token,'Content-Type':'application/json',
   'Content-Length':String(bytes)
  },body:payload});
  assert.equal(request.headers.get('content-length'),String(bytes));
  const reply=await gateway.fetch(request,env(stub));
  assert.equal(reply.status,200,'numeric Content-Length must not be treated as malformed');
  assert.equal(ticketCalls,1,'one verified user may issue one room ticket');
 }finally{globalThis.fetch=oldFetch}
});

test('malformed Content-Length is denied before auth or upstream room access',async()=>{
 const request=mkRequest('/ticket',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Length':'nonsense'},body:'{}'});
 const response=await gateway.fetch(request,env({fetch:async()=>{throw Error('must not issue ticket')}}));
 assert.equal(response.status,400);
});

test('pending room tickets are atomically capped per registered account, not per room',async()=>{
 const memory=new Map();
 let chain=Promise.resolve();
 const txn={
  get:async key=>memory.get(key),
  put:async(key,value)=>{memory.set(key,value)},
  delete:async key=>memory.delete(key),
  list:async({prefix}={})=>new Map([...memory].filter(([key])=>key.startsWith(prefix||'')))
 };
 const storage={...txn,transaction(fn){
  // This models Durable Object storage transactions as serializable, even
  // when several authenticated /ticket requests arrive concurrently.
  const next=chain.then(()=>fn(txn));chain=next.catch(()=>{});
  return next;
 }};
 const room=new JarrellRoom({storage},{});
 const issue=(ticket,userId)=>room.fetch(mkRequest('/_ticket',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({ticket,userId,name:'Valid Explorer',model:'Jarrell'})
 }));
 const [first,second,third]=await Promise.all([
  issue('a'.repeat(64),uid),issue('b'.repeat(64),uid),issue('c'.repeat(64),uid)
 ]);
 assert.deepEqual([first.status,second.status,third.status],[201,201,429],
  'concurrent requests from one user can own at most two pending tickets');
 assert.deepEqual(await third.json(),{error:'account-ticket-limit'});
 assert.equal(memory.size,2,'a rejected third ticket must never be stored');
 const other=await issue('d'.repeat(64),uid2);
 assert.equal(other.status,201,'another registered user can still join the same room');
 assert.equal(memory.size,3);
 const duplicate=await issue('d'.repeat(64),uid2);
 assert.equal(duplicate.status,409,'server must not overwrite an outstanding one-time ticket');
 assert.deepEqual(await duplicate.json(),{error:'duplicate-ticket'});
 const expired=memory.get('ticket:'+'a'.repeat(64));
 expired.expiresAt=Date.now()-1;
 const refreshed=await issue('e'.repeat(64),uid);
 assert.equal(refreshed.status,201,'expired ticket must release this account slot');
 assert.equal(memory.has('ticket:'+'a'.repeat(64)),false);
 assert.equal(memory.size,3);
 const overLimit=await issue('f'.repeat(64),uid);
 assert.equal(overLimit.status,429,'two unexpired slots remain bounded after cleanup');
});

test('global pending Game tickets stay capped at 32 independent registered accounts',async()=>{
 const memory=new Map(),storage={
  async get(key){return memory.get(key)},
  async put(key,val){memory.set(key,val)},
  async delete(key){return memory.delete(key)},
  async list({prefix}={}){return new Map([...memory].filter(([key])=>key.startsWith(prefix||'')))},
  async transaction(fn){return fn(this)}
 };
 const room=new JarrellRoom({storage},{});
 const issues=[];
 for(let n=0;n<33;n++){
  const ticket=n.toString(16).padStart(64,'0');
  const userId='f3ead054-abb4-47ba-b311-'+(n+1).toString(16).padStart(12,'0');
  issues.push(await room.fetch(mkRequest('/_ticket',{
   method:'POST',body:JSON.stringify({ticket,userId,name:'Account '+n,model:'Jarrell'})
  })));
 }
 assert.equal(issues.slice(0,32).every(x=>x.status===201),true);
 assert.equal(issues[32].status,429,'33rd independent user cannot oversubscribe the room');
 assert.deepEqual(await issues[32].json(),{error:'room-full'});
 assert.equal(memory.size,32);
});

test('realtime ticket is one-time; no spoofed attack damage; two actual connections join, punch sync and leave',async()=>{
 const oldPair=globalThis.WebSocketPair,oldResponse=globalThis.Response;
 class FakeSocket {
  constructor(){this.handlers=new Map();this.packets=[];this.other=null;}
  accept(){}
  addEventListener(kind,fn){(this.handlers.get(kind)||this.handlers.set(kind,[]).get(kind)).push(fn);}
  send(data){this.other.packets.push(JSON.parse(data));}
  dispatch(kind,data){const target=kind==='message'?this.other:this;for(const fn of target.handlers.get(kind)||[])fn(kind==='message'?{data}:{})}
  close(){this.dispatch('close');this.other?.dispatch('close');}
 }
 globalThis.WebSocketPair=class {
  constructor(){const a=new FakeSocket(),b=new FakeSocket();a.other=b;b.other=a;return {0:a,1:b}}
 };
 globalThis.Response=class extends oldResponse{
  constructor(body,opts={}){if(opts.status===101){super(null,{status:200});this.webSocket=opts.webSocket;this.upgraded=true;}else super(body,opts)}
 };
 try{
  const memory=new Map();
  const storage={
   async get(k){return memory.get(k)},
   async put(k,v){memory.set(k,v)},
   async delete(k){return memory.delete(k)},
   async list({prefix}={}){return new Map([...memory].filter(([k])=>k.startsWith(prefix||'')))},
   async transaction(fn){return fn(this)}
  };
  const room=new JarrellRoom({storage},{});
  const a='a'.repeat(64),b='b'.repeat(64),c='c'.repeat(64);
  const issue=async(ticket,name,userId=uid)=>room.fetch(mkRequest('/_ticket',{method:'POST',
   body:JSON.stringify({ticket,userId,name,model:'Jarrell'})}));
  assert.equal((await issue(a,'Explorer A')).status,201);
  assert.equal((await issue(b,'Explorer B',uid2)).status,201);
  const connect=async(ticket)=>room.fetch(mkRequest('/ws',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'climboria-v1, t-'+ticket}}));
  const c1=(await connect(a)).webSocket;
  assert.equal(room.room.members.size,1);
  assert.equal(c1.packets[0].type,'welcome');
  assert.deepEqual(room.room.snapshot(),[],'authenticated but unspawned A is not on the public map');
  // A must be accepted before B can discover A in the initial welcome.
  c1.dispatch('message',JSON.stringify({type:'spawn',position:{x:0,y:9.55,z:-30}}));
  assert.equal(c1.packets.at(-1).type,'spawn-accepted','A sees trusted initial spawn confirmation');
  assert.equal(c1.packets.at(-1).nearbyChatEnabled,true,'only updated Worker advertises Nearby Chat after confirmed spawn');
  assert.equal(c1.packets.at(-1).id,c1.packets[0].selfId);
  assert.deepEqual(c1.packets.at(-1).peers,[],'first accepted spawn has no other verified peers');
  assert.equal(room.room.snapshot().length,1);
  const c2=(await connect(b)).webSocket;
  assert.equal(room.room.members.size,2);
  assert.equal(c1.packets.at(-1).type,'spawn-accepted','joining B has no visible ghost until B spawns');
  assert.equal(c2.packets[0].peers.length,1,'only validated spawn A appears to joining B');
  assert.equal(room.room.snapshot().length,1,'B is still pending in the visible roster');
  const reused=await connect(a);assert.equal(reused.status,401);
  const beforeInvalid=c1.packets.length;
  c2.dispatch('message',JSON.stringify({type:'spawn',position:{x:2000,y:9.55,z:2000}}));
  assert.equal(c2.packets.at(-1).reason,'invalid-initial-spawn');
  assert.equal(c1.packets.length,beforeInvalid,'rejected B spawn must not generate map presence');
  assert.equal(room.room.snapshot().length,1,'invalid B spawn stays invisible');
  c2.dispatch('message',JSON.stringify({type:'spawn',position:{x:0,y:9.55,z:-30}}));
  assert.equal(c2.packets.at(-1).type,'spawn-accepted','B sees trusted initial spawn confirmation');
  assert.equal(c2.packets.at(-1).nearbyChatEnabled,true);
  assert.equal(c2.packets.at(-1).id,c2.packets[0].selfId);
  assert.deepEqual(c2.packets.at(-1).peers.map(p=>p.id),[c1.packets[0].selfId],
   'spawn confirmation includes authoritative roster of already-validated peers');
  assert.equal(room.spawned.size,2);
  assert.equal(room.room.snapshot().length,2,'only accepted B spawn makes two visible members');
  assert.equal(c1.packets.some(p=>p.type==='player-joined'&&p.player.id===c2.packets[0].selfId),true);
  // WORLD CHAT is real signed-in room broadcast, not an untrusted client name/ID.
  const authenticatedA=c1.packets[0].selfId;
  const beforeChat=c2.packets.length;
  c1.dispatch('message',JSON.stringify({
   type:'world-chat',text:'Kamusta, world <b>hello</b>!',name:'Impersonator',
   id:c2.packets[0].selfId,at:1,chatSeq:7,damage:999,wallet:'forged'
  }));
  const chat=c2.packets.at(-1);
  assert.equal(c2.packets.length,beforeChat+1);
  assert.deepEqual(chat,{
   type:'world-chat',id:authenticatedA,name:'Explorer A',
   text:'Kamusta, world <b>hello</b>!',at:chat.at,chatSeq:7
  },'server must stamp authenticated player identity, never trust user-supplied name or damage');
  assert.equal(c1.packets.at(-1).type,'world-chat','sender receives confirmed chat echo');
  const chatCount=c2.packets.length;
  c1.dispatch('message',JSON.stringify({type:'world-chat',text:'spam',chatSeq:8}));
  assert.equal(c1.packets.at(-1).reason,'world-chat-rate-limit');
  assert.equal(c1.packets.at(-1).chatSeq,8,'cooldown rejection must identify the exact chat request');
  assert.equal(c2.packets.length,chatCount,'rate-limited content never broadcasts');
  for(const text of ['', 'line\nfeed', 'x'.repeat(161),'€'.repeat(130)]){
   c1.dispatch('message',JSON.stringify({type:'world-chat',text,chatSeq:9}));
   assert.equal(c1.packets.at(-1).reason,'world-chat-invalid-text');
   assert.equal(c1.packets.at(-1).chatSeq,9,
    'server-invalid chat must echo its validated correlation sequence');
   assert.equal(c2.packets.length,chatCount);
  }
  for(const chatSeq of [-1,0,2147483648,1.5,'7',null]){
   const beforeInvalidSeq=c2.packets.length;
   c1.dispatch('message',JSON.stringify({type:'world-chat',text:'Valid chat',chatSeq}));
   assert.equal(c1.packets.at(-1).reason,'world-chat-invalid-text',
    'malformed client-side chat correlation must fail without any broadcast');
   assert.equal(c2.packets.length,beforeInvalidSeq);
  }
  room.lastChat.set(authenticatedA,Date.now()-3000);
  c1.dispatch('message',JSON.stringify({type:'world-chat',text:'  Mabuhay!  '}));
  assert.equal(c2.packets.at(-1).text,'Mabuhay!','trim and broadcast safe Unicode');
  // Nearby chat uses the same authenticated sender and cooldown as World Chat.
  room.lastChat.set(authenticatedA,Date.now()-3000);
  c1.dispatch('message',JSON.stringify({type:'nearby-chat',text:'Nearby hello',
   id:c2.packets[0].selfId,name:'Impersonator',chatSeq:21}));
  assert.deepEqual(c2.packets.at(-1),{
   type:'nearby-chat',id:authenticatedA,name:'Explorer A',
   text:'Nearby hello',at:c2.packets.at(-1).at,chatSeq:21
  },'server must stamp sender; close peer sees nearby chat');
  assert.equal(c1.packets.at(-1).type,'nearby-chat','sender gets real echo');
  // Server state fixture, not a client-authorized teleport/attack position.
  room.room.members.get(c2.packets[0].selfId).position={x:90,y:9.55,z:-30};
  const farCount=c2.packets.length;
  room.lastChat.set(authenticatedA,Date.now()-3000);
  c1.dispatch('message',JSON.stringify({type:'nearby-chat',text:'Close only',chatSeq:22}));
  assert.equal(c1.packets.at(-1).type,'nearby-chat');
  assert.equal(c2.packets.length,farCount,'out-of-range peer cannot receive nearby text');
  room.room.members.get(c2.packets[0].selfId).position={x:0,y:9.55,z:-30};
  c1.dispatch('message',JSON.stringify({type:'punch',damage:999,targetId:'fake'}));
  assert.equal(c2.packets.at(-1).type,'player-punched');
  assert.equal(Object.hasOwn(c2.packets.at(-1),'damage'),false);
  const count=c2.packets.length;c1.dispatch('message',JSON.stringify({type:'punch'}));
  assert.equal(c2.packets.length,count,'cooldown prevents spam');
  c1.dispatch('message',JSON.stringify({type:'attack',damage:999}));
  assert.equal(c1.packets.at(-1).type,'rejected');
  assert.equal(room.room.members.size,2,'client attacks never modify peers');

  // Consent signaling is authenticated/session-bound and has NO player damage.
  const idA=c1.packets[0].selfId,idB=c2.packets[0].selfId;
  c1.dispatch('message',JSON.stringify({type:'duel-request',targetId:idB,actorId:idB}));
  assert.equal(c1.packets.at(-1).reason,'sanctuary-pvp-disabled','protected Sanctuary cannot receive a duel request');
  // Server-owned fixture moves peer positions beyond Sanctuary for protocol QA.
  // The production browser cannot legitimately move 200m in a single packet.
  room.room.members.get(idA).position={x:200,y:10,z:20};
  room.room.members.get(idB).position={x:201,y:10,z:20};
  c2.dispatch('message',JSON.stringify({type:'duel-response',challengerId:idA,accepted:true}));
  assert.equal(c2.packets.at(-1).reason,'no-valid-duel-invitation');
  c1.dispatch('message',JSON.stringify({type:'duel-request',targetId:idB,
   actorId:idB,health:1,damage:999}));
  assert.deepEqual({
   type:c2.packets.at(-1).type,
   fromId:c2.packets.at(-1).fromId,
   combatDamageEnabled:c2.packets.at(-1).combatDamageEnabled
  },{type:'duel-invitation',fromId:idA,combatDamageEnabled:false});
  assert.equal(c1.packets.at(-1).type,'duel-request-sent');
  c2.dispatch('message',JSON.stringify({type:'duel-response',challengerId:idA,
   accepted:true,health:1,damage:999}));
  assert.equal(c1.packets.at(-1).type,'duel-response-received');
  assert.equal(c1.packets.at(-1).accepted,true);
  assert.equal(c1.packets.at(-1).combatDamageEnabled,false);
  assert.equal(room.combat.health.get(idA),500);
  assert.equal(room.combat.health.get(idB),500);
  c1.dispatch('message',JSON.stringify({type:'attack',targetId:idB,damage:999}));
  assert.equal(c1.packets.at(-1).type,'rejected','client ATTACK packet is always denied');
  assert.equal(room.combat.health.get(idB),500,'no browser-requested HP mutation');
  c2.dispatch('message',JSON.stringify({type:'duel-cancel'}));
  assert.equal(c1.packets.at(-1).type,'duel-cancelled');
  assert.equal(c1.packets.at(-1).combatDamageEnabled,false);
  assert.equal(room.combat.health.size,0);
  assert.equal(room.combat.opponents.size,0);
  c1.dispatch('message',JSON.stringify({type:'duel-request',targetId:idB}));
  assert.equal(c1.packets.at(-1).reason,'duel-request-cooldown');

  c2.close();
  assert.equal(room.room.members.size,1);
  assert.equal(c1.packets.at(-1).type,'player-left');
  assert.equal(room.userSockets.size,1);
  const freshTicket=await issue(c,'Explorer A new session',uid);
  assert.equal(freshTicket.status,201);
  assert.deepEqual((await freshTicket.json()).resumePosition,{x:200,y:10,z:20},
   'same-user reconnect must use current server-accepted live location rather than stale snapshot');
  const c3=(await connect(c)).webSocket;
  assert.equal(room.room.members.size,1,'a second login for the same account evicts previous avatar');
  assert.equal(room.userSockets.size,1);
  assert.equal(c3.packets[0].peers.length,0,'no duplicate visible peer from the same account');

  // Existing game client sends ~4 movement messages/second. Normal inputs
  // stay under the 24-message burst budget; a malicious client attempting
  // unbounded WebSocket spam is disconnected before 25th JSON parse/reply.
  const attemptedMove=JSON.stringify({type:'move',position:{x:0,y:9.55,z:-30}});
  for(let i=0;i<24;i++)c3.dispatch('message',attemptedMove);
  assert.equal(room.room.members.size,1,'24 one-second messages remain within the budget');
  assert.equal(c3.packets.at(-1).reason,'spawn-required','normal rejection remains supported');
  c3.dispatch('message',attemptedMove);
  assert.equal(room.room.members.size,0,'25th immediate message closes the abusive session');
  assert.equal(room.userSockets.size,0,'rate-limit cleanup evicts the verified session');
  assert.equal(room.combat.opponents.size,0,'rate-limit cleanup revokes any duel consent');
  // A later verified login can resume the DO-owned last accepted location,
  // never arbitrary off-Sanctuary coordinates from the browser.
  const backTicket='d'.repeat(64),reply=await issue(backTicket,'Explorer A resumed',uid);
  assert.equal(reply.status,201);
  const issued=await reply.json();
  assert.deepEqual(issued.resumePosition,{x:200,y:10,z:20});
  const back=(await connect(backTicket)).webSocket;
  assert.ok(back);
  const before=room.room.snapshot().length;
  back.dispatch('message',JSON.stringify({type:'spawn',position:{x:990,y:10,z:20}}));
  assert.equal(back.packets.at(-1).reason,'invalid-initial-spawn');
  assert.equal(room.room.snapshot().length,before,'forged resume must not become a visible peer');
  back.dispatch('message',JSON.stringify({type:'spawn',position:{x:200,y:10,z:20}}));
  assert.equal(back.packets.at(-1).type,'spawn-accepted');
  assert.deepEqual(back.packets.at(-1).position,{x:200,y:10,z:20});
  back.close();
  assert.ok(memory.get('resume:'+uid)?.position,'logout preserves verified last coordinates');
 }finally{globalThis.Response=oldResponse;globalThis.WebSocketPair=oldPair}
});


test('Game CP profile reads the persistent ledger for the verified account only',async()=>{
 const rows=new Map(),storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,value)})};
 const flags={GAME_CP_PROFILE_ENABLED:'true'};
 const room=new JarrellRoom({storage},flags);
 const bindings={...env(room),...flags,ROOMS:{idFromName:name=>name,get:name=>{
  if(name==='jarrell-peak')return {fetch:()=>assert.fail('public internal route reached a Durable Object')};
  assert.equal(name,'climboria-global-cp-v1');return room;
 }}};
 let authenticated={id:uid,is_anonymous:false};
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json(authenticated);
 const request=(path='/cp/profile')=>mkRequest(path,{headers:{Authorization:'Bearer '+token}});
 try{
  assert.equal((await gateway.fetch(request(),{})).status,404);
  assert.equal((await gateway.fetch(request(),bindings)).status,503,'uninitialized storage must not invent a balance');
  const roomId='preview-cp-economy-fixture',completionId='verified_completion';
  const cp=createPrivateCpEconomy({roomId,storage,
   resolveOwner:sessionId=>({sessionId,accountId:uid,roomId,registered:true,actorType:'player'}),
   resolveInitialization:()=>true,resolveSpend:()=>null,
   resolveEarn:sessionId=>({sessionId,roomId,accountId:uid,completionId,verified:true,actorType:'player',
    activity:'worldBoss',chanceRoll:0,amountRoll:0})
  });
  assert.equal((await cp.initialize('approved_seed_intent')).ok,true);
  assert.equal((await cp.earn(uid,completionId)).balance,10);
  const result=await gateway.fetch(request(),bindings);
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.deepEqual(await result.json(),{ok:true,currency:'CP',max:1_000_000_000,balance:10,unmined:999_999_990,circulating:10});
  authenticated={id:uid2,is_anonymous:false};
  const second=await (await gateway.fetch(request(),bindings)).json();
  assert.equal(second.balance,0);
  assert.equal(second.circulating,10);
  assert.equal((await gateway.fetch(request('/cp/profile?accountId='+uid),bindings)).status,400);
  assert.equal((await gateway.fetch(request('/_cp-profile'),bindings)).status,404);
  authenticated.is_anonymous=true;
  assert.equal((await gateway.fetch(request(),bindings)).status,401);
 }finally{globalThis.fetch=oldFetch}
});


test('authenticated profile reads registered backpack and vault totals independently of CP',async()=>{
 const rows=new Map(),storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,value)})};
 const roomId='preview-personal-storage-fixture',intent='approved_storage_seed';
 const shield={id:'approved_shield_stack',item:'riot-shield',quantity:1};
 const vault=createPrivatePersonalStorage({roomId,storage,
  resolveOwner:()=>null,resolveTransfer:()=>null,
  resolveSeed:()=>({roomId,intent,verified:true,accountId:uid,backpack:[shield]}),
  resolveItem:id=>({id,weightGrams:3000,stackLimit:1})
 });
 assert.equal((await vault.initialize(intent)).ok,true);
 const flags={GAME_STORAGE_PROFILE_ENABLED:'true'};
 const room=new JarrellRoom({storage},flags),bindings={...env(room),...flags};
 let account=uid;
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({id:account,is_anonymous:false});
 const route=()=>gateway.fetch(mkRequest('/cp/profile',{headers:{Authorization:'Bearer '+token}}),bindings);
 try{
  assert.deepEqual(await (await route()).json(),{ok:true,storage:{
   occupied:1,slots:20,grams:3000,capacityGrams:30000,movementPenalty:0,attackSpeedPenalty:0,
   staminaCostIncrease:0,vaultOccupied:0,vaultSlots:30,vaultItems:[],
   backpackItems:[{name:'Riot Shield',kind:'shield',quantity:1,weightGrams:3000,blockPercent:35}]
  }});
  flags.GAME_STORAGE_MOVEMENT_ENABLED='true';
  bindings.GAME_STORAGE_MOVEMENT_ENABLED='true';
  assert.equal((await (await route()).json()).storage.affectsGameplay,true);
  const write=(slot,index,revision,path='/storage/equipment')=>gateway.fetch(mkRequest(path,{
   method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({slot,index,revision,accountId:uid})
  }),bindings);
  assert.equal((await write('off-hand',0,0)).status,404);
  flags.GAME_STORAGE_EQUIPMENT_ENABLED=bindings.GAME_STORAGE_EQUIPMENT_ENABLED='true';
  assert.equal((await write('main-hand',0,0)).status,409);
  assert.equal((await write('off-hand',0,0)).status,200);
  assert.deepEqual((await (await route()).json()).storage.equipment,{revision:1,mainHand:-1,offHand:0});
  assert.equal((await write('off-hand',null,0)).status,409);
  account=uid2;
  assert.equal((await write('off-hand',null,1)).status,409);
  assert.equal((await route()).status,503,'an account without a storage record cannot see another owner’s counts');
  account=uid;
  assert.equal((await write('off-hand',null,1,'/_storage-equipment')).status,404);
  assert.equal((await write('off-hand',null,1)).status,200);
  assert.deepEqual((await (await route()).json()).storage.equipment,{revision:2,mainHand:-1,offHand:-1});
 }finally{globalThis.fetch=oldFetch}

});

test('only the approved operator queue can initialize the CP ledger and replay preserves it',async()=>{
 const rows=new Map(),storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,value)})};
 const approvalId='approved_ledger_installation_000001';
 const flags={GAME_CP_PROVISIONING_QUEUE:'climboria-cp-operator',GAME_CP_PROVISIONING_ID:approvalId};
 const room=new JarrellRoom({storage},flags);
 const bindings={...env(room),...flags};
 const shape={type:'initialize-cp-ledger',approvalId};
 let acks=0,retries=0;
 const message=body=>({body,ack:()=>acks++,retry:()=>retries++});
 const deliver=(queue,body)=>gateway.queue({queue,messages:[message(body)]},bindings);
 const outsider=mkRequest('/_cp-provision',{method:'POST',body:JSON.stringify(shape)});
 assert.equal((await gateway.fetch(outsider,bindings)).status,404);
 await deliver('wrong-queue',shape);
 assert.equal(rows.size,0);
 await deliver(flags.GAME_CP_PROVISIONING_QUEUE,{...shape,approvalId:'not-the-approved-id'});
 assert.equal(rows.size,0);
 await deliver(flags.GAME_CP_PROVISIONING_QUEUE,shape);
 assert.equal(acks,2);
 assert.equal(retries,0);
 const roomId='preview-cp-economy-fixture',completionId='verified_provision_boss';
 const cp=createPrivateCpEconomy({roomId,storage,
  resolveOwner:sessionId=>({sessionId,accountId:uid,roomId,registered:true,actorType:'player'}),
  resolveInitialization:()=>true,resolveSpend:()=>null,
  resolveEarn:sessionId=>({sessionId,roomId,accountId:uid,completionId,verified:true,actorType:'player',
   activity:'worldBoss',chanceRoll:0,amountRoll:0})});
 assert.equal((await cp.earn(uid,completionId)).balance,10);
 await deliver(flags.GAME_CP_PROVISIONING_QUEUE,shape);
 assert.equal(acks,3);
 assert.equal((await cp.inspect(uid)).balance,10);
});

test('the operator queue retries a temporary storage failure without acknowledging the message',async()=>{
 const flags={GAME_CP_PROVISIONING_QUEUE:'climboria-cp-operator',GAME_CP_PROVISIONING_ID:'approved_ledger_installation_000001'};
 const failing={...env(new JarrellRoom({storage:{transaction(){throw Error('storage unavailable')}}},flags)),...flags};
 let retried=false;
 await gateway.queue({queue:flags.GAME_CP_PROVISIONING_QUEUE,messages:[{
  body:{type:'initialize-cp-ledger',approvalId:flags.GAME_CP_PROVISIONING_ID},
  ack:()=>assert.fail('a temporary storage error must be retried'),retry:()=>{retried=true}
 }]},failing);
 assert.equal(retried,true);
});

test('verified registered admission enrolls empty storage and never replaces existing records',async()=>{
 const rows=new Map();
 const storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,value)})};
 const roomId='preview-personal-storage-fixture',intent='approved_storage_seed';
 const legacy=createPrivatePersonalStorage({roomId,storage,resolveOwner:()=>null,resolveTransfer:()=>null,
  resolveItem:id=>({id,weightGrams:3000,stackLimit:1}),
  resolveSeed:()=>({roomId,intent,verified:true,accountId:uid2,
   backpack:[{id:'existing_shield_stack',item:'riot-shield',quantity:1}]})
 });
 assert.equal((await legacy.initialize(intent)).ok,true);
 const flags={GAME_STORAGE_PROFILE_ENABLED:'true',GAME_STORAGE_ENROLLMENT_ENABLED:'true'};
 const room=new JarrellRoom({storage},flags);
 let account=uid,anonymous=false,admission=201,enrollmentCalls=0;
 const visits=[];
 const bindings={...env(room),...flags,ROOMS:{idFromName:name=>name,get:name=>name==='jarrell-peak'
  ?{fetch:async()=>new Response(admission===201?'{}':null,{status:admission})}
  :{fetch:async request=>{
   if(new URL(request.url).pathname==='/_storage-enroll'){
    enrollmentCalls++;
    assert.deepEqual(await request.clone().json(),{accountId:account});
   }
   return room.fetch(request);
  }}
 }};
 const context={waitUntil:work=>visits.push(work)};
 const headers={Authorization:'Bearer '+token};
 const ticket=(options=bindings)=>gateway.fetch(mkRequest('/ticket',{method:'POST',headers,
  body:JSON.stringify({name:'Registered Hiker',model:'Jarrell',accountId:uid2,backpack:[{item:'riot-shield'}]})}),options,context);
 const profile=()=>gateway.fetch(mkRequest('/cp/profile',{headers}),bindings);
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({id:account,is_anonymous:anonymous});
 try{
  assert.equal((await profile()).status,503);
  anonymous=true;
  assert.equal((await ticket()).status,401);
  anonymous=false;
  admission=429;
  assert.equal((await ticket()).status,429);
  admission=201;
  assert.equal((await ticket({...bindings,GAME_STORAGE_ENROLLMENT_ENABLED:'false'})).status,200);
  assert.equal(enrollmentCalls,0);
  assert.equal((await ticket()).status,200);
  await Promise.all(visits.splice(0));
  const registered=(await (await profile()).json()).storage;
  assert.equal(registered.occupied,0);
  assert.equal(registered.slots,20);
  assert.equal(registered.vaultSlots,30);
  assert.deepEqual(registered.backpackItems,[]);
  account=uid2;
  const response=await ticket({...bindings,GAME_STORAGE_MOVEMENT_ENABLED:'true'});
  assert.equal(response.status,200);
  assert.equal((await response.json()).encumbranceEnabled,true);
  await Promise.all(visits.splice(0));
  assert.equal(enrollmentCalls,2);
  const existing=(await (await profile()).json()).storage;
  assert.equal(existing.occupied,1);
  assert.equal(existing.grams,3000);
  assert.equal((await gateway.fetch(mkRequest('/_storage-enroll',{method:'POST',headers,body:'{}'}),bindings)).status,404);
 }finally{globalThis.fetch=oldFetch}
});

test('registered capacity upgrade charges canonical CP once and atomically expands ownership',async()=>{
 const rows=new Map();
 const storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,value)})};
 const storageRoom='preview-personal-storage-fixture',seed='approved_storage_seed';
 const vault=createPrivatePersonalStorage({roomId:storageRoom,storage,
  resolveOwner:()=>null,resolveTransfer:()=>null,resolveItem:()=>null,
  resolveSeed:()=>({roomId:storageRoom,intent:seed,verified:true,accountId:uid,backpack:[]})
 });
 const cpRoom='preview-cp-economy-fixture';
 const cp=createPrivateCpEconomy({roomId:cpRoom,storage,resolveInitialization:()=>true,resolveSpend:()=>null,
  resolveOwner:sessionId=>({roomId:cpRoom,sessionId,accountId:uid,registered:true,actorType:'player'}),
  resolveEarn:(sessionId,completionId)=>({roomId:cpRoom,sessionId,completionId,accountId:uid,
   verified:true,actorType:'player',activity:'legendaryEvent',chanceRoll:0,amountRoll:9999})
 });
 assert.equal((await vault.initialize(seed)).ok,true);
 assert.equal((await cp.initialize('approved_cp_initialize')).ok,true);
 for(let i=0;i<15;i++)assert.equal((await cp.earn(uid,'test_completion_'+i)).ok,true);
 const flags={GAME_STORAGE_PROFILE_ENABLED:'true',GAME_CP_PROFILE_ENABLED:'true'};
 const room=new JarrellRoom({storage},flags),bindings={...env(room),...flags};
 let account=uid;
 const previousFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({id:account,is_anonymous:false});
 const headers={Authorization:'Bearer '+token};
 const read=async()=>(await gateway.fetch(mkRequest('/cp/profile',{headers}),bindings)).json();
 const post=(purpose,revision,id,path='/storage/upgrade')=>gateway.fetch(mkRequest(path,{method:'POST',headers,
  body:JSON.stringify({purpose,revision,id,cost:1,accountId:uid})}),bindings);
 const bagId='26adbdf9-5224-4865-a801-e9e63e7f6160',vaultId='7d3f87ae-5587-4139-a676-51671b4d89fd';
 try{
  assert.equal((await post('bag-expansion',0,bagId)).status,404);
  flags.GAME_STORAGE_UPGRADES_ENABLED=bindings.GAME_STORAGE_UPGRADES_ENABLED='true';
  assert.deepEqual((await read()).storage.upgrades,{revision:0,bag:{cost:500,slots:30,capacityGrams:45000},vault:{cost:1000,slots:50}});
  account=uid2;
  assert.equal((await post('bag-expansion',0,bagId)).status,409);
  account=uid;
  assert.equal((await post('bag-expansion',0,bagId,'/_storage-upgrade')).status,404);
  assert.equal((await post('bag-expansion',0,bagId)).status,200);
  assert.equal((await post('bag-expansion',1,bagId)).status,409);
  const bag=await read();
  assert.equal(bag.balance,1000);
  assert.equal(bag.storage.slots,30);
  assert.equal(bag.storage.capacityGrams,45000);
  assert.equal((await post('vault-expansion',0,vaultId)).status,409);
  assert.equal((await post('vault-expansion',1,vaultId)).status,200);
  const expanded=await read();
  assert.equal(expanded.balance,0);
  assert.equal(expanded.unmined,1_000_000_000);
  assert.equal(expanded.circulating,0);
  assert.equal(expanded.storage.vaultSlots,50);
  assert.equal((await post('bag-expansion',2,'40073d8e-691a-4636-918d-22af6dc65bb0')).status,409);
  assert.equal((await read()).storage.slots,30);
 }finally{globalThis.fetch=previousFetch}
});

test('authenticated registered Profile returns persisted weapon enhancement and effective damage',async()=>{
 const rows=new Map(),storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,value)})};
 const roomId='preview-personal-storage-fixture',intent='approved_weapon_seed';
 const storageActor='authenticated_storage_fixture';
 const transfer={id:'move_enhanced_weapon',entry:'sanctuary',stackId:'enhanced_profile_stack',from:'backpack',revision:0};
 const vault=createPrivatePersonalStorage({roomId,storage,
  resolveOwner:sessionId=>({roomId,sessionId,accountId:uid,registered:true,actorType:'player'}),
  resolveTransfer:(sessionId,transferId)=>({roomId,sessionId,transferId,accountId:uid,
   entry:transfer.entry,stackId:transfer.stackId,from:transfer.from,revision:transfer.revision,
   alive:true,outOfCombat:true,safeMovement:true,insideSanctuary:true}),
  resolveSeed:()=>({roomId,intent,verified:true,accountId:uid,backpack:[
   {id:'enhanced_profile_stack',item:'baseball-bat',quantity:1,enhancementLevel:15},
   {id:'quoted_profile_stack_1',item:'baseball-bat',quantity:1,enhancementLevel:14,durability:70}
  ]}),resolveItem:id=>({id,weightGrams:1100,stackLimit:1})});
 assert.equal((await vault.initialize(intent)).ok,true);
 const flags={GAME_STORAGE_PROFILE_ENABLED:'true'};
 const bindings={...env(new JarrellRoom({storage},flags)),...flags};
 const oldFetch=globalThis.fetch;
 let identity=uid;
 globalThis.fetch=async()=>Response.json({id:identity,is_anonymous:false});
 const read=()=>gateway.fetch(mkRequest('/cp/profile',{headers:{Authorization:'Bearer '+token}}),bindings);
 try{
  assert.deepEqual((await (await read()).json()).storage.backpackItems,[{
   name:'Baseball Bat',kind:'weapon',quantity:1,weightGrams:1100,damage:45,speed:'medium',enhancementLevel:15,damageHundredths:8325
  },{name:'Baseball Bat',kind:'weapon',quantity:1,weightGrams:1100,damage:45,speed:'medium',enhancementLevel:14,damageHundredths:7650,
   durability:70,nextEnhancement:{level:15,costCp:10000,chanceBasisPoints:100}}]);
  assert.equal((await vault.transfer(storageActor,transfer)).ok,true);
  const afterTransfer=(await (await read()).json()).storage;
  assert.equal(afterTransfer.backpackItems.length,1);
  assert.deepEqual(afterTransfer.vaultItems,[{
   name:'Baseball Bat',kind:'weapon',quantity:1,weightGrams:1100,damage:45,speed:'medium',enhancementLevel:15,damageHundredths:8325
  }]);
  identity=uid2;
  assert.equal((await read()).status,503);
 }finally{globalThis.fetch=oldFetch}
});

test('registered profession preferences survive room restart and stay scoped to the verified bearer',async()=>{
 const rows=new Map();
 const storage={transaction:fn=>fn({get:key=>rows.get(key),put:(key,value)=>rows.set(key,structuredClone(value))})};
 const flags={GAME_MASTERY_PROFILE_ENABLED:'true',GAME_MASTERY_RANK_THRESHOLDS:'2,3,4,5'};
 let bindings={...env(new JarrellRoom({storage},flags)),...flags};
 const auth={id:uid,is_anonymous:false};
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>Response.json(auth);
 const headers={Authorization:'Bearer '+token};
 const profile=()=>gateway.fetch(mkRequest('/cp/profile',{headers}),bindings);
 const select=revision=>gateway.fetch(mkRequest('/mastery/profession',{
  method:'POST',headers:{...headers,'Content-Type':'application/json'},
  body:JSON.stringify({id:'angler',selected:true,revision,accountId:uid2,validatedActivities:99})
 }),bindings);
 try{
  assert.equal((await gateway.fetch(mkRequest('/cp/profile',{headers}),{...bindings,GAME_MASTERY_RANK_THRESHOLDS:'2,2,4,5'})).status,404);
  assert.equal((await select(0)).status,200);
  assert.equal((await select(0)).status,409);
  bindings={...env(new JarrellRoom({storage},flags)),...flags};
  const {mastery}=await (await profile()).json();
  assert.equal(mastery.revision,1);
  assert.equal(mastery.professions.find(entry=>entry.id==='angler').selected,true);
  assert.ok(mastery.skills.every(skill=>skill.validatedActivities===0));
  auth.id=uid2;
  const second=await (await profile()).json();
  assert.equal(second.mastery.revision,0);
  assert.ok(second.mastery.professions.every(entry=>!entry.selected));
  auth.is_anonymous=true;
  assert.equal((await select(0)).status,401);
 }finally{globalThis.fetch=originalFetch}
});
