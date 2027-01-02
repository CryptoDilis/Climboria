import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createTransactionalRoomPrototype} from './transactional-room-prototype.mjs';
import {createServerCollisionRegion} from './server-collision-region.mjs';
import {createJarrellDryRegionPrototype} from './jarrell-dry-region-prototype.mjs';
import {createJarrellPrivateCombatFixture,JARRELL_PRIVATE_COMBAT_FIXTURE} from './jarrell-private-combat-fixture.mjs';
const roomId='test-room',A='session_1111111111111111',B='session_2222222222222222',C='session_3333333333333333';
const X='account_1111111111111111',Y='account_2222222222222222';
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
function fakeStorage(){
 let data=new Map(),queue=Promise.resolve(),fail=false,failReads=false,hold=null,transactions=0,writes=0;
 return {
  failWrites(v){fail=v},
  failReads(v){failReads=v},
  holdWrite(){const entered=deferred(),release=deferred();hold={entered,release};return {entered:entered.promise,release:release.resolve}},
  transactionCount(){return transactions},
  writeCount(){return writes},
  transaction(fn){
   transactions++;
   const task=queue.then(async()=>{
    const draft=new Map(structuredClone([...data]));
    const result=await fn({get:async k=>{if(failReads)throw Error('read failure');return draft.get(k)},put:async(k,v)=>{
     if(hold){const gate=hold;hold=null;gate.entered.resolve();await gate.release.promise}
     if(fail&&k.endsWith(':'+Y))throw Error('write failure');
     writes++;
     draft.set(k,structuredClone(v));
    }});
    data=draft;return result;
   });
   queue=task.catch(()=>{});return task;
  }
 };
}
function fixture(){
 let now=40000;
 const storage=fakeStorage(),clock=()=>now;
 const collision=createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]});
 const create=(personalStorage,wearOnHit=false,roomFencing=false,expectedRoomEpoch,requireRegisteredTarget=false,requireInventoryLifecycleOnJoin=false,atomicInventoryRespawn=false,atomicInventoryDeath=false,atomicLootClaim=false)=>createTransactionalRoomPrototype({roomId,clock,storage,collision,spawn:{x:200,z:20},
  sampleWalkableGround:()=>0,personalStorage,wearOnHit,roomFencing,expectedRoomEpoch,requireRegisteredTarget,requireInventoryLifecycleOnJoin,atomicInventoryRespawn,atomicInventoryDeath,atomicLootClaim});
 return {storage,create,clock,at:n=>{now=n}};
}
async function joinTwo(room){
 assert.ok((await room.join({sessionId:A,accountId:X})).ok);
 assert.ok((await room.join({sessionId:B,accountId:Y})).ok);
}
test('durable hit commit completes before acknowledgement or observable snapshot',async()=>{
 const {create,storage}=fixture(),room=create();
 await joinTwo(room);
 const gate=storage.holdWrite();let acknowledged=false,read=false;
 const hit=room.attack(A,B).then(r=>{acknowledged=true;return r});
 await gate.entered;
 const snapshot=room.readSnapshot(B).then(r=>{read=true;return r});
 assert.equal(acknowledged,false);assert.equal(read,false);
 gate.release();
 assert.equal((await hit).health,495);
 assert.equal((await snapshot).snapshot.health,495);
 assert.equal(room.reviewedForProduction,false);
});
async function registeredWeaponFixture({durability,resolveCombatWear=null,enrollTarget=false,resolveDeath=null,resolveRespawn=null,targetBackpack=[],resolveDeathClaim=null,clearDeathLootPath=null}={}){
 const f=fixture(),weapon={id:'registered_baseball_bat',item:'baseball-bat',quantity:1,enhancementLevel:15,
  ...(durability===undefined?{}:{durability})};
 const room='preview-personal-storage-fixture',owners=new Map([[A,X],[B,Y]]);
 const registered=createPrivatePersonalStorage({roomId:room,storage:f.storage,
  resolveOwner:sessionId=>({roomId:room,sessionId,accountId:owners.get(sessionId),registered:true,actorType:'player'}),
  resolveTransfer:()=>null,resolveCombatWear,resolveDeath,resolveRespawn,resolveDeathClaim,clearDeathLootPath,clock:f.clock,
  resolveSeed:intent=>intent==='initialize_registered_target'?{intent,roomId:room,accountId:Y,verified:true,backpack:targetBackpack}:{intent,roomId:room,accountId:X,verified:true,backpack:[weapon]},
  resolveItem:id=>id===weapon.item?{id,weightGrams:1100,stackLimit:1,slot:'main-hand'}:null});
 assert.equal((await registered.initialize('initialize_registered_weapon')).ok,true);
 assert.equal((await registered.setEquipment(A,{slot:'main-hand',index:0,revision:0})).ok,true);
 if(enrollTarget)assert.equal((await registered.initialize('initialize_registered_target')).ok,true);
 return {...f,registered,owners};
}
test('registered equipped weapon damage persists with full precision across room restart',async()=>{
 const f=await registeredWeaponFixture(),room=f.create(f.registered);
 await joinTwo(room);
 assert.deepEqual(await room.attack(A,B),{ok:true,targetId:B,health:416.75,damage:83.25,downed:false});
 const restarted=f.create(f.registered);
 await joinTwo(restarted);
 assert.equal((await restarted.readSnapshot(B)).snapshot.health,416.75);
 assert.equal((await restarted.attack(A,B)).reason,'attempt-cooldown');
});
test('combat checkpoint rolls back when registered weapon authority is revoked during writes',async()=>{
 const f=await registeredWeaponFixture(),room=f.create(f.registered);
 await joinTwo(room);
 const gated=f.storage.holdWrite(),hit=room.attack(A,B);
 await gated.entered;
 f.owners.delete(A);
 gated.release();
 assert.equal((await hit).reason,'room-quarantined');
 const restarted=f.create(f.registered);
 f.owners.set(A,X);
 await joinTwo(restarted);
 assert.equal((await restarted.readSnapshot(B)).snapshot.health,500);
 assert.equal((await restarted.attack(A,B)).health,416.75);
});
test('committed registered hit consumes approved durability once and a broken weapon cannot hit',async()=>{
 const proof={roomId:'preview-personal-storage-fixture',sessionId:A,accountId:X,
  stackId:'registered_baseball_bat',revision:1,approved:true,resultDurability:0};
 const f=await registeredWeaponFixture({durability:1,resolveCombatWear:()=>proof});
 const room=f.create(f.registered,true);
 await joinTwo(room);
 assert.equal((await room.attack(A,B)).damage,83.25);
 const worn=await f.registered.inspect(A);
 assert.equal(worn.revision,2);
 assert.equal(worn.backpack.stacks[0].durability,0);
 assert.equal(worn.backpack.stacks[0].enhancementLevel,15);
 f.at(42000);
 assert.equal((await room.tick()).ok,true);
 assert.equal((await room.attack(A,B)).reason,'unverified-weapon-damage');
 assert.equal((await room.readSnapshot(B)).snapshot.health,416.75);
 assert.equal((await f.registered.inspect(A)).revision,2);
});
test('an unapproved wear effect rolls back the weapon and both combat checkpoints',async()=>{
 const proof={roomId:'preview-personal-storage-fixture',sessionId:A,accountId:X,
  stackId:'registered_baseball_bat',revision:1,approved:false,resultDurability:0};
 const f=await registeredWeaponFixture({durability:1,resolveCombatWear:()=>proof});
 const room=f.create(f.registered,true);
 await joinTwo(room);
 assert.equal((await room.attack(A,B)).reason,'room-quarantined');
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,1);
 const restarted=f.create(f.registered,true);
 await joinTwo(restarted);
 assert.equal((await restarted.readSnapshot(B)).snapshot.health,500);
 proof.approved=true;
 assert.equal((await restarted.attack(A,B)).health,416.75);
});
test('second-account write failure quarantines runtime and fresh instance restores prior durable HP',async()=>{
 const {create,storage}=fixture(),room=create();
 await joinTwo(room);storage.failWrites(true);
 assert.equal((await room.attack(A,B)).reason,'room-quarantined');
 assert.equal((await room.readSnapshot(B)).reason,'room-quarantined');
 assert.equal((await room.tick()).reason,'room-quarantined');
 storage.failWrites(false);const restarted=create();await joinTwo(restarted);
 assert.equal((await restarted.readSnapshot(B)).snapshot.health,500);
 assert.equal((await restarted.attack(A,B)).health,495);
});
test('serialized attacks cannot race cooldown; restart retains successful hit and cooldown',async()=>{
 const {create,at}=fixture(),room=create();await joinTwo(room);
 const results=await Promise.all([room.attack(A,B),room.attack(A,B)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 assert.equal((await room.readSnapshot(B)).snapshot.health,495);
 const fresh=create();await joinTwo(fresh);
 assert.equal((await fresh.readSnapshot(B)).snapshot.health,495);
 assert.equal((await fresh.attack(A,B)).ok,false);
 at(41000);await fresh.tick();
 assert.equal((await fresh.attack(A,B)).health,490);
});
test('durable movement and stamina restore after disconnect, duplicate account denied',async()=>{
 const {create,at}=fixture(),room=create();await joinTwo(room);
 assert.equal((await room.join({sessionId:C,accountId:Y})).ok,false);
 assert.ok((await room.input(B,{x:1,z:0,sequence:0,sprint:true,position:{x:999,y:999,z:999}})).ok);
 at(40100);assert.ok((await room.tick()).ok);
 const before=(await room.readSnapshot(B)).snapshot;
 assert.ok(before.position.x>200&&before.stamina<200);
 assert.ok((await room.disconnect(B)).ok);
 assert.equal((await room.readSnapshot(B)).ok,false);
 const fresh=create();
 const restored=await fresh.join({sessionId:C,accountId:Y});
 assert.ok(restored.ok);assert.deepEqual(restored.snapshot.position,before.position);
 assert.equal(restored.snapshot.stamina,before.stamina);
});
test('competing runtime with stale durable revisions cannot acknowledge hit',async()=>{
 const {create}=fixture(),first=create();await joinTwo(first);
 const second=create();await joinTwo(second);
 assert.equal((await first.attack(A,B)).reason,'room-quarantined');
 assert.equal((await first.readSnapshot(A)).ok,false);
 assert.equal((await second.attack(A,B)).health,495);
});


test('queued movement intent uses copied primitives and ignores unknown session',async()=>{
 const {create,storage,at}=fixture(),room=create();await joinTwo(room);
 const gate=storage.holdWrite();
 const pendingHit=room.attack(A,B);await gate.entered;
 const packet={x:1,z:0,sequence:0,sprint:false};
 const input=room.input(B,packet);packet.x=-1;packet.sprint=true;
 gate.release();assert.ok((await pendingHit).ok);assert.ok((await input).ok);
 assert.equal((await room.input(C,{x:1,z:0,sequence:0})).reason,'unknown-session');
 at(40100);assert.ok((await room.tick()).ok);
 const snapshot=(await room.readSnapshot(B)).snapshot;
 assert.ok(snapshot.position.x>200);assert.equal(snapshot.stamina,200);
});

test('failed respawn commit quarantines reads and restart recovers the last durable downed state',async()=>{
 const {create,storage,at}=fixture(),room=create();await joinTwo(room);
 for(let i=0;i<100;i++){
  at(40000+i*950);assert.ok((await room.tick()).ok);
  const hit=await room.attack(A,B);assert.equal(hit.health,500-5*(i+1));
 }
 const death=40000+99*950,deadline=death+5000;
 const down=(await room.readSnapshot(B)).snapshot;
 assert.equal(down.health,0);assert.equal(down.downed,true);
 assert.equal(down.respawnAtMs,deadline);
 at(deadline-1);assert.deepEqual((await room.tick()).respawned,[]);
 storage.failWrites(true);at(deadline);
 const failed=await room.tick();
 assert.deepEqual(failed,{ok:false,reason:'room-quarantined'});
 assert.deepEqual(await room.readSnapshot(B),failed);
 assert.deepEqual(await room.attack(A,B),failed);
 storage.failWrites(false);
 const fresh=create();await joinTwo(fresh);
 const restored=(await fresh.readSnapshot(B)).snapshot;
 assert.equal(restored.health,0);assert.equal(restored.downed,true);
 assert.equal(restored.respawnAtMs,deadline);
 assert.deepEqual((await fresh.tick()).respawned,[B]);
 assert.deepEqual((await fresh.tick()).respawned,[]);
 assert.equal((await fresh.readSnapshot(B)).snapshot.health,500);
 const restarted=create();await joinTwo(restarted);
 const final=(await restarted.readSnapshot(B)).snapshot;
 assert.equal(final.health,500);assert.equal(final.downed,false);
 assert.equal(final.respawnAtMs,null);
});

test('authored dry terrain integration permits only verified combat outside Sanctuary',async()=>{
 let now=40000;
 const clock=()=>now;
 function make(id,spawn,bounds){
  const map=createJarrellDryRegionPrototype({roomId:id,bounds});
  assert.equal(map.reviewedForProduction,false);
  assert.ok(Number.isFinite(map.sampleWalkableGround(spawn.x,spawn.z,id)));
  return createTransactionalRoomPrototype({roomId:id,clock,storage:fakeStorage(),spawn,
   collision:map.collision,sampleWalkableGround:map.sampleWalkableGround});
 }
 const sanctuary=make('jarrell-sanctuary-test',{x:0,z:-30},{minX:-15,maxX:15,minZ:-80,maxZ:-25});
 await joinTwo(sanctuary);
 assert.equal((await sanctuary.attack(A,B)).reason,'sanctuary-pvp-disabled');
 assert.equal((await sanctuary.readSnapshot(B)).snapshot.health,500);
 const camp=make('jarrell-camp-test',{x:-200,z:-170},{minX:-220,maxX:-180,minZ:-190,maxZ:-150});
 await joinTwo(camp);
 assert.equal((await camp.attack(A,B)).health,495);
 assert.ok((await camp.input(B,{x:1,z:0,sequence:0,sprint:true})).ok);
 now+=100;assert.ok((await camp.tick()).ok);
 now+=100;assert.ok((await camp.tick()).ok);
 const moved=(await camp.readSnapshot(B)).snapshot;
 assert.ok(moved.position.x>-197.2,'server movement must leave melee range');
 now=41000;assert.ok((await camp.tick()).ok);
 assert.equal((await camp.attack(A,B)).reason,'target-out-of-range');
 assert.equal((await camp.readSnapshot(B)).snapshot.health,495);
 assert.equal(camp.reviewedForProduction,false);
});

test('authored park swing obstructs melee between close server-controlled players',async()=>{
 const roomId='jarrell-park-obstruction-test',map=createJarrellDryRegionPrototype({
  roomId,bounds:{minX:-200,maxX:-175,minZ:30,maxZ:50}
 });
 let now=40000;
 const room=createTransactionalRoomPrototype({roomId,clock:()=>now,storage:fakeStorage(),
  spawn:{x:-188,z:36.65},collision:map.collision,sampleWalkableGround:map.sampleWalkableGround});
 await joinTwo(room);
 let sequence=0;
 async function walk(x,z,count){
  for(let i=0;i<count;i++){
   assert.ok((await room.input(B,{x,z,sequence:sequence++,sprint:false})).ok);
   now+=100;assert.ok((await room.tick()).ok);
  }
 }
 // Walk around the swing and its supporting post using server movement.
 await walk(1,0,4);await walk(0,1,3);await walk(-1,0,4);
 const a=(await room.readSnapshot(A)).snapshot,b=(await room.readSnapshot(B)).snapshot;
 assert.ok(Math.abs(b.position.x+188)<1e-6);
 assert.ok(Math.abs(b.position.z-39.35)<1e-6);
 assert.ok(Math.hypot(a.position.x-b.position.x,a.position.y-b.position.y,a.position.z-b.position.z)<2.8);
 assert.equal(map.collision.clearPath(a.position,b.position,roomId),false);
 assert.equal((await room.attack(A,B)).reason,'blocked-or-unverified-melee-path');
 assert.equal((await room.readSnapshot(B)).snapshot.health,500);
 // Returning around the same obstacle restores a legitimate melee path.
 await walk(1,0,4);await walk(0,-1,3);await walk(-1,0,4);
 assert.equal((await room.attack(A,B)).health,495);
});

test('fixed authored camp fixture isolates checkpoints and constrains server movement',async()=>{
 const {storage,create,at}=fixture();let now=40000;
 const synthetic=create();await joinTwo(synthetic);
 assert.equal((await synthetic.attack(A,B)).health,495);
 const make=()=>createJarrellPrivateCombatFixture({storage,clock:()=>now});
 assert.throws(()=>createJarrellPrivateCombatFixture({storage,roomId:'test-room'}));
 assert.throws(()=>createJarrellPrivateCombatFixture({storage,spawn:{x:0,z:0}}));
 const room=make();await joinTwo(room);
 const initial=(await room.readSnapshot(B)).snapshot;
 assert.equal(initial.roomId,JARRELL_PRIVATE_COMBAT_FIXTURE.roomId);
 assert.equal(initial.health,500);assert.equal(initial.position.x,-200);assert.equal(initial.position.z,-170);
 assert.equal(room.reviewedForProduction,false);
 for(let i=0;i<20;i++){
  assert.ok((await room.input(B,{x:1,z:0,sprint:true,sequence:i})).ok);
  now+=100;assert.ok((await room.tick()).ok);
 }
 const moved=(await room.readSnapshot(B)).snapshot;
 assert.ok(moved.position.x>-195&&moved.position.x<=-180.4+1e-6);
 assert.ok((await room.disconnect(B)).ok);
 const restarted=make();
 const rejoined=await restarted.join({sessionId:C,accountId:Y});
 assert.ok(rejoined.ok);assert.deepEqual(rejoined.snapshot.position,moved.position);
 assert.equal(rejoined.snapshot.health,500);
 assert.equal((await synthetic.readSnapshot(B)).snapshot.health,495);
});

test('stale room cannot publish HP or position after competing instance advances durable revision',async()=>{
 const {create}=fixture(),first=create();await joinTwo(first);
 const second=create();await joinTwo(second);
 assert.equal((await second.attack(A,B)).health,495);
 assert.deepEqual(await first.readSnapshot(B),{ok:false,reason:'room-quarantined'});
 assert.deepEqual(await first.readSnapshot(A),{ok:false,reason:'room-quarantined'});
 assert.deepEqual(await first.attack(A,B),{ok:false,reason:'room-quarantined'});
 assert.equal((await second.readSnapshot(B)).snapshot.health,495);
});
test('durable read failure quarantines private room and restart preserves committed snapshot',async()=>{
 const {create,storage}=fixture(),room=create();await joinTwo(room);
 assert.equal((await room.attack(A,B)).health,495);
 storage.failReads(true);
 assert.deepEqual(await room.readSnapshot(B),{ok:false,reason:'room-quarantined'});
 storage.failReads(false);
 assert.deepEqual(await room.readSnapshot(B),{ok:false,reason:'room-quarantined'});
 const fresh=create();await joinTwo(fresh);
 assert.equal((await fresh.readSnapshot(B)).snapshot.health,495);
});

test('opt-in room fence invalidates old runtime even for disjoint accounts',async()=>{
 const {create}=fixture(),first=create(null,false,true),second=create(null,false,true);
 assert.ok((await first.join({sessionId:A,accountId:X})).ok);
 assert.ok((await second.join({sessionId:B,accountId:Y})).ok);
 assert.deepEqual(await first.readSnapshot(A),{ok:false,reason:'room-quarantined'});
 assert.deepEqual(await first.tick(),{ok:false,reason:'room-quarantined'});
 assert.ok((await second.readSnapshot(B)).ok);
});
test('opt-in room fence preserves committed health on trusted restart',async()=>{
 const {create}=fixture(),first=create(null,false,true);
 await joinTwo(first);
 assert.equal((await first.attack(A,B)).health,495);
 const second=create(null,false,true);
 await joinTwo(second);
 assert.equal((await second.readSnapshot(B)).snapshot.health,495);
 assert.equal((await first.attack(A,B)).reason,'room-quarantined');
});

test('unfenced runtime cannot bypass an established room epoch',async()=>{
 const {create}=fixture(),legacy=create(),fenced=create(null,false,true);
 await joinTwo(legacy);
 assert.ok((await fenced.join({sessionId:C,accountId:X})).ok);
 assert.equal((await legacy.attack(A,B)).reason,'room-quarantined');
 assert.equal((await create().join({sessionId:B,accountId:Y})).reason,'room-quarantined');
 assert.equal((await fenced.readSnapshot(C)).snapshot.health,500);
});

test('trusted expected room epoch prevents a delayed runtime from evicting the winner',async()=>{
 const {create}=fixture(),first=create(null,false,true,0);
 assert.ok((await first.join({sessionId:A,accountId:X})).ok);
 const winner=create(null,false,true,1),delayed=create(null,false,true,1);
 assert.ok((await winner.join({sessionId:B,accountId:Y})).ok);
 assert.equal((await delayed.join({sessionId:C,accountId:X})).reason,'room-quarantined');
 assert.ok((await winner.readSnapshot(B)).ok);
 assert.equal((await first.readSnapshot(A)).reason,'room-quarantined');
});

test('fenced snapshot combines epoch and checkpoint revision in one transaction',async()=>{
 const {create,storage}=fixture(),room=create(null,false,true,0);
 await joinTwo(room);
 const before=storage.transactionCount();
 assert.ok((await room.readSnapshot(A)).ok);
 assert.equal(storage.transactionCount()-before,1);
 const next=create(null,false,true,1);
 assert.ok((await next.join({sessionId:C,accountId:Y})).ok);
 const staleBefore=storage.transactionCount();
 assert.equal((await room.readSnapshot(A)).reason,'room-quarantined');
 assert.equal(storage.transactionCount()-staleBefore,1);
});
test('fenced unknown-session snapshot still detects lost room authority',async()=>{
 const {create}=fixture(),room=create(null,false,true,0);
 await joinTwo(room);
 assert.equal((await room.readSnapshot(C)).reason,'unknown-session');
 const next=create(null,false,true,1);
 assert.ok((await next.join({sessionId:C,accountId:Y})).ok);
 assert.equal((await room.readSnapshot(C)).reason,'room-quarantined');
});

test('fenced idle ticks skip unchanged rows and persist moving player for restart',async()=>{
 const {create,storage,at}=fixture(),room=create(null,false,true,0);
 await joinTwo(room);
 const before=storage.writeCount();
 at(40100);assert.ok((await room.tick()).ok);
 assert.equal(storage.writeCount(),before);
 assert.ok((await room.input(B,{x:1,z:0,sequence:0,sprint:true})).ok);
 at(40200);assert.ok((await room.tick()).ok);
 assert.equal(storage.writeCount(),before+1);
 const moved=(await room.readSnapshot(B)).snapshot;
 assert.ok(moved.position.x>200);
 const fresh=create(null,false,true,1);
 await joinTwo(fresh);
 assert.deepEqual((await fresh.readSnapshot(B)).snapshot.position,moved.position);
 assert.equal((await fresh.readSnapshot(B)).snapshot.stamina,moved.stamina);
 assert.equal((await room.tick()).reason,'room-quarantined');
});

test('fenced idle optimization preserves durable death and exactly one respawn after restart',async()=>{
 const {create,at,storage}=fixture(),room=create(null,false,true,0);
 await joinTwo(room);
 for(let i=0;i<100;i++){
  at(40000+i*950);
  assert.ok((await room.tick()).ok);
  assert.equal((await room.attack(A,B)).health,500-5*(i+1));
 }
 const deadline=40000+99*950+5000;
 const down=(await room.readSnapshot(B)).snapshot;
 assert.equal(down.downed,true);
 assert.equal(down.respawnAtMs,deadline);
 at(deadline-1);
 const idleWrites=storage.writeCount();
 assert.deepEqual((await room.tick()).respawned,[]);
 assert.equal(storage.writeCount(),idleWrites);
 const restarted=create(null,false,true,1);
 await joinTwo(restarted);
 assert.equal((await restarted.readSnapshot(B)).snapshot.health,0);
 at(deadline);
 const before=storage.writeCount();
 assert.deepEqual((await restarted.tick()).respawned,[B]);
 assert.equal(storage.writeCount(),before+1);
 assert.deepEqual((await restarted.tick()).respawned,[]);
 assert.equal(storage.writeCount(),before+1);
 const recovered=create(null,false,true,2);
 await joinTwo(recovered);
 const alive=(await recovered.readSnapshot(B)).snapshot;
 assert.equal(alive.health,500);
 assert.equal(alive.downed,false);
 assert.equal(alive.respawnAtMs,null);
});

test('fenced registered wear and HP remain atomic with idle tick write suppression',async()=>{
 const proof={roomId:'preview-personal-storage-fixture',sessionId:A,accountId:X,
  stackId:'registered_baseball_bat',revision:1,approved:true,resultDurability:0};
 const f=await registeredWeaponFixture({durability:1,resolveCombatWear:()=>proof});
 const room=f.create(f.registered,true,true,0);
 await joinTwo(room);
 const before=f.storage.writeCount();
 f.at(40100);
 assert.ok((await room.tick()).ok);
 assert.equal(f.storage.writeCount(),before);
 assert.equal((await room.attack(A,B)).health,416.75);
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,0);
 const committed=f.storage.writeCount();
 f.at(40200);
 assert.ok((await room.tick()).ok);
 assert.equal(f.storage.writeCount(),committed);
 const restarted=f.create(f.registered,true,true,1);
 await joinTwo(restarted);
 assert.equal((await restarted.readSnapshot(B)).snapshot.health,416.75);
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,0);
 assert.equal((await restarted.attack(A,B)).reason,'unverified-weapon-damage');
});

