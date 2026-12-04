import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateResourceActivityRuntime} from './private-resource-activity-runtime.mjs';
import {createPrivateResourceSessionCommands} from "./private-resource-session-commands.mjs";

const SESSION='gathering-session-001',ACCOUNT='gathering-account-001',SEED='gathering-seed-001';
function setup(){
 let now=0,serial=0,registered=true,rows=new Map(),transactions=0;
 const storage={async transaction(fn){
  transactions++;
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
 return {make,step:(r,ms=50)=>{now+=ms;return r.tick()},revoke:()=>{registered=false},transactions:()=>transactions};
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

test('protected session commands expose only admitted movement, actions and backpack reads',async()=>{
 const f=setup(),runtime=f.make(),commands=createPrivateResourceSessionCommands({runtime});
 await runtime.initializeBackpack(SEED);
 assert.equal(commands.attach('unknown-session-account').ok,false);
 const player=commands.attach(SESSION,'forest-log');
 assert.equal(player.ok,true);
 assert.equal(commands.attach(SESSION,'farm-plot').reason,'resource-session-active');
 const send=intent=>player.receive(JSON.stringify(intent));
 assert.equal((await send({type:'tick'})).reason,'invalid-resource-packet');
 assert.equal((await send({type:{toString:null,valueOf:null}})).reason,'invalid-resource-packet');
 assert.equal((await send({type:'begin',action:'gather',site:'farm-plot'})).reason,'invalid-resource-packet');
 assert.equal((await send({type:'begin',action:'harvest'})).reason,'invalid-site-action');
 assert.equal((await send({type:'begin',action:'gather'})).ok,true);
 assert.equal((await send({type:'status'})).pendingAction,'gather');
 for(let n=0;n<4;n++)assert.deepEqual(await f.step(commands),{ok:true});
 const state=await send({type:'status'});
 assert.equal(state.pendingAction,null);
 assert.deepEqual(state.completion,{ok:true,material:'wood'});
 const inspection=await send({type:'inspect'});
 assert.equal(inspection.backpack.stacks[0].quantity,1);
 assert.equal(inspection.world.woodReady,false);
 player.close();
 assert.equal((await send({type:'status'})).reason,'resource-session-closed');
 const resumed=commands.attach(SESSION,'forest-log');
 assert.equal((await resumed.receive('{"type":"inspect"}')).backpack.stacks[0].quantity,1);
 f.revoke();
 assert.equal((await resumed.receive('{"type":"inspect"}')).reason,'unverified-resource-owner');
});

test('idle growth skips durable transactions; new crops grow and restart restores pending growth',async()=>{
 const f=setup(),r=f.make();
 assert.equal((await r.initializeBackpack(SEED)).ok,true);
 assert.equal(r.join(SESSION,'farm-plot').ok,true);
 for(let n=0;n<11;n++)await f.step(r);
 const idle=f.transactions();
 for(let n=0;n<30;n++)assert.equal((await f.step(r)).ok,true);
 assert.equal(f.transactions(),idle,'ready world must not write or read on idle growth ticks');
 assert.equal(r.begin(SESSION,'plant').ok,true);
 for(let n=0;n<4;n++)await f.step(r);
 const planted=await r.inspect(SESSION);
 assert.equal(planted.plot,'growing');
 r.leave(SESSION);
 const restarted=f.make();
 assert.equal(restarted.join(SESSION,'farm-plot').ok,true);
 for(let n=0;n<31;n++)await f.step(restarted);
 const ripe=await restarted.inspect(SESSION);
 assert.equal(ripe.plot,'ripe');
 assert.equal(ripe.tick-planted.tick,3,'exactly three committed growth steps');
 const settled=f.transactions();
 for(let n=0;n<20;n++)await f.step(restarted);
 assert.equal(f.transactions(),settled,'ripe crop must not keep advancing the ledger');
 assert.equal(restarted.begin(SESSION,'harvest').ok,true);
 for(let n=0;n<3;n++)await f.step(restarted);
 const result=(await f.step(restarted)).awards[0].result;
 assert.equal(result.award.itemId,'fiber');
 assert.equal(result.plot,'empty');
 assert.equal((await restarted.inspectBackpack(SESSION)).backpack.stacks[0].quantity,1);
});
