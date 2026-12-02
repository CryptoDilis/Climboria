import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivatePlayerResources} from './private-player-resources.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
const ROOM='preview-player-resources-fixture',INV='preview-personal-storage-fixture';
const A='account-resource-01',B='account-resource-02',S='session-resource-01',U='session-resource-02';
const I='action-resource-001',J='action-resource-002',K='action-resource-003',T='tick-resource-00001';
const SEED='seed-resource-00001',SEED_B='seed-resource-00002';
function fixture({capacityGrams=30000}={}){
 let rows=new Map(),queue=Promise.resolve(),registered=true,hook=null,sequence=1;
 let q={action:'gather',site:'forest-log',revision:0,completed:true,inRangeThroughout:true},activeId=I;
 const owners=new Map([[S,A],[U,B]]);
 const storage={transaction(fn){const run=queue.then(async()=>{
  const staged=structuredClone(rows);
  const result=await fn({get:k=>structuredClone(staged.get(k)),put(k,v){staged.set(k,structuredClone(v));hook?.(k)}});
  rows=staged;return result;
 });queue=run.catch(()=>{});return run;}};
 const resolveOwner=(sessionId,roomId)=>owners.has(sessionId)?{sessionId,roomId,accountId:owners.get(sessionId),registered,actorType:'player'}:null;
 const resolveAction=(sessionId,actionId,roomId)=>actionId===activeId&&owners.has(sessionId)?{sessionId,roomId,accountId:owners.get(sessionId),actionId,...q}:null;
 const inventoryOptions={roomId:INV,storage,resolveOwner,resolveTransfer:()=>null,
  resolveSeed:intent=>[SEED,SEED_B].includes(intent)?{intent,roomId:INV,accountId:intent===SEED?A:B,verified:true,backpack:[]}:null,
  resolveItem:id=>['wood','fiber'].includes(id)?{id,weightGrams:500,stackLimit:3}:null,
  resolveResourceMaterial:(s,i,r)=>{const p=resolveAction(s,i,r);return p?{...p,verified:true}:null},capacityGrams};
 const resourceOptions={roomId:ROOM,storage,resolveOwner,resolveAction,
  resolveTick:(tickId,roomId)=>tickId===T?{tickId,roomId,sequence}:null};
 const make=()=>{
  const inventory=createPrivatePersonalStorage(inventoryOptions);
  const resources=createPrivatePlayerResources({...resourceOptions,materialAward:inventory.applyResourceMaterialInTransaction});
  return {inventory,resources};
 };
 return {make,legacy:()=>createPrivatePlayerResources(resourceOptions),setAction:(id,p)=>{activeId=id;q={...q,...p}},
  at:n=>sequence=n,register:v=>registered=v,hook:v=>hook=v};
}
test('one gather commits node depletion and one owner backpack material, never synthetic stock',async()=>{
 const f=fixture(),{inventory,resources}=f.make();
 assert.equal((await inventory.initialize(SEED)).ok,true);assert.equal((await inventory.initialize(SEED_B)).ok,true);
 const results=await Promise.all([resources.act(S,I),resources.act(S,I)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 const result=results.find(r=>r.ok);
 assert.equal(result.award.itemId,'wood');assert.deepEqual(result.stock,{wood:0,fiber:0});
 assert.equal(result.woodReady,false);
 assert.deepEqual((await inventory.inspect(S)).backpack.stacks,[{id:I,item:'wood',quantity:1}]);
 assert.equal((await inventory.inspect(U)).backpack.occupied,0);
 assert.equal((await f.make().inventory.inspect(S)).backpack.stacks[0].quantity,1);
 assert.equal((await f.legacy().inspect(S)).ok,false);
});
test('replayed action ID remains denied after regrowth and a new ID stacks legitimately',async()=>{
 const f=fixture(),{inventory,resources}=f.make();await inventory.initialize(SEED);
 assert.equal((await resources.act(S,I)).ok,true);
 for(let n=1;n<=2;n++){f.at(n);assert.equal((await resources.advance(T)).ok,true)}
 f.setAction(I,{revision:3});
 assert.equal((await resources.act(S,I)).reason,'material-action-replay');
 assert.equal((await resources.inspect(S)).woodReady,true);
 f.setAction(J,{revision:3});
 assert.equal((await resources.act(S,J)).ok,true);
 assert.equal((await inventory.inspect(S)).backpack.stacks[0].quantity,2);
});
test('registered plot owner harvests fiber after trusted growth; guest and wrong owner denied',async()=>{
 const f=fixture(),{inventory,resources}=f.make();await inventory.initialize(SEED);await inventory.initialize(SEED_B);
 f.setAction(I,{action:'plant',site:'farm-plot'});assert.equal((await resources.act(S,I)).plot,'growing');
 for(let n=1;n<=3;n++){f.at(n);assert.equal((await resources.advance(T)).ok,true)}
 f.setAction(J,{action:'harvest',revision:4});
 assert.equal((await resources.act(U,J)).reason,'resource-plot-not-owned');
 f.register(false);assert.equal((await resources.act(S,J)).ok,false);f.register(true);
 const r=await resources.act(S,J);assert.equal(r.award.itemId,'fiber');assert.equal(r.plot,'empty');
 assert.equal((await inventory.inspect(S)).backpack.stacks[0].item,'fiber');
});
test('full backpack leaves node ready; revocation rolls back both ownership and source',async()=>{
 const full=fixture({capacityGrams:100}),a=full.make();await a.inventory.initialize(SEED);
 assert.equal((await a.resources.act(S,I)).reason,'storage-destination-full');
 assert.equal((await a.resources.inspect(S)).woodReady,true);
 const f=fixture(),b=f.make();await b.inventory.initialize(SEED);
 f.hook(k=>{if(k.includes('resource-receipt:'))f.register(false)});
 assert.equal((await b.resources.act(S,I)).reason,'resource-storage-unavailable');
 f.hook(null);f.register(true);
 const c=f.make();assert.equal((await c.inventory.inspect(S)).backpack.occupied,0);
 assert.equal((await c.resources.inspect(S)).woodReady,true);
 assert.equal((await c.resources.act(S,I)).ok,true);
});
test('legacy resource stock cannot be silently converted or credited again',async()=>{
 const f=fixture(),legacy=f.legacy();
 assert.equal((await legacy.act(S,I)).stock.wood,1);
 const {inventory,resources}=f.make();await inventory.initialize(SEED);
 assert.equal((await resources.act(S,I)).reason,'invalid-resource-state');
 assert.equal((await inventory.inspect(S)).backpack.occupied,0);
});