test('fenced denied wear rolls back combat and item state even after optimized ticks',async()=>{
 const proof={roomId:'preview-personal-storage-fixture',sessionId:A,accountId:X,
  stackId:'registered_baseball_bat',revision:1,approved:false,resultDurability:0};
 const f=await registeredWeaponFixture({durability:1,resolveCombatWear:()=>proof});
 const room=f.create(f.registered,true,true,0);
 await joinTwo(room);
 f.at(40100);assert.ok((await room.tick()).ok);
 assert.equal((await room.attack(A,B)).reason,'room-quarantined');
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,1);
 const recovered=f.create(f.registered,true,true,1);
 await joinTwo(recovered);
 assert.equal((await recovered.readSnapshot(B)).snapshot.health,500);
 proof.approved=true;
 assert.equal((await recovered.attack(A,B)).health,416.75);
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,0);
});

test('opt-in registered target authority denies missing enrollment without mutating HP',async()=>{
 const f=await registeredWeaponFixture(),room=f.create(f.registered,false,true,0,true);
 await joinTwo(room);
 assert.equal((await room.attack(A,B)).reason,'unverified-combat-target');
 assert.equal((await room.readSnapshot(B)).snapshot.health,500);
 assert.ok((await f.registered.initialize('initialize_registered_target')).ok);
 assert.equal((await room.attack(A,B)).health,416.75);
});
test('registered target revocation during hit writes rolls back HP and weapon wear',async()=>{
 const proof={roomId:'preview-personal-storage-fixture',sessionId:A,accountId:X,
  stackId:'registered_baseball_bat',revision:1,approved:true,resultDurability:0};
 const f=await registeredWeaponFixture({durability:1,resolveCombatWear:()=>proof,enrollTarget:true});
 const room=f.create(f.registered,true,true,0,true);
 await joinTwo(room);
 const gate=f.storage.holdWrite(),hit=room.attack(A,B);
 await gate.entered;f.owners.delete(B);gate.release();
 assert.equal((await hit).reason,'room-quarantined');
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,1);
 f.owners.set(B,Y);
 const recovered=f.create(f.registered,true,true,1,true);
 await joinTwo(recovered);
 assert.equal((await recovered.readSnapshot(B)).snapshot.health,500);
 assert.equal((await recovered.attack(A,B)).health,416.75);
 assert.equal((await f.registered.inspect(A)).backpack.stacks[0].durability,0);
});


