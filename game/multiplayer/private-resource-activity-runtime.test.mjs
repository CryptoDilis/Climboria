import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateResourceActivityRuntime} from './private-resource-activity-runtime.mjs';

const SESSION='gathering-session-001',ACCOUNT='gathering-account-001',SEED='gathering-seed-001';
function setup(){
 let now=0,serial=0,registered=true,rows=new Map();
 const storage={async transaction(fn){
  const staged=structuredClone(rows);
  const result=await fn({get:key=>staged.get(key),put:(key,value)=>staged.set(key,structuredClone(value))});
  rows=staged;return result;
 }};
 const make=(spawn={x:2,z:697})=>createPrivateResourceActivityRuntime({
  storage,spawn,terraceSpawn:{x:552,z:322},clock:()=>now,gatherMs:200,regrowthTickMs:500,newId:()=>`gathering-event-${++serial}`,
  resolveOwner:(sessionId,roomId)=>sessionId===SESSION?{sessionId,roomId,accountId:ACCOUNT,registered,actorType:'player'}:null,
  resolveItem:id=>['wood','fiber'].includes(id)?{id,weightGrams:500,stackLimit:3}:null,
  resolveSeed:(intent,roomId)=>intent===SEED?{intent,roomId,accountId:ACCOUNT,verified:true,backpack:[]}:null,
 });
 return {make,step:(r,ms=50)=>{now+=ms;return r.tick()},revoke:()=>{registered=false}};
}
test('authored grounded gathering spends the node and deposits wood with durable regrowth',async()=>{
 const f=setup(),r=f.make();
 assert.deepEqual(r.site,{x:0,z:697});
 assert.equal((await r.initializeBackpack(SEED)).ok,true);
 assert.equal(r.join(SESSION).ok,true);
 assert.equal(r.begin(SESSION).ok,true);
 for(let n=0;n<3;n++)assert.deepEqual((await f.step(r)).awards,[]);
 const {awards}=await f.step(r);
 assert.equal(awards[0].result.award.itemId,'wood');
 assert.equal(awards[0].result.woodReady,false);
 assert.equal((await r.inspectBackpack(SESSION)).backpack.stacks[0].quantity,1);
 const restarted=f.make();
 assert.equal(restarted.join(SESSION).ok,true);
 assert.equal((await restarted.inspect(SESSION)).woodReady,false);
 assert.equal((await restarted.inspectBackpack(SESSION)).backpack.stacks[0].quantity,1);
 for(let n=0;n<21;n++)assert.equal((await f.step(restarted)).ok,true);
 assert.equal((await restarted.inspect(SESSION)).woodReady,true);
});
test('out-of-range movement and scheduler discontinuity cannot award wood',async()=>{
 const f=setup(),r=f.make({x:4.5,z:697});
 await r.initializeBackpack(SEED);
 assert.equal(r.join(SESSION).ok,true);
 assert.equal(r.begin(SESSION).ok,true);
 assert.equal(r.input(SESSION,{x:1,z:0,sequence:0,sprint:true}).ok,true);
 assert.equal((await f.step(r)).awards[0].result.reason,'gathering-interrupted');
 assert.equal(r.begin(SESSION).reason,'unverified-resource-contact');
 r.leave(SESSION);
 const inRange=f.make();
 assert.equal(inRange.join(SESSION).ok,true);
 assert.equal(inRange.begin(SESSION).ok,true);
 assert.equal((await f.step(inRange,101)).awards[0].result.reason,'gathering-interrupted');
 assert.equal((await inRange.inspectBackpack(SESSION)).backpack.occupied,0);
 f.revoke();
 await f.step(inRange);
 assert.equal(inRange.begin(SESSION).ok,false);
});

test('terrace plant and harvest use the same durable clock and award legitimate fiber',async()=>{
 const f=setup(),r=f.make();
 await r.initializeBackpack(SEED);
 assert.equal(r.join(SESSION,'farm-plot').ok,true);
 assert.equal(r.begin(SESSION,'gather').reason,'invalid-site-action');
 assert.equal(r.begin(SESSION,'plant').ok,true);
 for(let n=0;n<3;n++)await f.step(r);
 assert.equal((await f.step(r)).awards[0].result.plot,'growing');
 assert.equal(r.begin(SESSION,'harvest').ok,true);
 for(let n=0;n<3;n++)await f.step(r);
 assert.equal((await f.step(r)).awards[0].result.reason,'resource-crop-unripe');
 for(let n=0;n<23;n++)await f.step(r);
 assert.equal((await r.inspect(SESSION)).plot,'ripe');
 assert.equal(r.begin(SESSION,'harvest').ok,true);
 for(let n=0;n<3;n++)await f.step(r);
 const harvested=(await f.step(r)).awards[0].result;
 assert.equal(harvested.plot,'empty');
 assert.equal(harvested.award.itemId,'fiber');
 assert.equal((await r.inspectBackpack(SESSION)).backpack.stacks[0].quantity,1);
});
