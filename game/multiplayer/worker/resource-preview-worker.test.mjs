import test from 'node:test';
import assert from 'node:assert/strict';
import {createResourcePreviewBudget,createResourcePreviewRoom,createResourcePreviewWorker,ResourcePreviewRoom} from './resource-preview-worker.mjs';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const HOST='https://game-resource-preview.climboria.fun',INTERNAL='https://resource-preview.internal';
const config={site:'forest-log',spawn:{x:2,z:697},terraceSpawn:{x:552,z:322},gatherMs:200,regrowthTickMs:500,
 items:{wood:{weightGrams:500,stackLimit:3},fiber:{weightGrams:500,stackLimit:3}}};
function fixture(){
 let now=0,serial=0,rows=new Map(),tail=Promise.resolve();
 const timers=new Map();
 const storage={transaction(fn){
  const task=tail.then(async()=>{
   const draft=structuredClone(rows);
   const result=await fn({get:async k=>draft.get(k),put:async(k,v)=>draft.set(k,structuredClone(v)),
    delete:async k=>draft.delete(k),list:async({prefix,limit})=>new Map([...draft].filter(([k])=>k.startsWith(prefix)).slice(0,limit))});
   rows=draft;return result;
  });tail=task.catch(()=>{});return task;
 }};
 return {storage,clock:()=>now,at:n=>{now=n},timers,
  setTimer(fn,delay){assert.equal(delay,50);const id=++serial;timers.set(id,fn);return id},
  clearTimer:id=>timers.delete(id)};
}
function env(stub){
 return {RESOURCE_PREVIEW_ENABLED:'true',RESOURCE_PREVIEW_ACCOUNT_ALLOWLIST:A+','+B,
  RESOURCE_PREVIEW_CONFIGURATION:JSON.stringify(config),SUPABASE_PUBLISHABLE_KEY:'fixture-key-1234567890',
  RESOURCE_PREVIEW_ROOMS:{idFromName:n=>{assert.equal(n,'resource-preview-v1');return n},get:()=>stub}};
}
const req=(path='/ticket',options={})=>new Request(HOST+path,{method:'POST',...options,
 headers:{Origin:HOST,Authorization:'Bearer fixture-token',...options.headers}});
test('budget persists counts and expiry, including concurrency and restart',async()=>{
 const f=fixture(),b=createResourcePreviewBudget(f);
 assert.equal((await b.reserve('ticket')).ok,false);
 const results=await Promise.all(Array.from({length:25},()=>b.reserve('auth')));
 assert.equal(results.filter(r=>r.ok).length,24);
 assert.equal((await createResourcePreviewBudget(f).reserve('auth')).ok,false);
 assert.equal((await b.reserve('ticket')).ok,true);
 f.at(235001);
 assert.equal((await b.reserve('admission')).reason,'resource-budget-expired');
 f.at(300000);
 assert.equal((await b.reserve('ticket')).reason,'resource-budget-expired');
 f.at(299999);
 assert.equal((await createResourcePreviewBudget(f).reserve('ticket')).ok,false);
});
test('outer Worker is disabled by default, requires exact origin and verified nonanonymous identity',async()=>{
 const calls=[],stub={fetch:async r=>{
  calls.push(new URL(r.url).pathname);
  if(r.url.endsWith('/_auth'))return new Response(null,{status:204});
  assert.deepEqual(await r.json(),{userId:A});
  return new Response(JSON.stringify({ticket:'fixture'}),{status:200});
 }};
 let identity={id:A,is_anonymous:false,app_metadata:{provider:'email'}};
 const worker=createResourcePreviewWorker({fetchUser:async(url,o)=>{
  assert.equal(new URL(url).pathname,'/auth/v1/user');
  assert.equal(o.headers.Authorization,'Bearer fixture-token');
  return Response.json(identity);
 }});
 const e=env(stub);
 assert.equal((await worker.fetch(req(),{})).status,503);
 assert.equal((await worker.fetch(req(),{...e,RESOURCE_PREVIEW_ENABLED:'false'})).status,503);
 assert.equal((await worker.fetch(req('/ticket',{headers:{Origin:'https://elsewhere.invalid'}}),e)).status,403);
 assert.equal(calls.length,0);
 identity={id:A,is_anonymous:true};
 assert.equal((await worker.fetch(req(),e)).status,403);
 identity={id:'00000000-0000-4000-8000-000000000000',is_anonymous:false};
 assert.equal((await worker.fetch(req(),e)).status,403);
 identity={id:A,is_anonymous:false,app_metadata:{provider:'email'}};
 assert.equal((await worker.fetch(req(),e)).status,200);
 assert.deepEqual(calls, ['/_auth','/_auth','/_auth','/_ticket']);
});
test('ticket protocol and internal-only paths cannot be bypassed',async()=>{
 const calls=[],e=env({fetch:async r=>{calls.push(r.url);return new Response(null,{status:200})}});
 const worker=createResourcePreviewWorker();
 const ws=(protocol)=>req('/ws',{method:'GET',headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':protocol}});
 assert.equal((await worker.fetch(ws('climboria-resource-preview-v1'),e)).status,401);
 assert.equal((await worker.fetch(ws('climboria-resource-preview-v1,t-'+'a'.repeat(64)),e)).status,200);
 assert.deepEqual(calls,[INTERNAL+'/ws']);
 const f=fixture();let room=new ResourcePreviewRoom({storage:f.storage},e);
 assert.equal((await room.fetch(req('/_auth'))).status,403);
 const internal=(path,body)=>new Request(INTERNAL+path,{method:'POST',body});
 assert.equal((await room.fetch(internal('/_ticket',JSON.stringify({userId:A})))).status,429);
 // A denied budget quarantines the room instance. Reconstruct with the
 // same isolated store; no ticket or budget was initialized by the denial.
 room=new ResourcePreviewRoom({storage:f.storage},e);
 assert.equal((await room.fetch(internal('/_auth'))).status,204);
 assert.equal((await room.fetch(internal('/_ticket',JSON.stringify({userId:A,site:'farm-plot'})))).status,403);
 assert.equal((await room.fetch(internal('/_ticket',JSON.stringify({userId:A})))).status,200);
 e.RESOURCE_PREVIEW_ENABLED='false';
 assert.equal((await room.fetch(internal('/_auth'))).status,503);
});
test('private room composes resource gateway and denies admissions beyond pilot lease',async()=>{
 const f=fixture(),allowed=new Set([A,B]),r=createResourcePreviewRoom({...f,config,allowAccount:id=>allowed.has(id)});
 const listeners=new Map(),sent=[],closed=[];
 const socket={addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k),
  send:v=>sent.push(JSON.parse(v)),close:(...a)=>closed.push(a)};
 assert.equal((await r.reserveAuth()).ok,true);
 const ticket=await r.issueVerifiedAccount(A);
 assert.equal(ticket.ok,true);
 assert.equal((await r.connect(ticket.ticket,socket)).ok,true);
 assert.equal(sent[0].type,'resource-joined');
 assert.equal(f.timers.size,1);
 f.at(300000);
 const scheduled=[...f.timers];f.timers.clear();
 for(const [,fn] of scheduled)await fn();
 assert.equal(f.timers.size,0);
 assert.ok(closed.length);
 assert.equal((await r.issueVerifiedAccount(B)).ok,false);
});