test('opt-in inventory admission accepts a registered live account across reconnect and takeover',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const room=f.create(f.registered,false,true,0,true,true);
 await joinTwo(room);
 assert.ok((await room.attack(A,B)).ok);
 assert.ok((await room.disconnect(B)).ok);
 f.owners.delete(B);f.owners.set(C,Y);
 assert.equal((await room.join({sessionId:C,accountId:Y})).snapshot.health,416.75);
 const fresh=f.create(f.registered,false,true,1,true,true);
 assert.equal((await fresh.join({sessionId:C,accountId:Y})).snapshot.health,416.75);
 assert.equal((await room.readSnapshot(C)).reason,'room-quarantined');
});

test('inventory admission rejects missing ownership and mismatched death state',async()=>{
 const f=await registeredWeaponFixture();
 const missing=f.create(f.registered,false,false,undefined,false,true);
 assert.equal((await missing.join({sessionId:B,accountId:Y})).reason,'room-quarantined');
 const inconsistent={...f.registered,lifecycleSnapshotInTransaction:async()=>({accountId:X,revision:1,deathId:'death_mismatch_0001',deathAtMs:40000})};
 const room=f.create(inconsistent,false,false,undefined,false,true);
 assert.equal((await room.join({sessionId:A,accountId:X})).reason,'room-quarantined');
 const recovered=f.create(f.registered,false,false,undefined,false,true);
 assert.equal((await recovered.join({sessionId:A,accountId:X})).snapshot.health,500);
});

test('inventory admission rechecks ownership during checkpoint write and rolls back',async()=>{
 const f=await registeredWeaponFixture();
 const room=f.create(f.registered,false,false,undefined,false,true);
 const gate=f.storage.holdWrite(),join=room.join({sessionId:A,accountId:X});
 await gate.entered;f.owners.delete(A);gate.release();
 assert.equal((await join).reason,'room-quarantined');
 f.owners.set(A,X);
 const fresh=f.create(f.registered,false,false,undefined,false,true);
 assert.equal((await fresh.join({sessionId:A,accountId:X})).snapshot.health,500);
});

test('inventory admission rejects downed HP with an alive inventory after takeover',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const first=f.create(null,false,true,0);
 await joinTwo(first);
 for(let i=0;i<100;i++){
  f.at(40000+i*950);
  assert.ok((await first.tick()).ok);
  assert.equal((await first.attack(A,B)).health,500-5*(i+1));
 }
 const fresh=f.create(f.registered,false,true,1,true,true);
 assert.equal((await fresh.join({sessionId:B,accountId:Y})).reason,'room-quarantined');
 assert.equal((await first.readSnapshot(B)).reason,'room-quarantined');
});


test('downed HP admission requires the same durable inventory death timestamp',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const first=f.create(null,false,true,0);
 await joinTwo(first);
 for(let i=0;i<100;i++){
  f.at(40000+i*950);
  assert.ok((await first.tick()).ok);
  assert.equal((await first.attack(A,B)).health,500-5*(i+1));
 }
 const downedAt=40000+99*950;
 const projection=deathAtMs=>({...f.registered,lifecycleSnapshotInTransaction:async()=>({
  accountId:Y,revision:1,deathId:'death_fixture_target_001',deathAtMs
 })});
 const wrong=f.create(projection(downedAt-1),false,true,1,true,true);
 assert.equal((await wrong.join({sessionId:B,accountId:Y})).reason,'room-quarantined');
 const missing=f.create(projection(undefined),false,true,2,true,true);
 assert.equal((await missing.join({sessionId:B,accountId:Y})).reason,'room-quarantined');
 const matching=f.create(projection(downedAt),false,true,3,true,true);
 const result=await matching.join({sessionId:B,accountId:Y});
 assert.equal(result.ok,true);
 assert.equal(result.snapshot.health,0);
 assert.equal(result.snapshot.respawnAtMs,downedAt+5000);
});


test('protected snapshot reads reject changed registered ownership and keep one transaction',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const room=f.create(f.registered,false,true,0,true,true);
 await joinTwo(room);
 assert.ok((await room.attack(A,B)).ok);
 const before=f.storage.transactionCount();
 assert.equal((await room.readSnapshot(B)).snapshot.health,416.75);
 assert.equal(f.storage.transactionCount()-before,1);
 f.owners.delete(B);
 assert.equal((await room.readSnapshot(B)).reason,'room-quarantined');
 assert.equal((await room.readSnapshot(A)).reason,'room-quarantined');
 f.owners.set(B,Y);
 const fresh=f.create(f.registered,false,true,1,true,true);
 assert.equal((await fresh.join({sessionId:B,accountId:Y})).snapshot.health,416.75);
});

test('protected snapshot denies a newly inconsistent inventory death state',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 let changed=false;
 const projected={...f.registered,lifecycleSnapshotInTransaction:async(tx,session)=>{
  if(changed&&session===B)return {accountId:Y,revision:1,deathId:'death_fixture_target_001',deathAtMs:40000};
  return f.registered.lifecycleSnapshotInTransaction(tx,session);
 }};
 const room=f.create(projected,false,true,0,true,true);
 await joinTwo(room);
 changed=true;
 assert.equal((await room.readSnapshot(B)).reason,'room-quarantined');
});


test('protected lethal hit rolls back HP until atomic inventory death is wired',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const room=f.create(f.registered,false,true,0,true,true);
 await joinTwo(room);
 for(let i=0;i<6;i++){
  f.at(40000+i*950);
  assert.ok((await room.tick()).ok);
  assert.equal((await room.attack(A,B)).health,500-83.25*(i+1));
 }
 f.at(40000+6*950);
 assert.ok((await room.tick()).ok);
 assert.equal((await room.attack(A,B)).reason,'room-quarantined');
 assert.equal((await f.registered.inspect(B)).revision,0);
 const fresh=f.create(f.registered,false,true,1,true,true);
 assert.equal((await fresh.join({sessionId:B,accountId:Y})).snapshot.health,.5);
});

test('protected respawn rolls back HP while durable inventory is still dead',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const first=f.create(null,false,true,0);
 await joinTwo(first);
 for(let i=0;i<100;i++){
  f.at(40000+i*950);
  assert.ok((await first.tick()).ok);
  assert.equal((await first.attack(A,B)).health,500-5*(i+1));
 }
 const downedAt=40000+99*950;
 const projected={...f.registered,lifecycleSnapshotInTransaction:async()=>({
  accountId:Y,revision:1,deathId:'death_fixture_target_001',deathAtMs:downedAt
 })};
 const room=f.create(projected,false,true,1,true,true);
 assert.equal((await room.join({sessionId:B,accountId:Y})).snapshot.health,0);
 f.at(downedAt+5000);
 assert.equal((await room.tick()).reason,'room-quarantined');
 const fresh=f.create(projected,false,true,2,true,true);
 assert.equal((await fresh.join({sessionId:B,accountId:Y})).snapshot.health,0);
});


test('bound downed identity rejects same-timestamp replacement on read and takeover',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const first=f.create(null,false,true,0);
 await joinTwo(first);
 for(let i=0;i<100;i++){
  f.at(40000+i*950);
  assert.ok((await first.tick()).ok);
  assert.equal((await first.attack(A,B)).health,500-5*(i+1));
 }
 const downedAt=40000+99*950,original='death_fixture_target_001';
 let deathId=original;
 const projection={...f.registered,lifecycleSnapshotInTransaction:async()=>({
  accountId:Y,revision:1,deathId,deathAtMs:downedAt
 })};
 const bound=f.create(projection,false,true,1,true,true);
 assert.equal((await bound.join({sessionId:B,accountId:Y})).snapshot.health,0);
 assert.equal((await bound.readSnapshot(B)).snapshot.health,0);
 deathId='death_fixture_target_002';
 assert.equal((await bound.readSnapshot(B)).reason,'room-quarantined');
 const substituted=f.create(projection,false,true,2,true,true);
 assert.equal((await substituted.join({sessionId:B,accountId:Y})).reason,'room-quarantined');
 deathId=original;
 const recovered=f.create(projection,false,true,3,true,true);
 assert.equal((await recovered.join({sessionId:B,accountId:Y})).snapshot.health,0);
});


