import assert from 'node:assert/strict';
import test from 'node:test';
import { createPrivateCraftingLedger } from './private-crafting-ledger.mjs';
import { projectVerifiedWeaponDamage } from './private-weapon-combat-projection.mjs';
import { createPrivatePersonalStorage } from './private-personal-storage.mjs';
import { createPrivatePersonalStorageAccess } from './private-personal-storage-access.mjs';

const roomId = 'preview-personal-storage-fixture';
const A = 'account_jarrell_alpha', B = 'account_jarrell_bravo';
const alice = 'session_jarrell_alpha', bob = 'session_jarrell_bravo';
const stone = { id: 'stack_heavy_iron_001', item: 'iron-ore', quantity: 2 };
const rope = { id: 'stack_synthetic_rope', item: 'synthetic-rope', quantity: 1 };

function fixture() {
  let rows = new Map(), queue = Promise.resolve(), onWrite = null;
  const owners = new Map([[alice, A], [bob, B]]);
  const proofs = new Map(), seeds = new Map();
  const catalog = new Map([
    ['iron-ore', { id: 'iron-ore', weightGrams: 12_000, stackLimit: 3 }],
    ['synthetic-rope', { id: 'synthetic-rope', weightGrams: 6_000, stackLimit: 1 }],
  ]);
  const storage = { transaction(callback) {
    const run = queue.then(async () => {
      const staged = structuredClone(rows);
      const view = await callback({
        get(key) { return structuredClone(staged.get(key)); },
        put(key, value) {
          staged.set(key, structuredClone(value));
          onWrite?.(key);
        },
      });
      rows = staged;
      return view;
    });
    queue = run.catch(() => {});
    return run;
  } };
  const options = {
    roomId, storage,
    resolveOwner: sessionId => ({ roomId, sessionId, accountId: owners.get(sessionId), registered: true, actorType: 'player' }),
    resolveTransfer: (_, id) => proofs.get(id),
    resolveSeed: id => seeds.get(id),
    resolveItem: id => catalog.get(id),
  };
  const make = () => createPrivatePersonalStorage(options);

  function seed(intent, accountId, backpack) {
    seeds.set(intent, { intent, roomId, accountId, backpack, verified: true });
  }
  function permit(sessionId, id, stackId, from = 'backpack', revision = 0, entry = 'sanctuary', overrides = {}) {
    proofs.set(id, { roomId, sessionId, accountId: owners.get(sessionId), transferId: id,
      stackId, from, revision, entry, alive: true, outOfCombat: true, safeMovement: true,
      insideSanctuary: entry === 'sanctuary', remoteChannelComplete: entry !== 'sanctuary', ...overrides });
    return { id, stackId, from, revision, entry };
  }
  return { make, seed, permit, owners, options, catalog, afterWrite: callback => { onWrite = callback; } };
}

test('20-slot weighted backpack and one 30-slot vault serve all approved entry points', async () => {
  const f = fixture(), storage = f.make();
  f.seed('initialize_alpha', A, [stone, rope]);
  assert.equal((await storage.initialize('initialize_alpha')).ok, true);
  const full = (await storage.inspect(alice)).backpack;
  assert.equal(full.slots, 20);
  assert.equal(full.occupied, 2);
  assert.equal(full.grams, 30_000);
  assert.equal(full.movementPenalty, 70);
  assert.equal(full.attackSpeedPenalty, 40);
  assert.equal(full.staminaCostIncrease, 100);

  const deposit = f.permit(alice, 'sanctuary_deposit', stone.id);
  const stowed = await storage.transfer(alice, deposit);
  assert.equal(stowed.backpack.grams, 6_000);
  assert.equal(stowed.backpack.movementPenalty, 0);
  assert.deepEqual(stowed.vault, { occupied: 1, slots: 30, tier: 0, stacks: [stone] });
  assert.equal((await f.make().transfer(alice, deposit)).reason, 'storage-transfer-replay');

  const withdraw = f.permit(alice, 'remote_withdrawal', stone.id, 'vault', 1, 'expedition-menu');
  assert.equal((await storage.transfer(alice, withdraw)).backpack.grams, 30_000);
  const back = f.permit(alice, 'profile_deposit_01', rope.id, 'backpack', 2, 'player-profile');
  assert.equal((await f.make().transfer(alice, back)).vault.stacks[0].id, rope.id);
});

