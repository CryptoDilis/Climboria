import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateFishingGateway} from './private-fishing-gateway.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createPrivateFishingCatalog} from './private-fishing-catalog.mjs';
import {createJarrellFreshwaterFishingContact} from './jarrell-freshwater-fishing-contact.mjs';
import {authoredJarrellFreshwaterFishingSites} from './jarrell-terrain-reference.mjs';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const ROOM='jarrell-peak',STORAGE='preview-personal-storage-fixture';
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
assert.ok(bank);
function fixture(){
 let now=1000,rows=new Map(),queue=Promise.resolve(),serial=0,sequence=0,hook=null;
 const allowed=new Set([A,B]),clock=()=>now,chooseIndex=()=>0;
 const storage={transaction(fn){
  const result=queue.then(async()=>{
   const staged=structuredClone(rows);
   const value=await fn({get:k=>structuredClone(staged.get(k)),put(k,v){staged.set(k,structuredClone(v));hook?.(k)},
    delete:k=>staged.delete(k),list:({prefix,limit})=>new Map([...staged].filter(([k])=>k.startsWith(prefix)).slice(0,limit))});
   rows=staged;return value;
  });queue=result.catch(()=>{});return result;
 }};
 const make=()=>createPrivateFishingGateway({storage,clock,allowAccount:a=>allowed.has(a),...bank,limits,chooseIndex,
  sessionId:()=> 's_'+(++serial).toString(16).padStart(32,'0'),chooseBiteDelay:()=>1800,
  newId:()=> 'fixture_fishing_id_'+(++sequence),masteryThresholds:[1,3,5,10]});
 const catalog=createPrivateFishingCatalog({limits,chooseIndex});
 const provision=createPrivatePersonalStorage({roomId:STORAGE,storage,resolveOwner:()=>null,resolveTransfer:()=>null,
  resolveSeed:intent=>({intent,roomId:STORAGE,accountId:intent==='initialize_alpha'?A:B,verified:true,backpack:[]}),resolveItem:catalog.resolveItem});
 const send=(s,m)=>s.receive(JSON.stringify(m));
 const connect=async(g,a)=>{const t=await g.issueVerifiedAccount(a);assert.equal(t.ok,true);const s=await g.connect(t.ticket);assert.equal(s.ok,true);return s};
 const advance=(g,count=18)=>{for(let i=0;i<count;i++){now+=100;assert.equal(g.tick().ok,true)}};
 return {make,provision,allowed,send,connect,advance,at:n=>now=n,hook:f=>hook=f};
}
test('single-use ticket, strict packet binding and account isolation',async()=>{
 const f=fixture(),g=f.make();assert.equal(g.reviewedForProduction,false);
 assert.equal((await g.issueVerifiedAccount('00000000-0000-4000-8000-000000000000')).ok,false);
 const t=await g.issueVerifiedAccount(A),a=await g.connect(t.ticket);assert.equal(a.ok,true);
 assert.equal((await g.connect(t.ticket)).ok,false);
 const duplicate=await g.issueVerifiedAccount(A);assert.equal((await g.connect(duplicate.ticket)).reason,'fishing-session-unavailable');
 for(const m of [{type:'begin',siteId:'forged'},{type:'reel',itemId:'bluefin-tuna'},{type:'inspect',accountId:B},
  {type:'input',x:0,z:0,sequence:0,sprint:false,position:{x:0,z:0}},{type:'tick'},{type:'provision'}])
  assert.equal((await f.send(a,m)).reason,'invalid-fishing-packet');
 const b=await f.connect(g,B);assert.notEqual(a.id,b.id);
 a.close();assert.equal((await f.send(a,{type:'status'})).reason,'fishing-session-closed');
});
test('ticket-bound scheduler and settlement award exactly one account-owned fish',async()=>{
 const f=fixture(),g=f.make();await f.provision.initialize('initialize_alpha');await f.provision.initialize('initialize_bravo');
 const a=await f.connect(g,A),b=await f.connect(g,B);
 assert.equal((await f.send(a,{type:'begin'})).ok,true);
 assert.equal((await f.send(a,{type:'status'})).phase,'waiting');
 f.advance(g);assert.equal((await f.send(a,{type:'status'})).phase,'bite');
 const r=await Promise.all([f.send(a,{type:'reel'}),f.send(a,{type:'reel'})]);
 assert.equal(r.filter(x=>x.ok).length,1);
 assert.equal((await f.send(a,{type:'inspect'})).backpack.stacks[0].quantity,1);
 assert.equal((await f.send(b,{type:'inspect'})).backpack.occupied,0);
 a.close();const c=await f.connect(g,A);assert.equal((await f.send(c,{type:'inspect'})).backpack.stacks[0].quantity,1);
});
test('revocation during award rolls back item and retains recoverable pending catch',async()=>{
 const f=fixture(),g=f.make();await f.provision.initialize('initialize_alpha');const a=await f.connect(g,A);
 await f.send(a,{type:'begin'});f.advance(g);
 f.hook(k=>{if(k.startsWith('game:private:personal-storage:v1:account:'))f.allowed.delete(A)});
 assert.equal((await f.send(a,{type:'reel'})).reason,'fishing-session-closed');
 f.hook(null);f.allowed.add(A);const next=f.make(),c=await f.connect(next,A);
 assert.equal((await f.send(c,{type:'inspect'})).backpack.occupied,0);
 assert.equal((await f.send(c,{type:'recover'})).ok,true);
 assert.equal((await f.send(c,{type:'inspect'})).backpack.stacks[0].quantity,1);
});
test('ticket expiry, session expiry, rate and byte limits deny further activity',async()=>{
 const f=fixture(),g=f.make(),t=await g.issueVerifiedAccount(A);
 f.at(31000);assert.equal((await g.connect(t.ticket)).ok,false);
 const a=await f.connect(g,A);f.at(91000);assert.equal((await f.send(a,{type:'status'})).reason,'fishing-session-closed');
 const b=await f.connect(g,A);
 for(let i=0;i<24;i++)assert.equal((await f.send(b,{type:'status'})).ok,true);
 assert.equal((await f.send(b,{type:'status'})).reason,'fishing-message-limit');
 const c=await f.connect(g,A);assert.equal((await c.receive('x'.repeat(513))).reason,'fishing-message-limit');
 assert.equal((await f.send(c,{type:'status'})).reason,'fishing-session-closed');
});