test('opt-in atomic respawn commits actual inventory unlock and HP restoration once after takeover',async()=>{
 const deathId='death_atomic_respawn_001',downedAt=40000+99*950;
 let approved=false;
 const f=await registeredWeaponFixture({enrollTarget:true,
  resolveDeath:id=>({roomId:'preview-personal-storage-fixture',deathId:id,accountId:Y,
   actorType:'player',registered:true,verified:true,cause:'pvp',position:{x:200,y:0,z:20},atMs:downedAt,selectedStackIds:[]}),
  resolveRespawn:id=>({roomId:'preview-personal-storage-fixture',deathId:id,accountId:Y,verified:approved})
 });
 const first=f.create(null,false,true,0);
 await joinTwo(first);
 for(let i=0;i<100;i++){
  f.at(40000+i*950);
  assert.ok((await first.tick()).ok);
  assert.equal((await first.attack(A,B)).health,500-5*(i+1));
 }
 assert.ok((await f.registered.dropOnDeath(deathId)).ok);
 const downed=f.create(f.registered,false,true,1,true,true,true);
 assert.equal((await downed.join({sessionId:B,accountId:Y})).snapshot.health,0);
 f.at(downedAt+5000);
 assert.equal((await downed.tick()).reason,'room-quarantined');
 const before=await f.storage.transaction(tx=>f.registered.lifecycleSnapshotInTransaction(tx,B));
 assert.equal(before.deathId,deathId);
 approved=true;
 const recovered=f.create(f.registered,false,true,2,true,true,true);
 assert.equal((await recovered.join({sessionId:B,accountId:Y})).snapshot.health,0);
 assert.deepEqual((await recovered.tick()).respawned,[B]);
 assert.equal((await recovered.readSnapshot(B)).snapshot.health,500);
 const after=await f.storage.transaction(tx=>f.registered.lifecycleSnapshotInTransaction(tx,B));
 assert.equal(after.deathId,null);
 assert.equal(after.revision,before.revision+1);
 assert.deepEqual((await recovered.tick()).respawned,[]);
 assert.equal((await f.registered.inspect(B)).revision,after.revision);
 const final=f.create(f.registered,false,true,3,true,true,true);
 assert.equal((await final.join({sessionId:B,accountId:Y})).snapshot.health,500);
 assert.deepEqual((await final.tick()).respawned,[]);
 assert.equal((await f.registered.inspect(B)).revision,after.revision);
});


test('atomic lethal damage commits actual inventory drop and bound death ID, then respawns once',async()=>{
 const targetItem={id:'target_carried_bat_001',item:'baseball-bat',quantity:1};
 let approveDeath=false,approvedDeathId=null,approveRespawn=false,claimPosition={x:200,y:0,z:20},claimPath=false,claimTimeOffset=0;
 const f=await registeredWeaponFixture({enrollTarget:true,targetBackpack:[targetItem],
  resolveDeath:(id,room,context)=>{
   if(!approveDeath||!context||context.accountId!==Y)return null;
   return {roomId:room,deathId:id,accountId:Y,actorType:'player',registered:true,verified:true,
    ...context.transition,selectedStackIds:[targetItem.id]};
  },
  resolveRespawn:(id,room)=>({roomId:room,deathId:id,accountId:Y,verified:approveRespawn&&id===approvedDeathId}),
  resolveDeathClaim:(session,intentId,room)=>({roomId:room,serverId:session,accountId:session===A?X:Y,deathId:approvedDeathId,intentId,revision:1,position:claimPosition,health:500,safeMovement:true,observedAtMs:f.clock()+claimTimeOffset}),
  clearDeathLootPath:()=>claimPath
 });
 const room=f.create(f.registered,false,true,0,true,true,true,true,true);
 await joinTwo(room);
 for(let i=0;i<6;i++){
  f.at(40000+i*950);
  assert.ok((await room.tick()).ok);
  assert.equal((await room.attack(A,B)).health,500-83.25*(i+1));
 }
 const deathAt=40000+6*950;
 f.at(deathAt);
 assert.ok((await room.tick()).ok);
 assert.equal((await room.attack(A,B)).reason,'room-quarantined');
 assert.deepEqual((await f.registered.inspect(B)).backpack.stacks,[targetItem]);
 assert.equal((await f.registered.inspect(B)).revision,0);
 const fresh=f.create(f.registered,false,true,1,true,true,true,true,true);
 await joinTwo(fresh);
 assert.equal((await fresh.readSnapshot(B)).snapshot.health,.5);
 approveDeath=true;
 const killed=await fresh.attack(A,B);
 assert.equal(killed.ok,true);assert.equal(killed.downed,true);
 const dead=await f.storage.transaction(tx=>f.registered.lifecycleSnapshotInTransaction(tx,B));
 assert.match(dead.deathId,/^death_[0-9a-f-]{36}$/);
 assert.equal(dead.deathAtMs,deathAt);
 assert.equal(dead.revision,1);
 assert.deepEqual((await f.registered.inspect(B)).backpack.stacks,[]);
 assert.equal((await fresh.readSnapshot(B)).snapshot.health,0);
 assert.equal((await fresh.attack(A,B)).ok,false);
 approvedDeathId=dead.deathId;
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'blocked_claim_001',1)).reason,'death-loot-claim-denied');
 claimPath=true;
 assert.equal((await fresh.claimDeathLoot(B,dead.deathId,'dead_claim_denied_01',1)).reason,'inactive-fighter');
 claimPosition={x:219,y:0,z:20};
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'distant_claim_001',1)).reason,'death-loot-claim-denied');
 claimPosition={x:200.1,y:0,z:20};
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'forged_near_claim_001',1)).reason,'death-loot-claim-denied');
 claimPosition={x:200,y:0,z:20};
 claimTimeOffset=-1;
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'forged_time_claim_001',1)).reason,'death-loot-claim-denied');
 claimTimeOffset=0;
 f.at(deathAt+1001);
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'stale_position_claim_001',1)).reason,'loot-claim-position-unverified');
 assert.ok((await fresh.tick()).ok);
 const claims=await Promise.all([
  fresh.claimDeathLoot(A,dead.deathId,'atomic_claim_first_001',1),
  fresh.claimDeathLoot(A,dead.deathId,'atomic_claim_second_001',1)
 ]);
 assert.equal(claims.filter(r=>r.ok).length,1);
 const winner=await f.registered.inspect(A);
 assert.equal(winner.revision,2);
 assert.equal(winner.backpack.stacks.filter(stack=>stack.id===targetItem.id).length,1);
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'atomic_claim_replay_001',2)).ok,false);
 assert.deepEqual((await f.registered.inspect(B)).backpack.stacks,[]);
 approveRespawn=true;
 const takeover=f.create(f.registered,false,true,2,true,true,true,true,true);
 assert.equal((await takeover.join({sessionId:B,accountId:Y})).snapshot.health,0);
 assert.equal((await fresh.claimDeathLoot(A,dead.deathId,'stale_room_claim_001',2)).reason,'room-quarantined');
 f.at(deathAt+5000);
 assert.deepEqual((await takeover.tick()).respawned,[B]);
 assert.equal((await takeover.readSnapshot(B)).snapshot.health,500);
 assert.equal((await f.registered.inspect(B)).revision,2);
 assert.deepEqual((await takeover.tick()).respawned,[]);
 assert.equal((await f.registered.inspect(B)).revision,2);
 assert.equal((await f.registered.inspect(A)).backpack.stacks.filter(stack=>stack.id===targetItem.id).length,1);
});


test('protected fenced idle ticks avoid writes but still quarantine on inventory ownership revocation',async()=>{
 const f=await registeredWeaponFixture({enrollTarget:true});
 const room=f.create(f.registered,false,true,0,true,true,true,true,true);
 await joinTwo(room);
 const before=f.storage.writeCount();
 for(let i=1;i<=10;i++){
  f.at(40000+i*100);
  assert.ok((await room.tick()).ok);
 }
 assert.equal(f.storage.writeCount(),before);
 f.owners.delete(B);
 f.at(41100);
 assert.equal((await room.tick()).reason,'room-quarantined');
 assert.equal(f.storage.writeCount(),before);
 f.owners.set(B,Y);
 const recovered=f.create(f.registered,false,true,1,true,true,true,true,true);
 await joinTwo(recovered);
 assert.equal((await recovered.readSnapshot(B)).snapshot.health,500);
});


test('32 registered accounts retain selective movement writes, idle suppression and fenced takeover isolation',async()=>{
 const f=fixture(),owners=new Map(),players=Array.from({length:33},(_,i)=>({
  sessionId:'capacity_session_'+String(i).padStart(4,'0'),
  accountId:'capacity_account_'+String(i).padStart(4,'0')
 }));
 const byIntent=new Map(players.map((p,i)=>['capacity_seed_'+String(i).padStart(4,'0'),p.accountId]));
 const privateRoom='preview-personal-storage-fixture';
 const registered=createPrivatePersonalStorage({roomId:privateRoom,storage:f.storage,clock:f.clock,
  resolveOwner:sessionId=>({roomId:privateRoom,sessionId,accountId:owners.get(sessionId),registered:true,actorType:'player'}),
  resolveTransfer:()=>null,resolveItem:()=>null,
  resolveSeed:intent=>({intent,roomId:privateRoom,accountId:byIntent.get(intent),verified:true,backpack:[]})
 });
 for(let i=0;i<players.length;i++){
  const p=players[i];owners.set(p.sessionId,p.accountId);
  assert.ok((await registered.initialize('capacity_seed_'+String(i).padStart(4,'0'))).ok);
 }
 const room=f.create(registered,false,true,0,true,true);
 const results=await Promise.all(players.map(p=>room.join(p)));
 assert.equal(results.filter(r=>r.ok).length,32);
 assert.equal(results[32].reason,'room-capacity');
 const before=f.storage.writeCount(),transactions=f.storage.transactionCount();
 for(let i=1;i<=20;i++){
  f.at(40000+i*100);
  assert.ok((await room.tick()).ok);
 }
 assert.equal(f.storage.writeCount(),before);
 assert.equal(f.storage.transactionCount()-transactions,40);
 // Half of the room moves; the other half remains idle. Only changed
 // durable rows should advance. Then stop movement and verify no idle puts.
 const moving=players.slice(0,16);
 const movementStart=f.storage.writeCount();
 assert.ok((await Promise.all(moving.map(p=>room.input(p.sessionId,{x:1,z:0,sequence:0})))).every(r=>r.ok));
 f.at(42100);
 assert.ok((await room.tick()).ok);
 assert.equal(f.storage.writeCount()-movementStart,16);
 const moved=await Promise.all(players.slice(0,32).map(p=>room.readSnapshot(p.sessionId)));
 assert.ok(moved.slice(0,16).every(r=>r.ok&&r.snapshot.position.x>200));
 assert.ok(moved.slice(16).every(r=>r.ok&&r.snapshot.position.x===200));
 assert.ok((await Promise.all(moving.map(p=>room.input(p.sessionId,{x:0,z:0,sequence:1})))).every(r=>r.ok));
 const stopped=f.storage.writeCount();
 f.at(42200);
 assert.ok((await room.tick()).ok);
 assert.equal(f.storage.writeCount(),stopped);
 const snapshots=await Promise.all(players.slice(0,32).map(p=>room.readSnapshot(p.sessionId)));
 assert.ok(snapshots.every(r=>r.ok&&r.snapshot.health===500));
 const next=f.create(registered,false,true,1,true,true);
 assert.ok((await next.join(players[0])).ok);
 assert.equal((await room.tick()).reason,'room-quarantined');
 assert.equal((await room.readSnapshot(players[1].sessionId)).reason,'room-quarantined');
 assert.equal((await next.readSnapshot(players[0].sessionId)).snapshot.health,500);
});