test('slot load can reach full independently and only one account can own a stack id', async () => {
  const f = fixture(), storage = f.make();
  f.catalog.set('button', { id: 'button', weightGrams: 1, stackLimit: 1 });
  const backpack = Array.from({ length: 20 }, (_, i) => ({
    id: 'stack_plastic_button_' + i, item: 'button', quantity: 1,
  }));
  f.seed('initialize_alpha', A, backpack);
  f.seed('initialize_bravo', B, [backpack[0]]);
  assert.equal((await storage.initialize('initialize_alpha')).backpack.full, true);
  assert.equal((await storage.initialize('initialize_bravo')).reason, 'storage-stack-already-owned');
  f.seed('initialize_bravo', B, []);
  assert.equal((await storage.initialize('initialize_bravo')).ok, true);
  assert.equal((await storage.inspect(bob)).backpack.stacks.length, 0);
  const wrongOwner = f.permit(bob, 'other_owner_move_01', backpack[0].id);
  assert.equal((await storage.transfer(bob, wrongOwner)).reason, 'storage-stack-unavailable');
});

test('remote hazards, stale requests, concurrent claims and authorization changes conserve stock', async () => {
  const f = fixture(), storage = f.make();
  f.seed('initialize_alpha', A, [stone, rope]);
  await storage.initialize('initialize_alpha');
  const unsafe = f.permit(alice, 'profile_transfer_01', stone.id, 'backpack', 0, 'player-profile', { safeMovement: false });
  assert.equal((await storage.transfer(alice, unsafe)).reason, 'storage-transfer-denied');
  const unchanneled = f.permit(alice, 'remote_unchanneled', stone.id, 'backpack', 0, 'expedition-menu', { remoteChannelComplete: false });
  assert.equal((await storage.transfer(alice, unchanneled)).reason, 'storage-transfer-denied');
  const first = f.permit(alice, 'same_revision_first', stone.id);
  const second = f.permit(alice, 'same_revision_second', rope.id);
  const attempts = await Promise.all([storage.transfer(alice, first), f.make().transfer(alice, second)]);
  assert.equal(attempts.filter(result => result.ok).length, 1);
  assert.equal(attempts.find(result => !result.ok).reason, 'storage-revision-changed');

  const next = f.permit(alice, 'remote_interrupted', rope.id, 'backpack', 1, 'expedition-menu');
  f.afterWrite(() => f.owners.delete(alice));
  assert.equal((await storage.transfer(alice, next)).reason, 'personal-storage-unavailable');
  f.owners.set(alice, A);
  f.afterWrite(null);
  const reopened = await f.make().inspect(alice);
  assert.deepEqual(reopened.backpack.stacks, [rope]);
  assert.deepEqual(reopened.vault.stacks, [stone]);
  assert.equal(reopened.revision, 1);
});

test('catalog changes keep overweight stock recoverable and deny new overweight withdrawals', async () => {
  const f = fixture(), storage = f.make();
  f.seed('initialize_alpha', A, [stone, rope]);
  await storage.initialize('initialize_alpha');
  f.catalog.get('iron-ore').weightGrams = 14_000;
  assert.equal((await storage.inspect(alice)).backpack.grams, 34_000);
  assert.equal((await storage.transfer(alice, f.permit(alice, 'offload_excess___', stone.id))).ok, true);
  const attempt = f.permit(alice, 'overweight_return', stone.id, 'vault', 1);
  assert.equal((await storage.transfer(alice, attempt)).reason, 'storage-destination-full');
  assert.equal((await storage.inspect(alice)).vault.occupied, 1);
});

test('the channel authority protects the shared vault transaction during a lethal transition', async () => {
  const f = fixture();
  let now = 65_000;
  const actor = { roomId, sessionId: alice, accountId: A, registered: true, actorType: 'player',
    alive: true, outOfCombat: true, safeMovement: true, insideSanctuary: false,
    lastCombatAtMs: null, activityRevision: 1 };
  const channel = createPrivatePersonalStorageAccess({
    roomId, clock: () => now, resolveActor: () => ({ ...actor, observedAtMs: now }),
  });
  const make = () => createPrivatePersonalStorage({ ...f.options, resolveTransfer: channel.resolveTransfer });
  const storage = make();
  f.seed('initialize_alpha', A, [stone, rope]);
  await storage.initialize('initialize_alpha');
  const intent = { id: 'remote_move_pending', stackId: stone.id, from: 'backpack', entry: 'player-profile', revision: 0 };
  assert.equal(channel.begin(alice, intent).ok, true);
  assert.equal((await storage.transfer(alice, intent)).reason, 'storage-transfer-denied');
  now += 10_000;
  f.afterWrite(() => { actor.alive = false; actor.activityRevision++; });
  assert.equal((await storage.transfer(alice, intent)).reason, 'personal-storage-unavailable');
  f.afterWrite(null);
  const state = await make().inspect(alice);
  assert.deepEqual(state.backpack.stacks, [stone, rope]);
  assert.equal(state.vault.occupied, 0);
  assert.equal(state.revision, 0);
  assert.equal((await make().transfer(alice, intent)).reason, 'storage-transfer-denied');
});

