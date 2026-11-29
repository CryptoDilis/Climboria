import test from 'node:test';
import assert from 'node:assert/strict';
import {ServerCombatState} from './server-combat-state.mjs';

const A='s_11111111111111111111111111111111',B='s_22222222222222222222222222222222',C='s_33333333333333333333333333333333';
const at=(x)=>({id:x,position:{x:x===A?200:201,y:10,z:20}});
function make({verified=false}={}){
 let clock=40_000;
 const room={roomId:'jarrell-peak',members:new Map([[A,at(A)],[B,at(B)],[C,at(C)]])};
 const trustedPositions=new Map([[A,{x:200,y:10,z:20}],[B,{x:201,y:10,z:20}],[C,{x:201,y:10,z:20}]]);
 const combat=new ServerCombatState({room,now:()=>clock,trustedPosition:id=>verified?trustedPositions.get(id):null});
 return {room,combat,trustedPositions,setClock:n=>{clock=n}};
}
const start=state=>{
 assert.equal(state.request(A,B).ok,true);
 assert.equal(state.respond(B,A,true).ok,true);
};

test('two distinct connected accounts must request and accept, not arbitrary client target ids',()=>{
 const {combat,setClock}=make();
 assert.equal(combat.attack(A).reason,'no-active-consensual-duel');
 assert.equal(combat.respond(B,A,true).reason,'no-valid-duel-invitation');
 assert.equal(combat.request(A,A).reason,'invalid-or-disconnected-peer');
 assert.equal(combat.request('forged',B).reason,'invalid-or-disconnected-peer');
 assert.equal(combat.request(A,B).ok,true);
 assert.equal(combat.request(A,C).reason,'challenger-has-pending-request');
 assert.equal(combat.respond(C,A,true).reason,'no-valid-duel-invitation');
 assert.equal(combat.respond(B,A,false).reason,'duel-declined');
 assert.equal(combat.attack(A).reason,'no-active-consensual-duel');
 assert.equal(combat.request(A,C).reason,'duel-request-cooldown');
 setClock(45_001);
 start(combat);
 assert.equal(combat.opponents.get(A),B);
 assert.equal(combat.opponents.get(B),A);
 assert.equal(combat.request(C,B).reason,'duel-already-active');
});
test('pending invitations expire and can never be replayed',()=>{
 const {combat,setClock}=make();
 assert.equal(combat.request(A,B).ok,true);
 assert.equal(combat.request(C,B).reason,'target-has-pending-request');
 setClock(70_000);
 assert.equal(combat.respond(B,A,true).reason,'no-valid-duel-invitation');
 assert.equal(combat.request(C,B).ok,true);
 assert.equal(combat.respond(B,C,true).ok,true);
 assert.equal(combat.respond(B,C,true).reason,'no-valid-duel-invitation');
});
test('current client-owned terrain positions cannot enable damage by default',()=>{
 const {combat}=make();start(combat);
 assert.equal(combat.attack(A).reason,'untrusted-terrain-position');
 assert.equal(combat.health.get(B),500);
 assert.equal(combat.lastAttackAt.size,0);
});
test('trusted server positions enforce range, cooldown, safe zones and server-owned HP',()=>{
 const {combat,trustedPositions,setClock}=make({verified:true});start(combat);
 trustedPositions.set(B,{x:700,y:10,z:20});
 assert.equal(combat.attack(A).reason,'target-out-of-range');
 trustedPositions.set(B,{x:201,y:10,z:20});
 assert.deepEqual(combat.attack(A),{ok:true,reason:'server-melee-hit',targetId:B,health:495,downed:false});
 assert.equal(combat.attack(A).reason,'attack-cooldown');
 setClock(40_951);
 assert.equal(combat.attack(A).ok,true);
 assert.equal(combat.health.get(B),490);
 trustedPositions.set(A,{x:0,y:10,z:-30});
 assert.equal(combat.attack(A).reason,'sanctuary-pvp-disabled');
 assert.equal(combat.health.get(B),490);
});
test('only trusted positions, never a caller supplied damage, determine a hit',()=>{
 const {room}=make();const combat=new ServerCombatState({room,now:()=>40_000,trustedPosition:id=>id===A?{x:200,y:10,z:20}:null});
 start(combat);
 assert.equal(combat.attack(A).reason,'untrusted-terrain-position');
 assert.equal(combat.health.get(B),500);
});
test('disconnect removes active duel, health and pending invitations, even after account replacement',()=>{
 const {combat,room}=make({verified:true});start(combat);
 assert.equal(combat.attack(A).ok,true);
 combat.disconnect(B);
 room.members.delete(B);
 assert.equal(combat.attack(A).reason,'no-active-consensual-duel');
 assert.equal(combat.health.has(A),false);
 assert.equal(combat.health.has(B),false);
 assert.equal(combat.opponents.size,0);
 const {combat:more}=make();
 assert.equal(more.request(A,B).ok,true);
 more.disconnect(A);
 assert.equal(more.pending.size,0);
});