test('shared account fence serializes admission, transfer and stale release across rooms',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),left=createCrossRoomAccountFence({storage}),right=createCrossRoomAccountFence({storage});
 const a={roomId:'left',sessionId:A,roomEpoch:1},b={roomId:'right',sessionId:B,roomEpoch:1};
 const attempts=await Promise.all([left.acquire(X,a),right.acquire(X,b)]);
 assert.equal(attempts.filter(r=>r.ok).length,1);
 assert.equal(attempts.filter(r=>r.reason==='ownership-conflict').length,1);
 const first=attempts.find(r=>r.ok).grant,next=first.roomId==='left'?b:a;
 const transferred=await right.transfer(first,next);
 assert.ok(transferred.ok);
 assert.equal(transferred.grant.generation,first.generation+1);
 assert.equal(await storage.transaction(tx=>left.checkInTransaction(tx,first)),false);
 assert.equal(await storage.transaction(tx=>right.checkInTransaction(tx,transferred.grant)),true);
 assert.equal((await left.release(first)).reason,'ownership-conflict');
 assert.equal((await left.transfer(first,next)).ok,false);
 assert.ok((await right.release(transferred.grant)).ok);
 const again=await left.acquire(X,a);
 assert.ok(again.ok);
 assert.equal(again.grant.generation,transferred.grant.generation+2);
 assert.equal(await storage.transaction(tx=>left.checkInTransaction(tx,first)),false);
 assert.equal(await storage.transaction(tx=>left.checkInTransaction(tx,again.grant)),true);
 assert.equal((await right.acquire(Y,b)).ok,true);
 assert.equal(left.reviewedForProduction,false);
});
test('account fencing rejects malformed or unavailable authority without granting ownership',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const owner={roomId:'left',sessionId:A,roomEpoch:1};
 assert.equal((await fence.acquire(X,{...owner,roomEpoch:0})).reason,'invalid-owner');
 storage.failReads(true);
 assert.equal((await fence.acquire(X,owner)).reason,'storage-unavailable');
 storage.failReads(false);
 storage.failWrites(true);
 assert.equal((await fence.acquire(Y,owner)).reason,'storage-unavailable');
 storage.failWrites(false);
 const held=await fence.acquire(Y,owner);
 assert.ok(held.ok);
 assert.equal(held.grant.generation,1);
 await storage.transaction(tx=>tx.put('game:account-fence:v1:'+X,{version:1,accountId:X,generation:0,owner:null}));
 assert.equal((await fence.acquire(X,owner)).reason,'storage-unavailable');
});

test('opt-in room admission binds trusted grants to account, session, room and epoch',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const collision=createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]});
 const options={roomId,storage,collision,clock:()=>40000,spawn:{x:200,z:20},sampleWalkableGround:()=>0,
  roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true};
 assert.throws(()=>createTransactionalRoomPrototype({...options,roomFencing:false}));
 assert.throws(()=>createTransactionalRoomPrototype({...options,expectedRoomEpoch:undefined}));
 const room=createTransactionalRoomPrototype(options);
 const a=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 const b=(await fence.acquire(Y,{roomId,sessionId:B,roomEpoch:1})).grant;
 for(const accountGrant of [undefined,{...a,accountId:Y},{...a,sessionId:B},{...a,roomId:'other'},{...a,roomEpoch:2},{...a,generation:a.generation+1}]){
  assert.equal((await room.join({sessionId:A,accountId:X,accountGrant})).reason,'invalid-account-grant');
 }
 assert.ok((await room.join({sessionId:A,accountId:X,accountGrant:a})).ok);
 assert.ok((await room.join({sessionId:B,accountId:Y,accountGrant:b})).ok);
 assert.ok((await room.readSnapshot(A)).ok);
 assert.ok((await room.input(A,{x:0,z:0,sequence:0})).ok);
 assert.ok((await room.tick()).ok);
 assert.ok((await room.disconnect(B)).ok);
 // Disconnect never releases a grant implicitly; an external trusted
 // coordinator must resolve ownership and durable state transfer.
 assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,b)),true);
 assert.ok((await fence.transfer(a,{roomId:'other',sessionId:A,roomEpoch:1})).ok);
 assert.equal((await room.input(A,{x:1,z:0,sequence:1})).reason,'room-quarantined');
 assert.equal((await room.readSnapshot(A)).reason,'room-quarantined');
});
test('opt-in room tick quarantines stale account ownership without writing checkpoints',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const collision=createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]});
 let now=40000;
 const room=createTransactionalRoomPrototype({roomId,storage,collision,clock:()=>now,spawn:{x:200,z:20},
  sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true});
 const a=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 const b=(await fence.acquire(Y,{roomId,sessionId:B,roomEpoch:1})).grant;
 assert.ok((await room.join({sessionId:A,accountId:X,accountGrant:a})).ok);
 assert.ok((await room.join({sessionId:B,accountId:Y,accountGrant:b})).ok);
 assert.ok((await room.input(A,{x:1,z:0,sequence:0})).ok);
 assert.ok((await fence.release(b)).ok);
 const before=storage.writeCount();
 now+=100;
 assert.equal((await room.tick()).reason,'room-quarantined');
 assert.equal(storage.writeCount(),before);
 assert.equal((await room.readSnapshot(A)).reason,'room-quarantined');
});

test('same-room crash recovery revokes old grant and restores durable checkpoint at successor epoch',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const collision=createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]});
 let now=40000;
 const options={roomId,storage,collision,clock:()=>now,spawn:{x:200,z:20},sampleWalkableGround:()=>0,
  roomFencing:true,requireAccountFence:true};
 const old=createTransactionalRoomPrototype({...options,expectedRoomEpoch:0});
 const owner={roomId,sessionId:A,roomEpoch:1};
 const a=(await fence.acquire(X,owner)).grant;
 const next={roomId,sessionId:C,roomEpoch:2};
 assert.equal((await fence.recoverSameRoom(a,next)).reason,'room-epoch-conflict');
 assert.ok((await old.join({sessionId:A,accountId:X,accountGrant:a})).ok);
 assert.ok((await old.input(A,{x:1,z:0,sequence:0})).ok);
 now+=100;
 assert.ok((await old.tick()).ok);
 const saved=(await old.readSnapshot(A)).snapshot;
 assert.ok(saved.position.x>200);
 for(const invalid of [{...next,roomId:'other'},{...next,roomEpoch:1},{...next,roomEpoch:3}]){
  assert.equal((await fence.recoverSameRoom(a,invalid)).reason,'invalid-recovery');
 }
 const competing=await Promise.all([fence.recoverSameRoom(a,next),fence.recoverSameRoom(a,{...next,sessionId:B})]);
 assert.equal(competing.filter(r=>r.ok).length,1);
 assert.equal(competing.filter(r=>r.reason==='ownership-conflict').length,1);
 const recovered=competing.find(r=>r.ok).grant;
 assert.equal(recovered.generation,a.generation+1);
 assert.equal((await old.readSnapshot(A)).reason,'room-quarantined');
 const fresh=createTransactionalRoomPrototype({...options,expectedRoomEpoch:1});
 const joined=await fresh.join({sessionId:recovered.sessionId,accountId:X,accountGrant:recovered});
 assert.ok(joined.ok);
 assert.deepEqual(joined.snapshot.position,saved.position);
 assert.equal(joined.snapshot.health,saved.health);
 assert.equal((await fence.release(a)).reason,'ownership-conflict');
 assert.equal((await fresh.readSnapshot(recovered.sessionId)).ok,true);
});
test('same-room recovery accepts current successor epoch but rejects skipped epoch and failed writes',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>40000});
 assert.ok((await store.acquireFence(0)).ok);
 const a=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 const b=(await fence.acquire(Y,{roomId,sessionId:B,roomEpoch:1})).grant;
 assert.ok((await store.acquireFence(1)).ok);
 storage.failWrites(true);
 const next={roomId,sessionId:C,roomEpoch:2};
 assert.equal((await fence.recoverSameRoom(b,next)).reason,'storage-unavailable');
 storage.failWrites(false);
 assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,b)),true);
 assert.ok((await fence.recoverSameRoom(b,next)).ok);
 assert.ok((await store.acquireFence(2)).ok);
 assert.equal((await fence.recoverSameRoom(a,next)).reason,'room-epoch-conflict');
});

test('fenced reciprocal handoff readmits into existing room from latest durable checkpoint',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const other='other-room';
 let now=40000;
 const clock=()=>now;
 const make=id=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true});
 const left=make(roomId),right=make(other);
 const leftStore=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const rightStore=createCombatCheckpointStore({storage,roomId:other,clock,requireAccountFence:true});
 const a=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 const b=(await fence.acquire(Y,{roomId:other,sessionId:B,roomEpoch:1})).grant;
 assert.ok((await left.join({sessionId:A,accountId:X,accountGrant:a})).ok);
 assert.ok((await right.join({sessionId:B,accountId:Y,accountGrant:b})).ok);
 assert.ok((await left.disconnect(A)).ok);
 const saved=await leftStore.load(X,1,{accountGrant:a});
 const moved=await leftStore.handoff({accountGrant:a,expectedRevision:saved.revision,
  destination:{roomId:other,roomEpoch:1,sessionId:C},position:{x:200,y:0,z:20},verifyHandoff:async()=>true});
 assert.ok(moved.ok);
 assert.ok((await right.join({sessionId:C,accountId:X,accountGrant:moved.grant})).ok);
 assert.ok((await right.input(C,{x:1,z:0,sequence:0})).ok);
 now+=100;
 assert.ok((await right.tick()).ok);
 const latest=(await right.readSnapshot(C)).snapshot;
 assert.ok(latest.position.x>200);
 assert.ok((await right.disconnect(C)).ok);
 const durable=await rightStore.load(X,1,{accountGrant:moved.grant});
 const returned=await rightStore.handoff({accountGrant:moved.grant,expectedRevision:durable.revision,
  destination:{roomId,roomEpoch:1,sessionId:A},position:latest.position,
  verifyHandoff:async()=>true,allowReciprocalReturn:true});
 assert.ok(returned.ok);
 assert.ok(returned.revision>saved.revision);
 assert.equal((await left.join({sessionId:A,accountId:X,accountGrant:a})).reason,'invalid-account-grant');
 const joined=await left.join({sessionId:A,accountId:X,accountGrant:returned.grant});
 assert.ok(joined.ok);
 assert.deepEqual(joined.snapshot.position,latest.position);
 assert.equal(joined.snapshot.health,latest.health);
 assert.ok((await left.readSnapshot(A)).ok);
 assert.ok((await right.readSnapshot(B)).ok);
 assert.equal((await right.readSnapshot(C)).reason,'unknown-session');
});

test('source room handoff serializes detachment before transfer and requires separate destination admission',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const other='other-room',clock=()=>40000;
 const make=id=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true});
 const left=make(roomId),right=make(other);
 const a=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 const b=(await fence.acquire(Y,{roomId:other,sessionId:B,roomEpoch:1})).grant;
 assert.ok((await left.join({sessionId:A,accountId:X,accountGrant:a})).ok);
 assert.ok((await right.join({sessionId:B,accountId:Y,accountGrant:b})).ok);
 const request={destination:{roomId:other,roomEpoch:1,sessionId:C},position:{x:200,y:0,z:20},verifyHandoff:async()=>true};
 assert.equal((await left.handoffTo(A,{...request,position:{x:NaN,y:0,z:20}})).reason,'invalid-handoff');
 assert.ok((await left.readSnapshot(A)).ok);
 const [moved,replay]=await Promise.all([left.handoffTo(A,request),left.handoffTo(A,request)]);
 assert.ok(moved.ok);assert.equal(moved.sourceDetached,true);assert.equal(moved.destinationAdmissionRequired,true);
 assert.equal(replay.reason,'unknown-session');
 assert.equal((await left.readSnapshot(A)).reason,'unknown-session');
 assert.equal((await left.join({sessionId:A,accountId:X,accountGrant:a})).reason,'invalid-account-grant');
 assert.ok((await right.join({sessionId:C,accountId:X,accountGrant:moved.grant})).ok);
 assert.ok((await right.readSnapshot(B)).ok);
 const returned=await right.handoffTo(C,{destination:{roomId,roomEpoch:1,sessionId:A},
  position:request.position,verifyHandoff:async()=>true,allowReciprocalReturn:true});
 assert.ok(returned.ok);
 assert.ok((await left.join({sessionId:A,accountId:X,accountGrant:returned.grant})).ok);
 assert.ok((await right.readSnapshot(B)).ok);
});
test('denied source handoff leaves detached checkpoint recoverable without automatic replay',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000;
 const left=createTransactionalRoomPrototype({roomId,storage,clock,
  collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true});
 const a=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 const target=createCombatCheckpointStore({storage,roomId:'other-room',clock,requireAccountFence:true});
 assert.ok((await target.acquireFence(0)).ok);
 assert.ok((await left.join({sessionId:A,accountId:X,accountGrant:a})).ok);
 const request={destination:{roomId:'other-room',roomEpoch:1,sessionId:C},position:{x:200,y:0,z:20},verifyHandoff:async()=>false};
 assert.deepEqual(await left.handoffTo(A,request),{ok:false,reason:'handoff-recovery-required',sourceDetached:true});
 assert.equal((await left.readSnapshot(A)).reason,'unknown-session');
 assert.equal((await left.handoffTo(A,request)).reason,'unknown-session');
 const source=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const durable=await source.load(X,1,{accountGrant:a});
 assert.ok(durable.ok);
 assert.ok((await left.join({sessionId:A,accountId:X,accountGrant:a})).ok);
});