function deathFixture() {
  const f = fixture();
  let now = 5000, spawnVerified = false, deathVerified = true, pathClear = true;
  const location = {x: 20, y: 0, z: 40};
  const deathId = 'death_owned_backpack';
  const opts = {
    ...f.options, clock: () => now,
    resolveDeath: id => ({
      roomId, deathId: id, accountId: A, actorType: 'player', registered: true, verified: deathVerified,
      position: location, atMs: 5000, cause: 'drowning', selectedStackIds: [stone.id],
    }),
    resolveRespawn: id => ({roomId, deathId: id, accountId: A, verified: spawnVerified}),
    resolveUpgrade: (sessionId, orderId) => ({roomId, sessionId, accountId:A, orderId,
      purpose:'vault-expansion', revision:2, eligible:true}),
    resolveDeathClaim: (session, intentId) => ({
      roomId, accountId: f.owners.get(session), serverId: session, deathId, intentId, revision: 0,
      position: location, health: 500, safeMovement: true, observedAtMs: now,
    }),
    clearDeathLootPath: () => pathClear,
  };
  return { ...f, make: () => createPrivatePersonalStorage(opts), deathId,
    time: n => {now = n;}, spawn: v => {spawnVerified = v;},
    verifyDeath: v => {deathVerified = v;}, path: v => {pathClear = v;} };
}