test('browser-reported positions cannot override independent trusted collision coordinates',()=>{
 const {combat,room,trustedPositions}=make({verified:true});start(combat);
 trustedPositions.set(B,{x:800,y:10,z:20});
 room.members.get(B).position={x:201,y:10,z:20}; // spoofed near-by browser state
 assert.equal(combat.attack(A).reason,'target-out-of-range');
 assert.equal(combat.health.get(B),500);
});

test('trusted-position provider failures deny damage without changing HP',()=>{
 const {room}=make();
 const combat=new ServerCombatState({room,now:()=>40_000,trustedPosition:()=>{throw Error('terrain unavailable')}});
 start(combat);
 assert.equal(combat.attack(A).reason,'untrusted-terrain-position');
 assert.equal(combat.health.get(B),500);
});

test('single sender cannot flood other recipients or spam after decline',()=>{
 const {combat,setClock}=make();
 assert.equal(combat.request(A,B).ok,true);
 assert.equal(combat.request(A,C).reason,'challenger-has-pending-request');
 assert.equal(combat.respond(B,A,false).reason,'duel-declined');
 assert.equal(combat.request(A,C).reason,'duel-request-cooldown');
 setClock(44_999);
 assert.equal(combat.request(A,C).reason,'duel-request-cooldown');
 setClock(45_000);
 assert.equal(combat.request(A,C).ok,true);
 assert.equal(combat.request(A,B).reason,'challenger-has-pending-request');
 combat.disconnect(A);
 assert.equal(combat.pending.size,0);
 assert.equal(combat.lastRequestAt.has(A),false);
});

test('duel invites cannot form cycles and either participant can withdraw without bypassing cooldown',()=>{
 const {combat,setClock}=make();
 assert.equal(combat.request(A,B).ok,true);
 assert.equal(combat.request(B,C).reason,'challenger-has-incoming-request');
 assert.equal(combat.request(C,A).reason,'target-has-outgoing-request');
 assert.deepEqual(combat.cancel(B),{ok:true,reason:'duel-cancelled',counterpartId:A});
 assert.equal(combat.pending.size,0);
 assert.equal(combat.request(A,B).reason,'duel-request-cooldown');
 setClock(45_000);
 start(combat);
 assert.equal(combat.opponents.get(A),B);
 assert.deepEqual(combat.cancel(A),{ok:true,reason:'duel-cancelled',counterpartId:B});
 assert.equal(combat.opponents.size,0);
 assert.equal(combat.health.size,0);
 assert.equal(combat.lastRequestAt.has(A),true,'voluntary cancel must not erase invitation cooldown');
 assert.equal(combat.request(A,B).reason,'duel-request-cooldown');
});
test('server disconnect cleans duel even when transport removed the peer first',()=>{
 const {combat,room}=make();
 start(combat);
 room.members.delete(B);
 combat.disconnect(B);
 assert.equal(combat.opponents.size,0);
 assert.equal(combat.health.size,0);
 assert.equal(combat.lastRequestAt.has(B),false);
});