test('fenced room reservations share the 32-slot capacity with active admissions',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000;
 const options={roomId,storage,clock,collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true,requireCapacityReservation:true};
 assert.throws(()=>createTransactionalRoomPrototype({...options,requireAccountFence:false}));
 const room=createTransactionalRoomPrototype(options);
 const players=Array.from({length:33},(_,i)=>({accountId:'account_reservation_'+String(i).padStart(4,'0'),sessionId:'session_reservation_'+String(i).padStart(4,'0')}));
 const results=await Promise.all(players.map(p=>room.reserveAdmission(p)));
 assert.equal(results.filter(r=>r.ok).length,32);
 assert.equal(results[32].reason,'room-capacity');
 const first=results[0].reservation,second=results[1].reservation;
 const grant=(await fence.acquire(first.accountId,{roomId,sessionId:first.sessionId,roomEpoch:first.roomEpoch})).grant;
 assert.equal((await room.reserveAdmission(players[0])).reason,'reservation-conflict');
 assert.equal((await room.join({...players[0],accountGrant:grant})).reason,'invalid-reservation');
 assert.equal((await room.join({...players[0],accountGrant:grant,reservationId:second.reservationId})).reason,'invalid-reservation');
 assert.equal((await room.cancelAdmissionReservation({...second,roomEpoch:2})).reason,'invalid-reservation');
 assert.ok((await room.join({...players[0],accountGrant:grant,reservationId:first.reservationId})).ok);
 assert.equal((await room.cancelAdmissionReservation(first)).reason,'invalid-reservation');
 assert.equal((await room.reserveAdmission(players[32])).reason,'room-capacity');
 assert.ok((await room.cancelAdmissionReservation(second)).ok);
 assert.ok((await room.reserveAdmission(players[32])).ok);
 assert.ok((await room.disconnect(first.sessionId)).ok);
 assert.ok((await room.reserveAdmission(players[0])).ok);
});
test('destination reservation permits coordinated handoff admission and rejects prior epoch tokens',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000;
 const other='other-room';
 const make=(id,expectedRoomEpoch)=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch,requireAccountFence:true,requireCapacityReservation:true});
 const left=make(roomId,0),right=make(other,0);
 const source=(await left.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:source.roomEpoch})).grant;
 assert.ok((await left.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:source.reservationId})).ok);
 const destination=(await right.reserveAdmission({accountId:X,sessionId:C})).reservation;
 const moved=await left.handoffTo(A,{destination:{roomId:other,sessionId:C,roomEpoch:destination.roomEpoch},
  position:{x:200,y:0,z:20},verifyHandoff:async()=>true});
 assert.ok(moved.ok);
 assert.equal((await right.join({accountId:X,sessionId:C,accountGrant:moved.grant})).reason,'invalid-reservation');
 assert.ok((await right.join({accountId:X,sessionId:C,accountGrant:moved.grant,reservationId:destination.reservationId})).ok);
 const old=(await right.reserveAdmission({accountId:Y,sessionId:B})).reservation;
 const replacement=make(other,1);
 const fresh=(await replacement.reserveAdmission({accountId:Y,sessionId:B})).reservation;
 assert.equal(fresh.roomEpoch,2);
 assert.equal((await right.cancelAdmissionReservation(old)).reason,'room-quarantined');
 assert.equal((await replacement.cancelAdmissionReservation(old)).reason,'invalid-reservation');
 assert.ok((await replacement.cancelAdmissionReservation(fresh)).ok);
});

test('reserved destination joins record durable admission evidence before successful acknowledgement',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000;
 const other='other-room';
 const make=id=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true,requireCapacityReservation:true});
 const left=make(roomId),right=make(other),receiptStore=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const source=(await left.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:source.roomEpoch})).grant;
 assert.ok((await left.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:source.reservationId})).ok);
 const destination=(await right.reserveAdmission({accountId:X,sessionId:C})).reservation;
 const transferId='transfer_admission_0001';
 const moved=await left.handoffTo(A,{destination:{roomId:other,sessionId:C,roomEpoch:destination.roomEpoch},
  position:{x:200,y:0,z:20},verifyHandoff:async()=>true,transferId});
 assert.ok(moved.ok);
 const intent=await receiptStore.readHandoffIntent(X,transferId);
 assert.equal(intent.intent.status,'committed');
 assert.equal(intent.sourceOwnershipCurrent,false);
 assert.equal((await receiptStore.readHandoffReceipt(X,transferId)).destinationAdmissionCheckpointCommitted,false);
 const identity={accountId:X,sessionId:C,accountGrant:moved.grant,reservationId:destination.reservationId};
 assert.equal((await right.join({...identity,transferId:'transfer_admission_wrong'})).reason,'invalid-transfer-admission');
 assert.ok((await right.join({...identity,transferId})).ok);
 const evidence=await receiptStore.readHandoffReceipt(X,transferId);
 assert.equal(evidence.destinationAdmissionCheckpointCommitted,true);
 assert.equal(evidence.destinationAdmissionConfirmed,false);
 assert.equal(evidence.receipt.admissionRevision,moved.revision+1);
 assert.ok((await right.readSnapshot(C)).ok);
});

test('failed destination eligibility preserves prepared source intent for explicit cancellation',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000;
 const make=id=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true,requireCapacityReservation:true});
 const left=make(roomId),right=make('other-room');
 const source=(await left.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:source.roomEpoch})).grant;
 assert.ok((await left.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:source.reservationId})).ok);
 const target=(await right.reserveAdmission({accountId:X,sessionId:C})).reservation;
 const transferId='transfer_prepared_room1';
 const rejected=await left.handoffTo(A,{destination:{roomId:target.roomId,sessionId:C,roomEpoch:target.roomEpoch},
  position:{x:200,y:0,z:20},transferId,verifyHandoff:async()=>false});
 assert.equal(rejected.reason,'handoff-recovery-required');
 assert.equal(rejected.sourceDetached,true);
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const pending=await store.readHandoffIntent(X,transferId);
 assert.equal(pending.intent.status,'prepared');
 assert.equal(pending.sourceOwnershipCurrent,true);
 const saved=await store.load(X,source.roomEpoch,{accountGrant:grant});
 assert.equal(saved.revision,pending.intent.sourceRevision);
 assert.ok((await store.cancelHandoffIntent(grant,transferId)).ok);
 assert.equal((await store.readHandoffIntent(X,transferId)).intent.status,'cancelled');
 assert.ok((await right.cancelAdmissionReservation(target)).ok);
 const recovery=(await left.reserveAdmission({accountId:X,sessionId:A})).reservation;
 assert.ok((await left.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:recovery.reservationId})).ok);
 assert.ok((await left.readSnapshot(A)).ok);
});

test('persistent room capacity ledger bounds concurrent reservations and survives adapter recreation',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),clock=()=>40000;
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 assert.ok((await store.acquireFence(0)).ok);
 const create=()=>createDurableRoomCapacityLedger({storage,roomId});
 const ledger=create();
 const requests=Array.from({length:33},(_,i)=>({roomId,roomEpoch:1,
  reservationId:'reservation_ledger_'+String(i).padStart(4,'0'),
  accountId:'account_ledger_'+String(i).padStart(4,'0'),
  sessionId:'session_ledger_'+String(i).padStart(4,'0')}));
 const results=await Promise.all(requests.map(r=>ledger.reserve(r)));
 assert.equal(results.filter(r=>r.ok).length,32);
 assert.equal(results[32].reason,'room-capacity');
 const restarted=create();
 const snapshot=await restarted.inspect();
 assert.equal(snapshot.epochCurrent,true);
 assert.equal(snapshot.ledger.slots.length,32);
 assert.ok(snapshot.ledger.slots.every(s=>s.state==='reserved'));
 assert.equal((await restarted.reserve(requests[0])).reason,'reservation-conflict');
 assert.equal((await restarted.cancel({...requests[0],sessionId:requests[1].sessionId})).reason,'invalid-reservation');
 assert.ok((await restarted.cancel(requests[0])).ok);
 assert.ok((await restarted.reserve(requests[32])).ok);
 assert.ok((await store.acquireFence(1)).ok);
 assert.equal((await restarted.inspect()).epochCurrent,false);
 assert.equal((await restarted.cancel(requests[1])).reason,'room-fence-lost');
 assert.equal((await restarted.reserve({...requests[0],roomEpoch:2})).reason,'capacity-reconciliation-required');
 assert.equal((await restarted.inspect()).ledger.slots.length,32);
});
test('persistent capacity activation and release compose with current account ownership and transaction rollback',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),clock=()=>40000;
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const fence=createCrossRoomAccountFence({storage});
 assert.ok((await store.acquireFence(0)).ok);
 const ledger=createDurableRoomCapacityLedger({storage,roomId});
 const identity={reservationId:'reservation_ledger_active1',accountId:X,sessionId:A,roomId,roomEpoch:1};
 const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 assert.ok((await ledger.reserve(identity)).ok);
 assert.equal(await storage.transaction(tx=>ledger.activateInTransaction(tx,identity,{...grant,generation:grant.generation+1})),false);
 await assert.rejects(storage.transaction(async tx=>{
  assert.equal(await ledger.activateInTransaction(tx,identity,grant),true);
  throw Error('injected outer commit failure');
 }),/injected outer commit failure/);
 assert.equal((await ledger.inspect()).ledger.slots[0].state,'reserved');
 assert.equal(await storage.transaction(tx=>ledger.activateInTransaction(tx,identity,grant)),true);
 const active=(await ledger.inspect()).ledger.slots[0];
 assert.equal(active.state,'active');assert.equal(active.generation,grant.generation);
 assert.equal((await ledger.cancel(identity)).reason,'invalid-reservation');
 assert.equal(await storage.transaction(tx=>ledger.activateInTransaction(tx,identity,grant)),false);
 await assert.rejects(storage.transaction(async tx=>{
  assert.equal(await ledger.releaseInTransaction(tx,identity,grant),true);
  throw Error('injected outer commit failure');
 }),/injected outer commit failure/);
 assert.equal((await ledger.inspect()).ledger.slots.length,1);
 assert.equal(await storage.transaction(tx=>ledger.releaseInTransaction(tx,identity,grant)),true);
 assert.equal((await ledger.inspect()).ledger.slots.length,0);
 assert.equal(await storage.transaction(tx=>ledger.releaseInTransaction(tx,identity,grant)),false);
});