test('authoritative death protects prior vault holdings and allows one grounded recovery', async () => {
  const f = deathFixture(), vault = f.make();
  f.seed('initialize_alpha', A, [stone, rope]);
  f.seed('initialize_bravo', B, []);
  await vault.initialize('initialize_alpha');
  await vault.initialize('initialize_bravo');
  assert.equal((await vault.transfer(alice, f.permit(alice, 'store_before_death', rope.id))).ok, true);
  const death = await vault.dropOnDeath(f.deathId);
  assert.deepEqual(death, {ok:true, deathId:f.deathId, status:'open', expiresAtMs:95_000, droppedStacks:1});
  assert.equal((await vault.dropOnDeath(f.deathId)).reason, 'death-loot-replay');
  assert.deepEqual((await f.make().inspect(alice)).deathHistory,{count:1,entries:[{atMs:5000,cause:'drowning',droppedStacks:1}]});
  assert.equal((await f.make().inspect(bob)).deathHistory,null);
  assert.equal((await vault.inspect(alice)).backpack.occupied, 0);
  assert.deepEqual((await vault.inspect(alice)).vault.stacks, [rope]);
  assert.equal((await vault.transfer(alice, f.permit(alice, 'request_while_dead', rope.id, 'vault', 2))).reason, 'storage-transfer-denied');
  const deadUpgrade = await f.options.storage.transaction(tx => vault.applyUpgradeInTransaction(tx, {
    sessionId:alice, accountId:A, orderId:'verified_upgrade_order', purpose:'vault-expansion', cost:1000,
  }));
  assert.equal(deadUpgrade.reason, 'storage-upgrade-denied');
  assert.equal((await vault.inspect(alice)).vault.slots,30);
  f.path(false);
  assert.equal((await vault.claimDeathDrop(bob, f.deathId, 'blocked_claim_path', 0)).reason, 'death-loot-claim-denied');
  f.path(true);
  const results = await Promise.all([
    vault.claimDeathDrop(bob, f.deathId, 'visible_claim_one', 0),
    f.make().claimDeathDrop(bob, f.deathId, 'visible_claim_two', 0),
  ]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.deepEqual((await f.make().inspect(bob)).backpack.stacks, [stone]);
  assert.equal((await vault.respawnAfterDeath(f.deathId)).reason, 'death-respawn-denied');
  f.spawn(true);
  assert.equal((await vault.respawnAfterDeath(f.deathId)).ok, true);
  assert.equal((await f.make().inspect(alice)).deathHistory.count,1);
  assert.equal((await vault.transfer(alice, f.permit(alice, 'request_after_spawn', rope.id, 'vault', 3))).ok, true);
});

test('death rollback conserves ownership and observed expiry stays closed after clock rollback', async () => {
  const f = deathFixture(), vault = f.make();
  f.seed('initialize_alpha', A, [stone]);
  f.seed('initialize_bravo', B, []);
  await vault.initialize('initialize_alpha');
  await vault.initialize('initialize_bravo');
  f.afterWrite(() => f.verifyDeath(false));
  assert.equal((await vault.dropOnDeath(f.deathId)).reason, 'personal-storage-unavailable');
  f.afterWrite(null);
  f.verifyDeath(true);
  const retry = f.make();
  assert.deepEqual((await retry.inspect(alice)).backpack.stacks, [stone]);
  assert.equal((await retry.dropOnDeath(f.deathId)).ok, true);
  f.time(95_000);
  assert.equal((await retry.claimDeathDrop(bob, f.deathId, 'expired_loot_claim', 0)).reason, 'death-loot-expired');
  f.time(90_000);
  assert.equal((await f.make().claimDeathDrop(bob, f.deathId, 'expired_loot_claim', 0)).reason, 'death-loot-unavailable');
  assert.equal((await f.make().inspect(bob)).backpack.occupied, 0);
});

test('equipment is owned, revisioned, counted in the backpack, and cleared if its stack drops', async () => {
  const f = fixture();
  const shield = {id:'stack_registered_shield',item:'riot-shield',quantity:1};
  const baton = {id:'stack_registered_baton',item:'security-baton',quantity:1};
  f.catalog.set(shield.item,{id:shield.item,weightGrams:3000,stackLimit:1,slot:'off-hand'});
  f.catalog.set(baton.item,{id:baton.item,weightGrams:900,stackLimit:1,slot:'main-hand'});
  const deathId='equipment_test_death';
  f.options.clock=()=>5000;
  f.options.resolveDeath=()=>({roomId,deathId,accountId:A,actorType:'player',registered:true,
    verified:true,position:{x:20,y:0,z:40},atMs:5000,cause:'drowning',selectedStackIds:[shield.id]});
  const storage=f.make();
  f.seed('initialize_alpha',A,[shield,baton]);
  f.seed('initialize_bravo',B,[]);
  await storage.initialize('initialize_alpha');
  await storage.initialize('initialize_bravo');
  assert.equal((await storage.setEquipment(alice,{slot:'main-hand',index:0,revision:0})).reason,'equipment-item-unavailable');
  assert.equal((await storage.setEquipment(bob,{slot:'off-hand',index:0,revision:0})).reason,'equipment-item-unavailable');
  const equipped=await storage.setEquipment(alice,{slot:'off-hand',index:0,revision:0});
  assert.deepEqual(equipped.equipment,{'off-hand':shield.id});
  assert.equal(equipped.backpack.grams,3900);
  assert.equal((await f.make().setEquipment(alice,{slot:'main-hand',index:1,revision:0})).reason,'storage-revision-changed');
  assert.equal((await storage.transfer(alice,f.permit(alice,'equipped_deposit_attempt',shield.id,'backpack',1))).reason,'storage-stack-equipped');
  assert.equal((await storage.setEquipment(alice,{slot:'main-hand',index:1,revision:1})).ok,true);
  assert.equal((await f.make().dropOnDeath(deathId)).ok,true);
  assert.deepEqual((await f.make().inspect(alice)).equipment,{'main-hand':baton.id});
  assert.equal((await storage.setEquipment(alice,{slot:'main-hand',index:null,revision:3})).reason,'equipment-unavailable');
});

test('enhancement metadata survives vault, authoritative death, and recovery by another owner', async () => {
  const f=fixture();
  const weapon={id:'stack_enhanced_baseball',item:'baseball-bat',quantity:1,enhancementLevel:15};
  f.catalog.set(weapon.item,{id:weapon.item,weightGrams:1100,stackLimit:1,slot:'main-hand'});
  const deathId='registered_enhanced_death',position={x:20,y:0,z:40};
  f.options.clock=()=>5000;
  f.options.resolveDeath=()=>({roomId,deathId,accountId:A,actorType:'player',registered:true,
    verified:true,position,atMs:5000,cause:'fall',selectedStackIds:[weapon.id]});
  f.options.resolveDeathClaim=(sessionId,intentId)=>({roomId,accountId:B,serverId:sessionId,
    deathId,intentId,revision:0,position,health:500,safeMovement:true,observedAtMs:5000});
  f.options.clearDeathLootPath=()=>true;
  const storage=f.make();
  f.seed('initialize_alpha',A,[weapon]);
  f.seed('initialize_bravo',B,[]);
  assert.equal((await storage.initialize('initialize_alpha')).ok,true);
  assert.equal((await storage.initialize('initialize_bravo')).ok,true);
  const stored=await storage.transfer(alice,f.permit(alice,'stash_enhanced_weapon',weapon.id));
  assert.deepEqual(stored.vault.stacks,[weapon]);
  assert.deepEqual((await storage.transfer(alice,f.permit(alice,'return_enhanced_weapon',weapon.id,'vault',1))).backpack.stacks,[weapon]);
  assert.equal((await storage.dropOnDeath(deathId)).ok,true);
  assert.equal((await f.make().claimDeathDrop(bob,deathId,'claim_enhanced_weapon',0)).ok,true);
  assert.deepEqual((await f.make().inspect(bob)).backpack.stacks,[weapon]);
  assert.equal((await f.make().inspect(alice)).backpack.occupied,0);
});

test('crafted repair kit changes registered durability atomically and preserves the enhancement', async () => {
  const f=fixture(), craftingRoom='preview-crafting-fixture';
  const weapon={id:'stack_repair_baseball',item:'baseball-bat',quantity:1,enhancementLevel:15,durability:0};
  f.catalog.set(weapon.item,{id:weapon.item,weightGrams:1100,stackLimit:1,slot:'main-hand'});
  const permit={roomId,sessionId:alice,accountId:A,approved:true,revision:0,stackId:weapon.id,resultDurability:85};
  let near=true;
  f.options.resolveRepair=session=>session===alice?permit:null;
  const inventory=f.make();
  f.seed('initialize_alpha',A,[weapon]);
  assert.equal((await inventory.initialize('initialize_alpha')).ok,true);
  const openCrafting=()=>createPrivateCraftingLedger({roomId:craftingRoom,storage:f.options.storage,
    resolveOwner:sessionId=>({roomId:craftingRoom,sessionId,accountId:f.owners.get(sessionId)}),
    resolveStation:sessionId=>({roomId:craftingRoom,sessionId,accountId:f.owners.get(sessionId),station:'workbench',inRange:near}),
    applyRepairKit:inventory.planCraftedRepairInTransaction});
  const crafting=openCrafting();
  assert.equal((await crafting.provision(A,{fiber:2,wood:1,'raw-fish':0,'repair-kit':0,'cooked-fish':0})).ok,true);
  assert.equal((await crafting.craft(alice,'repair-kit',0)).stock['repair-kit'],1);
  near=false;
  assert.equal((await crafting.consumeRepairKit(alice,1,0)).reason,'crafting-station-unavailable');
  near=true;
  permit.approved=false;
  assert.equal((await crafting.consumeRepairKit(alice,1,0)).reason,'repair-proof-denied');
  permit.approved=true;
  const repairWrite='game:private:personal-storage:v1:account:'+A;
  f.afterWrite(key=>{if(key===repairWrite)throw Error('injected repair write failure')});
  assert.equal((await crafting.consumeRepairKit(alice,1,0)).reason,'crafting-storage-unavailable');
  f.afterWrite(null);
  const restarted=openCrafting();
  assert.equal((await restarted.inspect(alice)).stock['repair-kit'],1);
  assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[weapon]);
  const results=await Promise.all([restarted.consumeRepairKit(alice,1,0),openCrafting().consumeRepairKit(alice,1,0)]);
  assert.equal(results.filter(result=>result.ok).length,1);
  assert.equal(results.find(result=>result.ok).stock['repair-kit'],0);
  assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[{...weapon,durability:85}]);
  assert.deepEqual((await inventory.setEquipment(alice,{slot:'main-hand',index:0,revision:1})).equipment,{'main-hand':weapon.id});
});