test('position reads are owner scoped, tick sourced and never accept client coordinates',async()=>{
 const f=fixture(),g=f.make(),a=await f.connect(g,A),b=await f.connect(g,B);
 const first=await f.send(a,{type:'position'});assert.equal(first.ok,true);
 assert.deepEqual(first.position,a.snapshot.position);
 assert.equal((await f.send(a,{type:'position',accountId:B})).reason,'invalid-fishing-packet');
 assert.equal((await f.send(a,{type:'position',x:10})).reason,'invalid-fishing-packet');
 f.advance(g,1);
 const next=await f.send(a,{type:'position'});assert.ok(next.observedAtMs>first.observedAtMs);
 assert.deepEqual((await f.send(b,{type:'position'})).position,b.snapshot.position);
 f.at(next.observedAtMs+101);
 assert.equal((await f.send(a,{type:'position'})).reason,'fishing-position-unavailable');
 f.allowed.delete(A);
 assert.equal((await f.send(a,{type:'position'})).reason,'fishing-session-closed');
});

test('fresh owner stamina projection reflects only server sprint ticks and isolated recovery',async()=>{
 const f=fixture(),g=f.make(),a=await f.connect(g,A),b=await f.connect(g,B);
 const before=await f.send(a,{type:'position'});
 assert.equal(before.stamina,200);assert.equal(before.sprintExhausted,false);
 assert.equal((await f.send(a,{type:'position',stamina:200})).reason,'invalid-fishing-packet');
 assert.equal((await f.send(a,{type:'input',x:.01,z:0,sequence:0,sprint:true})).ok,true);
 const unticked=await f.send(a,{type:'position'});assert.equal(unticked.stamina,200);
 f.advance(g,1);
 const sprinted=await f.send(a,{type:'position'});
 assert.equal(sprinted.stamina,198.8);assert.equal(sprinted.sprintExhausted,false);
 assert.equal((await f.send(b,{type:'position'})).stamina,200);
 assert.equal((await f.send(a,{type:'input',x:0,z:0,sequence:1,sprint:false})).ok,true);
 f.advance(g,1);assert.equal((await f.send(a,{type:'position'})).stamina,199.6);
 f.advance(g,1);assert.equal((await f.send(a,{type:'position'})).stamina,200);
});