test('durable capacity runtime commits reserved and active slots with two-room transfer checkpoints',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000,other='other-room';
 const make=(id,expectedRoomEpoch=0)=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch,requireAccountFence:true,
  requireCapacityReservation:true,requireDurableCapacity:true});
 const left=make(roomId),right=make(other);
 const leftLedger=createDurableRoomCapacityLedger({storage,roomId}),rightLedger=createDurableRoomCapacityLedger({storage,roomId:other});
 const source=(await left.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 assert.equal((await leftLedger.inspect()).ledger.slots[0].state,'reserved');
 assert.ok((await left.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:source.reservationId})).ok);
 assert.equal((await leftLedger.inspect()).ledger.slots[0].state,'active');
 const destination=(await right.reserveAdmission({accountId:X,sessionId:C})).reservation;
 const transferId='transfer_capacity_0001';
 const moved=await left.handoffTo(A,{destination:{roomId:other,roomEpoch:destination.roomEpoch,sessionId:C},
  position:{x:200,y:0,z:20},transferId,destinationReservationId:destination.reservationId,verifyHandoff:async()=>true});
 assert.ok(moved.ok);
 assert.equal((await leftLedger.inspect()).ledger.slots.length,0);
 assert.equal((await rightLedger.inspect()).ledger.slots[0].state,'committed');
 assert.equal((await right.cancelAdmissionReservation(destination)).reason,'invalid-reservation');
 assert.equal((await right.join({accountId:X,sessionId:C,accountGrant:moved.grant,reservationId:destination.reservationId})).reason,'invalid-reservation');
 assert.ok((await right.join({accountId:X,sessionId:C,accountGrant:moved.grant,reservationId:destination.reservationId,transferId})).ok);
 assert.equal((await rightLedger.inspect()).ledger.slots[0].state,'active');
 const receipts=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 assert.equal((await receipts.readHandoffReceipt(X,transferId)).destinationAdmissionCheckpointCommitted,true);
 assert.ok((await right.disconnect(C)).ok);
 assert.equal((await rightLedger.inspect()).ledger.slots.length,0);
 const reserved=(await right.reserveAdmission({accountId:Y,sessionId:B})).reservation;
 assert.ok((await right.cancelAdmissionReservation(reserved)).ok);
 assert.equal((await rightLedger.inspect()).ledger.slots.length,0);
 assert.equal((await make(other,1).reserveAdmission({accountId:Y,sessionId:B})).reason,'capacity-reconciliation-required');
});
test('failed durable slot writes roll back admission and disconnect checkpoints',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 for(const stage of ['join','disconnect']){
  const base=fakeStorage(),clock=()=>40000;let failCapacity=false;
  const storage={transaction:fn=>base.transaction(tx=>fn({...tx,put:async(key,value)=>{
   if(failCapacity&&key.startsWith('game:room-capacity:'))throw Error('capacity write failure');
   return tx.put(key,value);
  }}))};
  const room=createTransactionalRoomPrototype({roomId,storage,clock,
   collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
   spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true,
   requireCapacityReservation:true,requireDurableCapacity:true});
  const fence=createCrossRoomAccountFence({storage}),ledger=createDurableRoomCapacityLedger({storage,roomId});
  const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
  const reserved=(await room.reserveAdmission({accountId:X,sessionId:A})).reservation;
  const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
  const identity={accountId:X,sessionId:A,accountGrant:grant,reservationId:reserved.reservationId};
  if(stage==='disconnect')assert.ok((await room.join(identity)).ok);
  const before=await store.load(X,1,{accountGrant:grant}),slots=await ledger.inspect();
  failCapacity=true;
  const result=stage==='join'?await room.join(identity):await room.disconnect(A);
  assert.equal(result.reason,'room-quarantined');
  assert.deepEqual(await store.load(X,1,{accountGrant:grant}),before);
  assert.deepEqual(await ledger.inspect(),slots);
  assert.equal((await room.readSnapshot(A)).reason,'room-quarantined');
 }
});

test('cancelled durable destination reservation prevents ownership migration and keeps source intent recoverable',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000,other='other-room';
 const make=id=>createTransactionalRoomPrototype({roomId:id,storage,clock,
  collision:createServerCollisionRegion({roomId:id,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true,
  requireCapacityReservation:true,requireDurableCapacity:true});
 const left=make(roomId),right=make(other);
 const source=(await left.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,sessionId:A,roomEpoch:1})).grant;
 assert.ok((await left.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:source.reservationId})).ok);
 const target=(await right.reserveAdmission({accountId:X,sessionId:C})).reservation;
 assert.ok((await right.cancelAdmissionReservation(target)).ok);
 const transferId='transfer_capacity_cancel1';
 const request={destination:{roomId:other,roomEpoch:1,sessionId:C},position:{x:200,y:0,z:20},transferId,verifyHandoff:async()=>true};
 assert.equal((await left.handoffTo(A,request)).reason,'invalid-handoff');
 assert.ok((await left.readSnapshot(A)).ok);
 const failed=await left.handoffTo(A,{...request,destinationReservationId:target.reservationId});
 assert.equal(failed.reason,'handoff-recovery-required');
 const sourceStore=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 assert.ok((await sourceStore.load(X,1,{accountGrant:grant})).ok);
 assert.equal((await sourceStore.readHandoffIntent(X,transferId)).intent.status,'prepared');
 assert.equal((await sourceStore.readHandoffReceipt(X,transferId)).reason,'handoff-receipt-not-found');
 assert.equal((await createDurableRoomCapacityLedger({storage,roomId:other}).inspect()).ledger.slots.length,0);
 assert.ok((await sourceStore.cancelHandoffIntent(grant,transferId)).ok);
});

test('empty durable capacity ledger requires explicit successor epoch reconciliation',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),clock=()=>40000,fence=createCrossRoomAccountFence({storage});
 const make=expectedRoomEpoch=>createTransactionalRoomPrototype({roomId,storage,clock,
  collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch,requireAccountFence:true,
  requireCapacityReservation:true,requireDurableCapacity:true});
 const ledger=createDurableRoomCapacityLedger({storage,roomId});
 const first=make(0);
 const reservation=(await first.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,roomEpoch:1,sessionId:A})).grant;
 assert.ok((await first.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:reservation.reservationId})).ok);
 assert.ok((await first.disconnect(A)).ok);
 assert.equal((await ledger.inspect()).ledger.slots.length,0);
 assert.equal((await ledger.reconcileEmptyEpoch(1,2)).reason,'room-fence-lost');
 const next=make(1);
 assert.equal((await next.reserveAdmission({accountId:Y,sessionId:B})).reason,'capacity-reconciliation-required');
 assert.ok((await next.reconcileEmptyCapacityEpoch()).ok);
 assert.equal((await ledger.inspect()).ledger.roomEpoch,2);
 assert.equal((await next.reconcileEmptyCapacityEpoch()).reason,'capacity-epoch-conflict');
 assert.equal((await first.reserveAdmission({accountId:Y,sessionId:B})).reason,'room-quarantined');
 const replacement=(await next.reserveAdmission({accountId:Y,sessionId:B})).reservation;
 assert.equal(replacement.roomEpoch,2);
 const nextGrant=(await fence.acquire(Y,{roomId,roomEpoch:2,sessionId:B})).grant;
 assert.ok((await next.join({accountId:Y,sessionId:B,accountGrant:nextGrant,reservationId:replacement.reservationId})).ok);
 assert.equal((await ledger.inspect()).ledger.slots[0].state,'active');
 assert.equal((await next.reconcileEmptyCapacityEpoch()).reason,'capacity-reconciliation-required');
});
test('empty epoch recovery preserves every nonempty durable slot state',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 for(const state of ['reserved','committed','active']){
  const storage=fakeStorage(),clock=()=>40000;
  const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
  const fence=createCrossRoomAccountFence({storage});
  const ledger=createDurableRoomCapacityLedger({storage,roomId});
  assert.ok((await store.acquireFence(0)).ok);
  const identity={reservationId:'reservation_epoch_0001',accountId:X,sessionId:A,roomId,roomEpoch:1};
  const grant=(await fence.acquire(X,{roomId,roomEpoch:1,sessionId:A})).grant;
  assert.ok((await ledger.reserve(identity)).ok);
  if(state==='committed')assert.equal(await storage.transaction(tx=>ledger.bindTransferInTransaction(tx,identity,grant,'transfer_epoch_0001')),true);
  if(state==='active')assert.equal(await storage.transaction(tx=>ledger.activateInTransaction(tx,identity,grant)),true);
  assert.ok((await store.acquireFence(1)).ok);
  const prior=await ledger.inspect();
  assert.equal(prior.ledger.slots[0].state,state);
  assert.equal((await ledger.reconcileEmptyEpoch(1,2)).reason,'capacity-reconciliation-required');
  assert.deepEqual(await ledger.inspect(),prior);
 }
});
test('empty epoch recovery is bounded by exact predecessor and rolls back failed writes',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const base=fakeStorage(),clock=()=>40000;let fail=false;
 const storage={transaction:fn=>base.transaction(tx=>fn({...tx,put:async(key,value)=>{
  if(fail&&key.startsWith('game:room-capacity:'))throw Error('capacity epoch write failed');
  return tx.put(key,value);
 }}))};
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const ledger=createDurableRoomCapacityLedger({storage,roomId});
 assert.ok((await store.acquireFence(0)).ok);
 const identity={reservationId:'reservation_epoch_0002',accountId:X,sessionId:A,roomId,roomEpoch:1};
 assert.ok((await ledger.reserve(identity)).ok);assert.ok((await ledger.cancel(identity)).ok);
 assert.ok((await store.acquireFence(1)).ok);
 assert.equal((await ledger.reconcileEmptyEpoch(1,3)).reason,'invalid-capacity-epoch-recovery');
 const before=await ledger.inspect();
 fail=true;
 assert.equal((await ledger.reconcileEmptyEpoch(1,2)).reason,'capacity-storage-unavailable');
 assert.deepEqual(await ledger.inspect(),before);
 fail=false;
 const results=await Promise.all([ledger.reconcileEmptyEpoch(1,2),ledger.reconcileEmptyEpoch(1,2)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 assert.equal(results.filter(r=>r.reason==='capacity-epoch-conflict').length,1);
 assert.equal((await ledger.inspect()).ledger.roomEpoch,2);
});

test('ordinary occupied room recovery preserves checkpoints and rotates all grants atomically',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage}),clock=()=>40000;
 const make=expectedRoomEpoch=>createTransactionalRoomPrototype({roomId,storage,clock,
  collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch,requireAccountFence:true,
  requireCapacityReservation:true,requireDurableCapacity:true});
 const ledger=createDurableRoomCapacityLedger({storage,roomId}),store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const first=make(0),old=[];
 for(const [accountId,sessionId] of [[X,A],[Y,B]]){
  const r=(await first.reserveAdmission({accountId,sessionId})).reservation;
  const grant=(await fence.acquire(accountId,{roomId,roomEpoch:1,sessionId})).grant;
  assert.ok((await first.join({accountId,sessionId,accountGrant:grant,reservationId:r.reservationId})).ok);
  old.push({grant,saved:await store.load(accountId,1,{accountGrant:grant})});
 }
 const plan=[{accountId:X,sessionId:'session_recovered_0001',reservationId:'reservation_recovered_0001'},
  {accountId:Y,sessionId:'session_recovered_0002',reservationId:'reservation_recovered_0002'}];
 const next=make(1);
 assert.equal((await next.reconcileActiveCapacityEpoch(plan.slice(0,1))).reason,'capacity-reconciliation-required');
 const prior=await ledger.inspect();
 assert.equal(prior.ledger.slots.length,2);
 assert.equal((await next.reconcileActiveCapacityEpoch([{...plan[0],accountId:'account_unknown_0001'},plan[1]])).reason,'capacity-recovery-plan-conflict');
 assert.deepEqual(await ledger.inspect(),prior);
 const recovered=await next.reconcileActiveCapacityEpoch(plan);
 assert.ok(recovered.ok);
 assert.equal(recovered.recovered.length,2);
 assert.equal((await ledger.inspect()).ledger.roomEpoch,2);
 assert.ok((await ledger.inspect()).ledger.slots.every(s=>s.state==='reserved'));
 assert.equal((await first.readSnapshot(A)).reason,'room-quarantined');
 for(const [i,{grant,reservation}] of recovered.recovered.entries()){
  assert.equal(grant.generation,old[i].grant.generation+1);
  assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,old[i].grant)),false);
  const saved=await store.load(grant.accountId,2,{accountGrant:grant});
  assert.deepEqual(saved,old[i].saved);
  assert.ok((await next.join({accountId:grant.accountId,sessionId:grant.sessionId,accountGrant:grant,reservationId:reservation.reservationId})).ok);
 }
 assert.ok((await ledger.inspect()).ledger.slots.every(s=>s.state==='active'));
});
test('active recovery rollback preserves prior grants if final capacity write fails',async()=>{
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const base=fakeStorage(),clock=()=>40000;let fail=false;
 const storage={transaction:fn=>base.transaction(tx=>fn({...tx,put:async(key,value)=>{
  if(fail&&key.startsWith('game:room-capacity:'))throw Error('capacity recovery write failed');
  return tx.put(key,value);
 }}))};
 const ledger=createDurableRoomCapacityLedger({storage,roomId}),fence=createCrossRoomAccountFence({storage});
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const first=createTransactionalRoomPrototype({roomId,storage,clock,
  collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch:0,requireAccountFence:true,
  requireCapacityReservation:true,requireDurableCapacity:true});
 const r=(await first.reserveAdmission({accountId:X,sessionId:A})).reservation;
 const grant=(await fence.acquire(X,{roomId,roomEpoch:1,sessionId:A})).grant;
 assert.ok((await first.join({accountId:X,sessionId:A,accountGrant:grant,reservationId:r.reservationId})).ok);
 assert.ok((await store.acquireFence(1)).ok);
 const plan=[{accountId:X,sessionId:'session_recovered_0003',reservationId:'reservation_recovered_0003'}];
 const prior=await ledger.inspect();
 fail=true;
 assert.equal((await store.recoverActiveCapacityEpoch(1,2,plan)).reason,'capacity-storage-unavailable');
 assert.deepEqual(await ledger.inspect(),prior);
 assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,grant)),true);
 fail=false;
 const results=await Promise.all([store.recoverActiveCapacityEpoch(1,2,plan),store.recoverActiveCapacityEpoch(1,2,plan)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 assert.equal(results.filter(r=>r.reason==='capacity-epoch-conflict').length,1);
 assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,grant)),false);
});