test('combat projection reads current registered weapon, independently checks ownership, and rejects broken equipment', async () => {
  const f = fixture(), storage = f.make();
  const weapon = {id:'stack_enhanced_baseball',item:'baseball-bat',quantity:1,enhancementLevel:15,durability:70};
  f.catalog.set(weapon.item,{id:weapon.item,weightGrams:1100,stackLimit:1,slot:'main-hand'});
  f.seed('initialize_alpha',A,[weapon]);
  f.seed('initialize_bravo',B,[]);
  assert.equal((await storage.initialize('initialize_alpha')).ok,true);
  assert.equal((await storage.initialize('initialize_bravo')).ok,true);
  const snapshot = session => f.options.storage.transaction(tx => storage.combatWeaponSnapshotInTransaction(tx,session));
  const currentDamage = async session => projectVerifiedWeaponDamage(session,await snapshot(session));
  assert.equal((await currentDamage(alice)).damageHundredths,500);
  assert.equal((await storage.setEquipment(alice,{slot:'main-hand',index:0,revision:0})).ok,true);
  assert.deepEqual(await currentDamage(alice),{damageHundredths:8325,weaponId:'baseball-bat',stackId:weapon.id,level:15,revision:1});
  assert.equal((await currentDamage(bob)).damageHundredths,500);
  const stackKey='game:private:personal-storage:v1:stack:'+weapon.id;
  await f.options.storage.transaction(tx=>tx.put(stackKey,B));
  assert.equal(await snapshot(alice),null);
  await f.options.storage.transaction(async tx=>{
    tx.put(stackKey,A);
    const key='game:private:personal-storage:v1:account:'+A;
    const record=await tx.get(key);
    record.backpack[0].durability=0;
    record.revision++;
    tx.put(key,record);
  });
  assert.equal(await currentDamage(alice),null);
  assert.equal((await storage.setEquipment(alice,{slot:'main-hand',index:null,revision:2})).ok,true);
  assert.deepEqual(await currentDamage(alice),{damageHundredths:500,weaponId:null,stackId:null,level:null,revision:3});
  assert.equal((await storage.setEquipment(alice,{slot:'main-hand',index:0,revision:3})).reason,'equipment-item-unavailable');
  f.owners.delete(alice);
  assert.equal(await snapshot(alice),null);
});


