import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateFishingSessionRuntime} from './private-fishing-session-runtime.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createPrivateFishingCatalog} from './private-fishing-catalog.mjs';
import {createJarrellFreshwaterFishingContact} from './jarrell-freshwater-fishing-contact.mjs';
import {authoredJarrellFreshwaterFishingSites} from './jarrell-terrain-reference.mjs';
const ROOM='jarrell-peak',STORAGE='preview-personal-storage-fixture',A='fixture_session_0001',B='fixture_session_0002',C='fixture_session_0003',X='fixture_account_0001',Y='fixture_account_0002';
const limits=Object.fromEntries(['reed-carp','golden-trout','moonpool-koi','woodland-perch','silverfin','bluefin-tuna','mahi-mahi'].map(id=>[id,{weightGrams:500,stackLimit:3}]));
let bank;
for(const {id} of authoredJarrellFreshwaterFishingSites()){
 const p=createJarrellFreshwaterFishingContact({siteId:id}),[site]=p.sites;
 for(let dx=-4;dx<=4&&!bank;dx++)for(let dz=-4;dz<=4&&!bank;dz++){
  const x=site.x+dx,z=site.z+dz,y=p.sampleWalkableGround(x,z,ROOM);
  if(Number.isFinite(y)&&p.verifyContact({x,y,z},site,ROOM))bank={siteId:id,spawn:{x,z}};
 }
 if(bank)break;
}
assert.ok(bank,'at least one authored bank required');
function fixture(){
 let now=0,rows=new Map(),queue=Promise.resolve(),sequence=0;
 const owners=new Map([[A,X],[B,Y],[C,X]]);
 const resolveSession=sessionId=>owners.has(sessionId)?{sessionId,roomId:ROOM,accountId:owners.get(sessionId),registered:true,actorType:'player'}:null;
 const storage={transaction(fn){
  const result=queue.then(async()=>{
   const staged=structuredClone(rows);
   const value=await fn({get:k=>structuredClone(staged.get(k)),put(k,v){staged.set(k,structuredClone(v))}});
   rows=staged;return value;
  });queue=result.catch(()=>{});return result;
 }};
 const chooseIndex=()=>0,clock=()=>now;
 const catalog=createPrivateFishingCatalog({limits,chooseIndex});
 const provision=createPrivatePersonalStorage({roomId:STORAGE,storage,
  resolveOwner:(sessionId,roomId)=>({...resolveSession(sessionId),roomId}),
  resolveSeed:intent=>({intent,roomId:STORAGE,accountId:intent==='initialize_alpha'?X:Y,verified:true,backpack:[]}),
  resolveTransfer:()=>null,resolveItem:catalog.resolveItem});
 const make=()=>createPrivateFishingSessionRuntime({storage,resolveSession,...bank,limits,chooseIndex,clock,
  chooseBiteDelay:()=>1800,newId:()=> 'fixture_fishing_id_'+(++sequence),masteryThresholds:[1,3,5,10]});
 const advance=(r,count=18)=>{for(let i=0;i<count;i++){now+=100;assert.equal(r.tick().ok,true)}};
 return {make,advance,owners,provision};
}
test('private authenticated session executes complete server-ticked cast and settlement',async()=>{
 const f=fixture(),r=f.make();await f.provision.initialize('initialize_alpha');
 assert.equal(r.reviewedForProduction,false);
 assert.equal(r.attach(A).ok,true);assert.equal(r.attach(C).ok,false);
 assert.equal((await r.begin(A)).ok,true);assert.equal(r.status(A).phase,'waiting');
 assert.equal((await r.reel(A)).reason,'bite-not-ready');
 f.advance(r,18);assert.equal(r.status(A).phase,'bite');
 const result=await r.reel(A);assert.equal(result.ok,true);assert.equal(result.itemId,'reed-carp');
 assert.equal(r.status(A).phase,'idle');assert.equal((await r.reel(A)).ok,false);
 assert.equal((await r.inspect(A)).backpack.stacks[0].quantity,1);
});
test('session revocation clears unfinished cast; replacement account cannot inherit it',async()=>{
 const f=fixture(),r=f.make();await f.provision.initialize('initialize_alpha');
 r.attach(A);await r.begin(A);f.advance(r,10);f.owners.delete(A);f.advance(r,8);
 assert.equal((await r.reel(A)).ok,false);assert.equal(r.status(A).ok,false);
 assert.equal(r.attach(C).ok,true);assert.equal((await r.reel(C)).ok,false);
 assert.equal((await r.inspect(C)).backpack.occupied,0);
});
test('unattached sessions, malformed input and parallel actions fail closed',async()=>{
 const f=fixture(),r=f.make();await f.provision.initialize('initialize_alpha');
 assert.equal((await r.begin(B)).ok,false);assert.equal(r.attach('unverified_session').ok,false);
 r.attach(A);assert.equal(r.input(A,{x:0,z:0,sequence:0,position:{x:0,y:0,z:0}}).ok,false);
 assert.equal(r.input(A,{x:0,z:0,sequence:0}).ok,true);
 assert.equal(r.input(A,{x:0,z:0,sequence:0}).ok,false);
 const results=await Promise.all([r.begin(A),r.begin(A)]);
 assert.equal(results.filter(x=>x.ok).length,1);
});
test('unprovisioned inventory does not mint; pending catch recovered after trusted provisioning and reconnect',async()=>{
 const f=fixture(),r=f.make();r.attach(A);await r.begin(A);f.advance(r);
 const result=await r.reel(A);assert.equal(result.ok,false);assert.equal(result.pending,true);
 assert.equal((await r.begin(A)).reason,'fishing-completion-pending');
 await f.provision.initialize('initialize_alpha');r.detach(A);
 const other=f.make();assert.equal(other.attach(C).ok,true);
 assert.equal((await other.recover(C)).ok,true);
 assert.equal((await other.inspect(C)).backpack.stacks[0].quantity,1);
 assert.equal((await other.recover(C)).completionId,null);
});

 test('neutral input reports only its own preceding server-observed sprint minimum after regeneration',()=>{
 const f=fixture(),r=f.make();assert.ok(r.attach(A).ok);assert.ok(r.attach(B).ok);
 assert.equal(r.position(A).stamina,200);
 assert.deepEqual(r.input(A,{x:.5,z:0,sequence:0,sprint:true}),{ok:true});
 f.advance(r,1);
 assert.equal(r.position(A).stamina,198.8);
 assert.equal(r.position(B).stamina,200);
 assert.equal(r.input(A,{x:0,z:0,sequence:0,sprint:false}).ok,false);
 assert.deepEqual(r.input(B,{x:0,z:0,sequence:0,sprint:false}),{ok:true});
 // Let the sprint input expire naturally and allow authoritative regeneration.
 f.advance(r,10);
 assert.equal(r.position(A).stamina,200);
 const stop=r.input(A,{x:0,z:0,sequence:1,sprint:false});
 assert.equal(stop.ok,true);assert.equal(stop.sprintObservation.sequence,0);
 assert.equal(stop.sprintObservation.stopSequence,1);
 assert.ok(stop.sprintObservation.minimumStamina<200&&stop.sprintObservation.minimumStamina>=197);
 assert.deepEqual(r.input(A,{x:0,z:0,sequence:2,sprint:false}),{ok:true});
 assert.ok(r.input(A,{x:.5,z:0,sequence:3,sprint:true}).ok);
 r.detach(A);assert.ok(r.attach(C).ok);
 assert.deepEqual(r.input(C,{x:0,z:0,sequence:0,sprint:false}),{ok:true});
});