const weaponAccount='account_player_alpha',weaponStack='weapon_stack_0001';
function weaponSnapshot(level=15){
 return {sessionId:A,accountId:weaponAccount,revision:7,verified:true,registered:true,actorType:'player',
  stackId:weaponStack,stackOwner:weaponAccount,record:{version:2,accountId:weaponAccount,revision:7,
   backpack:[{id:weaponStack,item:'baseball-bat',quantity:1,enhancementLevel:level,durability:70}],
   vault:[],equipment:{'main-hand':weaponStack}}};
}
function equippedCombat(snapshot,verified=true){
 const f=make({verified});
 f.combat=new ServerCombatState({room:f.room,now:()=>40_000,
  trustedPosition:id=>verified?f.trustedPositions.get(id):null,
  trustedEquipment:id=>id===A?snapshot():null});
 start(f.combat);
 return f;
}
test('opt-in server weapon snapshot applies exact +15 damage after existing combat gates',()=>{
 const f=equippedCombat(()=>weaponSnapshot());
 assert.deepEqual(f.combat.attack(A),{ok:true,reason:'server-melee-hit',targetId:B,health:416.75,downed:false});
 assert.equal(f.combat.attack(A).reason,'attack-cooldown');
 assert.equal(f.combat.health.get(B),416.75);
 const blocked=equippedCombat(()=>weaponSnapshot(),false);
 assert.equal(blocked.combat.attack(A).reason,'untrusted-terrain-position');
 assert.equal(blocked.combat.health.get(B),500);
 const sanctuary=equippedCombat(()=>weaponSnapshot());
 sanctuary.trustedPositions.set(B,{x:0,y:10,z:-30});
 assert.equal(sanctuary.combat.attack(A).reason,'sanctuary-pvp-disabled');
 assert.equal(sanctuary.combat.health.get(B),500);
});
test('verified legacy weapon uses base damage and explicit empty main hand retains punch damage',()=>{
 const legacy=weaponSnapshot();delete legacy.record.backpack[0].enhancementLevel;
 assert.equal(equippedCombat(()=>legacy).combat.attack(A).health,455);
 const empty=weaponSnapshot();empty.record.equipment={};empty.record.backpack=[];
 assert.equal(equippedCombat(()=>empty).combat.attack(A).health,495);
});
test('invalid equipment projection denies damage without changing health or consuming cooldown',()=>{
 for(const mutate of [
  s=>s.sessionId=B,s=>s.actorType='npc',s=>s.registered=false,s=>s.verified=false,
  s=>s.record.revision++,s=>s.stackOwner='account_player_bravo',
  s=>s.record.backpack[0].enhancementLevel=16,s=>s.record.backpack[0].enhancementLevel=null,
  s=>s.record.backpack[0].quantity=2,s=>s.record.backpack[0].durability=0,
  s=>s.record.backpack[0].item='riot-shield',s=>s.record.deadBy='death_record_001',
  s=>s.record.vault.push(s.record.backpack.pop()),
  s=>s.record.vault.push({...s.record.backpack[0]}),
 ]){
  const s=weaponSnapshot();mutate(s);const f=equippedCombat(()=>s);
  assert.equal(f.combat.attack(A).reason,'untrusted-equipment-state');
  assert.equal(f.combat.health.get(B),500);assert.equal(f.combat.lastAttackAt.size,0);
 }
 const missing=equippedCombat(()=>null);
 assert.equal(missing.combat.attack(A).reason,'untrusted-equipment-state');
 const failed=equippedCombat(()=>{throw Error('snapshot unavailable');});
 assert.equal(failed.combat.attack(A).reason,'untrusted-equipment-state');
});