test('combat wear and crafted repair coexist on one registered storage record without stale proof reuse', async () => {
 const f=fixture(),craftingRoom='preview-crafting-fixture';
 const weapon={id:'stack_wear_repair_bat',item:'baseball-bat',quantity:1,enhancementLevel:15,durability:1};
 f.catalog.set(weapon.item,{id:weapon.item,weightGrams:1100,stackLimit:1,slot:'main-hand'});
 const wear={roomId,sessionId:alice,accountId:A,stackId:weapon.id,revision:1,approved:true,resultDurability:0};
 const repair={roomId,sessionId:alice,accountId:A,stackId:weapon.id,revision:2,approved:true,resultDurability:85};
 f.options.resolveCombatWear=session=>session===alice?wear:null;
 f.options.resolveRepair=session=>session===alice?repair:null;
 const inventory=f.make();
 f.seed('initialize_alpha',A,[weapon]);
 assert.equal((await inventory.initialize('initialize_alpha')).ok,true);
 assert.equal((await inventory.setEquipment(alice,{slot:'main-hand',index:0,revision:0})).ok,true);
 const damage=async()=>projectVerifiedWeaponDamage(alice,await f.options.storage.transaction(tx=>inventory.combatWeaponSnapshotInTransaction(tx,alice)));
 const first=await damage();
 assert.equal(first.damageHundredths,8325);
 assert.equal(first.stackId,weapon.id);
 assert.equal(await f.options.storage.transaction(tx=>inventory.applyCombatWearInTransaction(tx,alice,{...first,stackId:'different_weapon_stack'})),false);
 assert.equal((await inventory.inspect(alice)).backpack.stacks[0].durability,1);
 assert.equal(await f.options.storage.transaction(tx=>inventory.applyCombatWearInTransaction(tx,alice,first)),true);
 assert.equal(await damage(),null);
 const crafting=createPrivateCraftingLedger({roomId:craftingRoom,storage:f.options.storage,
  resolveOwner:sessionId=>({roomId:craftingRoom,sessionId,accountId:f.owners.get(sessionId)}),
  resolveStation:sessionId=>({roomId:craftingRoom,sessionId,accountId:f.owners.get(sessionId),station:'workbench',inRange:true}),
  applyRepairKit:inventory.planCraftedRepairInTransaction});
 assert.equal((await crafting.provision(A,{fiber:2,wood:1,'raw-fish':0,'repair-kit':0,'cooked-fish':0})).ok,true);
 assert.equal((await crafting.craft(alice,'repair-kit',0)).stock['repair-kit'],1);
 const repaired=await crafting.consumeRepairKit(alice,1,2);
 assert.equal(repaired.ok,true);
 assert.equal(repaired.stock['repair-kit'],0);
 assert.equal((await f.make().inspect(alice)).revision,3);
 assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[{...weapon,durability:85}]);
 assert.equal(await f.options.storage.transaction(tx=>inventory.applyCombatWearInTransaction(tx,alice,first)),false);
 const next=await damage();
 assert.equal(next.damageHundredths,8325);
 assert.equal(next.revision,3);
 assert.equal(await f.options.storage.transaction(tx=>inventory.applyCombatWearInTransaction(tx,alice,next)),false);
 wear.revision=3;wear.resultDurability=84;
 assert.equal(await f.options.storage.transaction(tx=>inventory.applyCombatWearInTransaction(tx,alice,next)),true);
 assert.deepEqual((await f.make().inspect(alice)).backpack.stacks,[{...weapon,durability:84}]);
 assert.equal((await f.make().inspect(alice)).revision,4);
});

