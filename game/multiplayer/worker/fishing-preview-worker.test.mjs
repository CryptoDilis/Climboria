import test from 'node:test';
import assert from 'node:assert/strict';
import {createFishingPreviewBudget,createFishingPreviewWorker,createFishingPreviewRoom,FishingPreviewRoom} from './fishing-preview-worker.mjs';
import {authoredJarrellFreshwaterFishingSites} from '../jarrell-terrain-reference.mjs';
import {createJarrellFreshwaterFishingContact} from '../jarrell-freshwater-fishing-contact.mjs';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const HOST='https://game-fishing-preview.climboria.fun';
const limits=Object.fromEntries(['reed-carp','golden-trout','moonpool-koi','woodland-perch','silverfin','bluefin-tuna','mahi-mahi'].map(id=>[id,{weightGrams:500,stackLimit:3}]));
let config;
for(const {id} of authoredJarrellFreshwaterFishingSites()){
 const p=createJarrellFreshwaterFishingContact({siteId:id}),[site]=p.sites;
 for(let dx=-4;dx<=4&&!config;dx++)for(let dz=-4;dz<=4&&!config;dz++){
  const x=site.x+dx,z=site.z+dz,y=p.sampleWalkableGround(x,z,'jarrell-peak');
  if(Number.isFinite(y)&&p.verifyContact({x,y,z},site,'jarrell-peak'))config={siteId:id,spawn:{x,z},limits};
 }
 if(config)break;
}
assert.ok(config);
function store(){
 let rows=new Map(),queue=Promise.resolve();
 return {transaction(fn){
  const r=queue.then(async()=>{
   const staged=structuredClone(rows);
   const result=await fn({get:k=>structuredClone(staged.get(k)),put:(k,v)=>staged.set(k,structuredClone(v)),
    delete:k=>staged.delete(k),list:({prefix,limit})=>new Map([...staged].filter(([k])=>k.startsWith(prefix)).slice(0,limit))});
   rows=staged;return result;
  });queue=r.catch(()=>{});return r;
 }};
}
test('durable budget cannot reset across reconstruction or clock rollback',async()=>{
 let now=1000;const storage=store(),clock=()=>now,make=()=>createFishingPreviewBudget({storage,clock});
 let b=make();assert.equal((await b.reserve('ticket')).ok,false);
 for(let i=0;i<24;i++)assert.equal((await b.reserve('auth')).ok,true);
 b=make();assert.equal((await b.reserve('auth')).ok,false);
 assert.equal((await b.reserve('ticket')).ok,true);
 now=301000;assert.equal((await b.reserve('admission')).reason,'fishing-budget-expired');
 now=2000;assert.equal((await make().reserve('ticket')).ok,false);
});
test('outer Worker defaults disabled and denies wrong host, origin and anonymous users',async()=>{
 let authCalls=0,paths=[];
 const stub={fetch:async req=>{paths.push(new URL(req.url).pathname);return new Response(null,{status:204})}};
 const env={FISHING_PREVIEW_ENABLED:'true',FISHING_PREVIEW_ACCOUNT_ALLOWLIST:A+','+B,FISHING_PREVIEW_CONFIGURATION:JSON.stringify(config),
  SUPABASE_PUBLISHABLE_KEY:'test-publishable-key',FISHING_PREVIEW_ROOMS:{idFromName:x=>x,get:()=>stub}};
 const req=(host=HOST,origin=HOST,auth='Bearer test')=>new Request(host+'/ticket',{method:'POST',headers:{Origin:origin,Authorization:auth}});
 const worker=createFishingPreviewWorker({fetchUser:async()=>{authCalls++;return Response.json({id:A,is_anonymous:true})}});
 assert.equal((await worker.fetch(req(),{})).status,503);
 assert.equal((await worker.fetch(req('https://climboria.fun'),env)).status,403);
 assert.equal((await worker.fetch(req(HOST,'https://climboria.fun'),env)).status,403);
 assert.equal((await worker.fetch(req(HOST,HOST,''),env)).status,401);
 assert.equal(authCalls,0);
 assert.equal((await worker.fetch(req(),env)).status,403);assert.deepEqual(paths,['/_auth']);
 const good=createFishingPreviewWorker({fetchUser:async()=>Response.json({id:A,is_anonymous:false,app_metadata:{provider:'google'}})});
 assert.equal((await good.fetch(req(),env)).status,204);assert.deepEqual(paths,['/_auth','/_auth','/_ticket']);
});
test('private room provisions isolated inventory and settles ticket-bound fish via socket',async()=>{
 const storage=store();let now=1000,serial=0;const timers=new Map(),allowed=new Set([A,B]);
 const room=createFishingPreviewRoom({storage,config,allowAccount:a=>allowed.has(a),clock:()=>now,
  setTimer:fn=>{const id=++serial;timers.set(id,fn);return id},clearTimer:id=>timers.delete(id)});
 assert.equal((await room.issueVerifiedAccount(A)).ok,false); // starts only through auth
 // Denied budget latches room; reconstruct before authorized first request.
 const active=createFishingPreviewRoom({storage,config,allowAccount:a=>allowed.has(a),clock:()=>now,
  setTimer:fn=>{const id=++serial;timers.set(id,fn);return id},clearTimer:id=>timers.delete(id)});
 assert.equal((await active.reserveAuth()).ok,true);
 const t=await active.issueVerifiedAccount(A);assert.equal(t.ok,true);
 const sent=[],listeners=new Map(),socket={send:r=>sent.push(JSON.parse(r)),close(){},
  addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:(k,v)=>{if(listeners.get(k)===v)listeners.delete(k)}};
 assert.equal((await active.connect(t.ticket,socket)).ok,true);
 const send=type=>listeners.get('message')({data:JSON.stringify({type})});
 await send('begin');assert.equal(sent.at(-1).ok,true);
 for(let i=0;i<30;i++){now+=100;const work=[...timers.values()];timers.clear();for(const fn of work)fn()}
 await send('status');assert.equal(sent.at(-1).phase,'bite');
 await send('reel');assert.equal(sent.at(-1).ok,true);assert.equal(sent.at(-1).quantity,1);
 await send('inspect');assert.equal(sent.at(-1).backpack.stacks[0].quantity,1);
 allowed.delete(A);await send('status');assert.equal(sent.at(-1).reason,'fishing-session-closed');
});
test('disabled DO cannot accept internal requests and private route rejects wrong origin',async()=>{
 const storage=store(),r=new FishingPreviewRoom({storage},{});
 assert.equal((await r.fetch(new Request('https://fishing-preview.internal/_auth',{method:'POST'}))).status,503);
 const env={FISHING_PREVIEW_ENABLED:'true',FISHING_PREVIEW_ACCOUNT_ALLOWLIST:A+','+B,FISHING_PREVIEW_CONFIGURATION:JSON.stringify(config)};
 const active=new FishingPreviewRoom({storage},env);
 assert.equal((await active.fetch(new Request(HOST+'/_auth',{method:'POST'}))).status,403);
});