test('explicit HP-only downed capacity recovery preserves checkpoint and respawn deadline',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const storage=fakeStorage();let now=40000;
 const clock=()=>now,fence=createCrossRoomAccountFence({storage});
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const ledger=createDurableRoomCapacityLedger({storage,roomId});
 const make=expectedRoomEpoch=>createTransactionalRoomPrototype({roomId,storage,clock,
  collision:createServerCollisionRegion({roomId,coverage:{min:{x:190,y:0,z:10},max:{x:220,y:12,z:40}},solids:[]}),
  spawn:{x:200,z:20},sampleWalkableGround:()=>0,roomFencing:true,expectedRoomEpoch,
  requireAccountFence:true,requireCapacityReservation:true,requireDurableCapacity:true});
 const first=make(0),old=new Map();
 for(const [accountId,sessionId] of [[X,A],[Y,B]]){
  const r=(await first.reserveAdmission({accountId,sessionId})).reservation;
  const grant=(await fence.acquire(accountId,{roomId,roomEpoch:1,sessionId})).grant;
  assert.ok((await first.join({accountId,sessionId,accountGrant:grant,reservationId:r.reservationId})).ok);
  old.set(accountId,grant);
 }
 for(let i=0;i<100;i++){
  now=40000+i*950;assert.ok((await first.tick()).ok);
  assert.equal((await first.attack(A,B)).health,500-5*(i+1));
 }
 const deadline=now+5000;
 const saved=await store.load(Y,1,{accountGrant:old.get(Y)});
 assert.equal(saved.checkpoint.downedAt,now);
 const plan=[{accountId:X,sessionId:'session_recovered_hp_01',reservationId:'reservation_recovered_hp_01'},
  {accountId:Y,sessionId:'session_recovered_hp_02',reservationId:'reservation_recovered_hp_02'}];
 const next=make(1);
 assert.equal((await next.reconcileActiveCapacityEpoch(plan)).reason,'capacity-recovery-account-conflict');
 assert.equal((await ledger.inspect()).ledger.roomEpoch,1);
 const recovered=await next.reconcileActiveCapacityEpoch(plan,{includeUnboundDowned:true});
 assert.ok(recovered.ok);
 for(const {grant,reservation} of recovered.recovered){
  assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,old.get(grant.accountId))),false);
  if(grant.accountId===Y)assert.deepEqual(await store.load(Y,2,{accountGrant:grant}),saved);
  assert.ok((await next.join({accountId:grant.accountId,sessionId:grant.sessionId,accountGrant:grant,reservationId:reservation.reservationId})).ok);
 }
 const session=plan[1].sessionId;
 const snapshot=(await next.readSnapshot(session)).snapshot;
 assert.equal(snapshot.health,0);assert.equal(snapshot.downed,true);assert.equal(snapshot.respawnAtMs,deadline);
 assert.equal((await next.input(session,{x:1,z:0,sequence:0})).reason,'inactive-fighter');
 assert.equal((await next.attack(session,plan[0].sessionId)).reason,'inactive-fighter');
 now=deadline-1;assert.deepEqual((await next.tick()).respawned,[]);
 now=deadline;assert.deepEqual((await next.tick()).respawned,[session]);
 assert.deepEqual((await next.tick()).respawned,[]);
 assert.equal((await next.readSnapshot(session)).snapshot.health,500);
 assert.equal((await first.readSnapshot(B)).reason,'room-quarantined');
});

test('HP-only recovery refuses inventory-bound death and preserves the entire mixed batch',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const {createCombatCheckpointStore}=await import('./server-combat-checkpoint.mjs');
 const {createDurableRoomCapacityLedger}=await import('./durable-room-capacity-ledger.mjs');
 const storage=fakeStorage(),clock=()=>40000;
 const fence=createCrossRoomAccountFence({storage});
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence:true});
 const ledger=createDurableRoomCapacityLedger({storage,roomId});
 assert.ok((await store.acquireFence(0)).ok);
 const grants=[],savedRows=[];
 for(const [accountId,sessionId,downed] of [[X,A,false],[Y,B,true]]){
  const identity={reservationId:'reservation_bound_'+sessionId,accountId,sessionId,roomId,roomEpoch:1};
  const grant=(await fence.acquire(accountId,{roomId,roomEpoch:1,sessionId})).grant;
  assert.ok((await ledger.reserve(identity)).ok);
  const checkpoint={version:1,accountId,roomId,savedAtMs:40000,hp:downed?0:500,
   downedAt:downed?40000:null,lastAttack:null,lastAttempt:null,
   ...(downed?{deathId:'death_inventory_bound_0001'}:{}),
   movement:{roomId,position:{x:200,y:0,z:20},stamina:200000,exhausted:false,downed}};
  const saved=await store.saveBatch([{accountId,expectedRevision:0,checkpoint}],{
   epoch:1,accountGrants:[grant],effect:tx=>ledger.activateInTransaction(tx,identity,grant)});
  assert.ok(saved.ok);
  grants.push(grant);
  savedRows.push(await storage.transaction(tx=>tx.get('game:combat:v1:'+encodeURIComponent(roomId)+':'+accountId)));
 }
 const prior=await ledger.inspect();
 assert.ok((await store.acquireFence(1)).ok);
 const plan=[{accountId:X,sessionId:'session_bound_recovered_01',reservationId:'reservation_bound_recovered_01'},
  {accountId:Y,sessionId:'session_bound_recovered_02',reservationId:'reservation_bound_recovered_02'}];
 for(const requests of [plan,[...plan].reverse()]){
  const result=await store.recoverActiveCapacityEpoch(1,2,requests,{includeUnboundDowned:true});
  assert.equal(result.reason,'capacity-recovery-account-conflict');
  assert.deepEqual((await ledger.inspect()).ledger,prior.ledger);
  for(const [i,grant] of grants.entries()){
   assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,grant)),true);
   assert.deepEqual(await storage.transaction(tx=>tx.get('game:combat:v1:'+encodeURIComponent(roomId)+':'+grant.accountId)),savedRows[i]);
  }
 }
 assert.equal((await store.recoverActiveCapacityEpoch(1,2,plan,{includeUnboundDowned:'true'})).reason,'invalid-capacity-epoch-recovery');
 assert.deepEqual((await ledger.inspect()).ledger,prior.ledger);
});

test('unclaimed inventory death loot survives private fenced room takeover and settles only once',async()=>{
 const targetItem={id:'target_restart_bat_001',item:'baseball-bat',quantity:1};
 let deathId=null,approveRespawn=false;
 const f=await registeredWeaponFixture({enrollTarget:true,targetBackpack:[targetItem],
  resolveDeath:(id,room,context)=>context?.accountId===Y?{
   roomId:room,deathId:id,accountId:Y,actorType:'player',registered:true,verified:true,
   ...context.transition,selectedStackIds:[targetItem.id]}:null,
  resolveRespawn:(id,room)=>({roomId:room,deathId:id,accountId:Y,verified:approveRespawn&&id===deathId}),
  resolveDeathClaim:(session,intentId,room,expected)=>expected?{
   roomId:room,serverId:session,accountId:session===A?X:Y,deathId,intentId,revision:1,
   position:expected.position,health:expected.health,safeMovement:true,observedAtMs:expected.observedAtMs}:null,
  clearDeathLootPath:()=>true
 });
 const first=f.create(f.registered,false,true,0,true,true,true,true,true);
 await joinTwo(first);
 for(let i=0;i<7;i++){
  f.at(40000+i*950);
  assert.ok((await first.tick()).ok);
  const hit=await first.attack(A,B);
  assert.ok(hit.ok);
  assert.equal(hit.downed,i===6);
 }
 const deathAt=f.clock();
 const dead=await f.storage.transaction(tx=>f.registered.lifecycleSnapshotInTransaction(tx,B));
 deathId=dead.deathId;
 assert.ok(deathId);assert.equal(dead.deathAtMs,deathAt);assert.equal(dead.revision,1);
 assert.equal((await f.registered.inspect(A)).backpack.stacks.some(s=>s.id===targetItem.id),false);
 assert.deepEqual((await f.registered.inspect(B)).backpack.stacks,[]);
 f.at(deathAt+100);
 const recovered=f.create(f.registered,false,true,1,true,true,true,true,true);
 await joinTwo(recovered);
 const down=(await recovered.readSnapshot(B)).snapshot;
 assert.equal(down.health,0);assert.equal(down.respawnAtMs,deathAt+5000);
 assert.deepEqual(await f.storage.transaction(tx=>f.registered.lifecycleSnapshotInTransaction(tx,B)),dead);
 assert.equal((await first.claimDeathLoot(A,deathId,'old_room_pending_claim_01',1)).reason,'room-quarantined');
 assert.ok((await recovered.tick()).ok);
 const claims=await Promise.all([
  recovered.claimDeathLoot(A,deathId,'restart_pending_claim_01',1),
  recovered.claimDeathLoot(A,deathId,'restart_pending_claim_02',1)
 ]);
 assert.equal(claims.filter(r=>r.ok).length,1);
 const owner=await f.registered.inspect(A);
 assert.equal(owner.revision,2);
 assert.deepEqual(owner.backpack.stacks.filter(s=>s.id===targetItem.id),[targetItem]);
 approveRespawn=true;f.at(deathAt+5000);
 assert.deepEqual((await recovered.tick()).respawned,[B]);
 assert.deepEqual((await recovered.tick()).respawned,[]);
 const final=f.create(f.registered,false,true,2,true,true,true,true,true);
 await joinTwo(final);
 assert.equal((await final.readSnapshot(B)).snapshot.health,500);
 assert.deepEqual((await final.tick()).respawned,[]);
 assert.equal((await final.claimDeathLoot(A,deathId,'restart_pending_claim_03',2)).ok,false);
 assert.deepEqual((await f.registered.inspect(A)).backpack.stacks.filter(s=>s.id===targetItem.id),[targetItem]);
 assert.deepEqual((await f.registered.inspect(B)).backpack.stacks,[]);
 assert.equal((await f.registered.inspect(B)).revision,2);
});