function fishingFixture(backpack = []) {
  const f=fixture(), completions=new Map();
  f.catalog.set('fixture-fish',{id:'fixture-fish',weightGrams:500,stackLimit:3});
  f.options.resolveFishingCatch=(_,id)=>completions.get(id);
  f.seed('initialize_alpha',A,backpack);
  f.seed('initialize_bravo',B,[]);
  const allow=(id,overrides={})=>completions.set(id,{roomId,sessionId:alice,accountId:A,completionId:id,
    itemId:'fixture-fish',quantity:1,source:'server-fishing',verified:true,...overrides});
  return {...f,allow,completions};
}
test('one verified fishing completion adds one owned item and rejects concurrent replay across instances',async()=>{
  const f=fishingFixture(), store=f.make(), id='fishing_completion_001';
  await store.initialize('initialize_alpha');
  f.allow(id);
  const results=await Promise.all([store.settleFishingCatch(alice,id),f.make().settleFishingCatch(alice,id)]);
  assert.equal(results.filter(x=>x.ok).length,1);
  assert.equal(results.find(x=>!x.ok).reason,'fishing-completion-replay');
  const view=await f.make().inspect(alice);
  assert.equal(view.revision,1);assert.deepEqual(view.backpack.stacks,[{id,item:'fixture-fish',quantity:1}]);
});
test('fishing settlement stacks eligible items and enforces the stack limit',async()=>{
  const f=fishingFixture(), store=f.make();await store.initialize('initialize_alpha');
  for(let i=0;i<4;i++){const id='fishing_completion_00'+i;f.allow(id);assert.equal((await store.settleFishingCatch(alice,id)).ok,true)}
  assert.deepEqual((await store.inspect(alice)).backpack.stacks.map(x=>x.quantity),[3,1]);
});
test('unknown, wrong-account, forged quantity and non-server catch proofs cannot award items',async()=>{
  const f=fishingFixture(),store=f.make(),id='fishing_completion_001';await store.initialize('initialize_alpha');
  await store.initialize('initialize_bravo');
  assert.equal((await store.settleFishingCatch(alice,id)).ok,false);
  f.allow(id);assert.equal((await store.settleFishingCatch(bob,id)).ok,false);
  f.allow(id,{quantity:2});assert.equal((await store.settleFishingCatch(alice,id)).ok,false);
  f.allow(id,{source:'client'});assert.equal((await store.settleFishingCatch(alice,id)).ok,false);
  assert.equal((await store.inspect(alice)).backpack.occupied,0);
  assert.equal((await store.inspect(bob)).backpack.occupied,0);
});
test('full backpack rejects catch without consuming completion; freeing space permits retry',async()=>{
  const f=fishingFixture([stone,rope]),store=f.make(),id='fishing_completion_001';
  await store.initialize('initialize_alpha');f.allow(id);
  assert.equal((await store.settleFishingCatch(alice,id)).reason,'storage-destination-full');
  assert.equal((await store.transfer(alice,f.permit(alice,'fishing_free_space',rope.id))).ok,true);
  assert.equal((await store.settleFishingCatch(alice,id)).ok,true);
  assert.equal((await store.inspect(alice)).backpack.grams,24500);
});
test('revoked owner during fishing write rolls back item, revision and completion receipt',async()=>{
  const f=fishingFixture(),store=f.make(),id='fishing_completion_001';await store.initialize('initialize_alpha');f.allow(id);
  f.afterWrite(()=>f.owners.delete(alice));
  assert.equal((await store.settleFishingCatch(alice,id)).reason,'personal-storage-unavailable');
  f.afterWrite(null);f.owners.set(alice,A);
  const reopened=f.make();assert.equal((await reopened.inspect(alice)).revision,0);
  assert.equal((await reopened.inspect(alice)).backpack.occupied,0);
  assert.equal((await reopened.settleFishingCatch(alice,id)).ok,true);
});
test('catch receipt survives session replacement and denies cross-session replay',async()=>{
  const f=fishingFixture(),store=f.make(),id='fishing_completion_001';await store.initialize('initialize_alpha');f.allow(id);
  assert.equal((await store.settleFishingCatch(alice,id)).ok,true);
  f.owners.delete(alice);f.owners.set(bob,A);f.allow(id,{sessionId:bob});
  assert.equal((await f.make().settleFishingCatch(bob,id)).reason,'fishing-completion-replay');
});

test('composed death and respawn enforce expected identity and revision and roll back with outer transaction',async()=>{
 const f=deathFixture(),inventory=f.make(),storage=f.options.storage;
 f.seed('initialize_alpha',A,[stone,rope]);
 assert.ok((await inventory.initialize('initialize_alpha')).ok);
 assert.equal((await storage.transaction(tx=>inventory.dropOnDeathInTransaction(tx,f.deathId,{accountId:B,revision:0}))).reason,'death-loot-state-denied');
 assert.equal((await storage.transaction(tx=>inventory.dropOnDeathInTransaction(tx,f.deathId,{accountId:A,revision:1}))).reason,'death-loot-state-denied');
 await assert.rejects(storage.transaction(async tx=>{
  assert.ok((await inventory.dropOnDeathInTransaction(tx,f.deathId,{accountId:A,revision:0})).ok);
  await tx.put('test:hp-checkpoint',0);
  throw Error('outer checkpoint failure');
 }),/outer checkpoint failure/);
 assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[stone,rope]);
 assert.equal(await storage.transaction(tx=>tx.get('test:hp-checkpoint')),undefined);
 assert.ok((await storage.transaction(async tx=>{
  const result=await inventory.dropOnDeathInTransaction(tx,f.deathId,{accountId:A,revision:0});
  if(!result.ok)throw Error(result.reason);
  await tx.put('test:hp-checkpoint',0);
  return result;
 })).ok);
 assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[rope]);
 f.spawn(true);
 assert.equal((await storage.transaction(tx=>inventory.respawnAfterDeathInTransaction(tx,f.deathId,{accountId:A,revision:0}))).reason,'death-respawn-denied');
 await assert.rejects(storage.transaction(async tx=>{
  assert.ok((await inventory.respawnAfterDeathInTransaction(tx,f.deathId,{accountId:A,revision:1})).ok);
  await tx.put('test:hp-checkpoint',500);
  throw Error('outer respawn failure');
 }),/outer respawn failure/);
 assert.equal(await storage.transaction(tx=>tx.get('test:hp-checkpoint')),0);
 assert.equal((await inventory.inspect(alice)).revision,1);
 assert.ok((await storage.transaction(async tx=>{
  const result=await inventory.respawnAfterDeathInTransaction(tx,f.deathId,{accountId:A,revision:1});
  if(!result.ok)throw Error(result.reason);
  await tx.put('test:hp-checkpoint',500);
  return result;
 })).ok);
 assert.equal(await storage.transaction(tx=>tx.get('test:hp-checkpoint')),500);
 assert.equal((await inventory.inspect(alice)).revision,2);
 assert.equal((await inventory.respawnAfterDeath(f.deathId)).reason,'death-respawn-denied');
});

test('composed death rejects a proof for a different lethal transition',async()=>{
 const f=deathFixture(),inventory=f.make(),storage=f.options.storage;
 f.seed('initialize_alpha',A,[stone,rope]);
 assert.ok((await inventory.initialize('initialize_alpha')).ok);
 const transition={atMs:5000,cause:'drowning',position:{x:20,y:0,z:40}};
 const expected={accountId:A,revision:0,transition};
 for(const bad of [null,{...transition,atMs:4999},{...transition,cause:'fall'},
  {...transition,position:{x:21,y:0,z:40}},{...transition,position:null}]){
  assert.equal((await storage.transaction(tx=>inventory.dropOnDeathInTransaction(tx,f.deathId,{...expected,transition:bad}))).reason,'death-loot-transition-mismatch');
 }
 assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[stone,rope]);
 assert.equal((await inventory.inspect(alice)).revision,0);
 assert.ok((await storage.transaction(tx=>inventory.dropOnDeathInTransaction(tx,f.deathId,expected))).ok);
 assert.deepEqual((await inventory.inspect(alice)).backpack.stacks,[rope]);
});


test('trusted lifecycle snapshot survives session replacement, death and respawn',async()=>{
 const f=deathFixture(),inventory=f.make(),storage=f.options.storage;
 const read=(session)=>storage.transaction(tx=>f.make().lifecycleSnapshotInTransaction(tx,session));
 f.seed('initialize_alpha',A,[stone,rope]);
 assert.equal(await read(alice),null);
 assert.ok((await inventory.initialize('initialize_alpha')).ok);
 assert.deepEqual(await read(alice),{accountId:A,revision:0,deathId:null,deathAtMs:null});
 assert.ok((await inventory.dropOnDeath(f.deathId)).ok);
 f.owners.delete(alice); f.owners.set(bob,A);
 assert.equal(await read(alice),null);
 assert.deepEqual(await read(bob),{accountId:A,revision:1,deathId:f.deathId,deathAtMs:5000});
 assert.equal(await storage.transaction(tx=>f.make().combatTargetSnapshotInTransaction(tx,bob)),null);
 f.spawn(true);
 assert.ok((await f.make().respawnAfterDeath(f.deathId)).ok);
 assert.deepEqual(await read(bob),{accountId:A,revision:2,deathId:null,deathAtMs:null});
});

test('trusted lifecycle snapshot denies changed session ownership during read',async()=>{
 const f=deathFixture(),inventory=f.make();
 f.seed('initialize_alpha',A,[stone,rope]);
 assert.ok((await inventory.initialize('initialize_alpha')).ok);
 const result=await f.options.storage.transaction(tx=>inventory.lifecycleSnapshotInTransaction({
  async get(key){const value=await tx.get(key);f.owners.set(alice,B);return value;}
 },alice));
 assert.equal(result,null);
});
