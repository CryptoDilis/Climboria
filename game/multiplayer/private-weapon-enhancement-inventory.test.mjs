import test from 'node:test';
import assert from 'node:assert/strict';
import {planWeaponEnhancementInventory as plan} from './private-weapon-enhancement-inventory.mjs';

const accountId='account_player_alpha', weaponId='weapon_stack_0001', orderId='enhancement_order_01';
const materialA='material_stack_001', materialB='material_stack_002', spare='material_stack_003';
function fixture(level=undefined,roll=0) {
  const weapon={id:weaponId,item:'baseball-bat',quantity:1,durability:70,rarity:'Elite'};
  if (level!==undefined) weapon.enhancementLevel=level;
  const record={version:2,accountId,revision:7,bagTier:0,vaultTier:0,
    backpack:[weapon,{id:materialA,item:'scrap-metal',quantity:2},{id:materialB,item:'scrap-metal',quantity:5}],
    vault:[{id:spare,item:'scrap-metal',quantity:99}],equipment:{'main-hand':weaponId}};
  // Synthetic recipe for testing conservation only; no production recipe is approved.
  const recipe={itemId:'baseball-bat',targetLevel:(level??0)+1,materials:[{itemId:'scrap-metal',quantity:3}]};
  const intent={orderId,accountId,stackId:weaponId,revision:7,cost:level===14?10000:10};
  const proof={attemptId:orderId,accountId,stackId:weaponId,itemId:'baseball-bat',level:level??0,revision:7,roll};
  return {record,recipe,intent,proof};
}
test('legacy weapon becomes +1, consumes exact materials and preserves stack identity and metadata',()=>{
  const f=fixture(), before=structuredClone(f), r=plan(f);
  assert.equal(r.ok,true);
  assert.deepEqual(r.removedStackIds,[materialA]);
  assert.deepEqual(r.changedStackIds,[weaponId,materialB]);
  assert.equal(r.next.revision,8);
  assert.deepEqual(r.next.backpack,[{...f.record.backpack[0],enhancementLevel:1},
    {...f.record.backpack[2],quantity:4}]);
  assert.deepEqual(r.next.equipment,f.record.equipment);
  assert.deepEqual(r.next.vault,f.record.vault);
  assert.deepEqual(r.service,{itemId:'baseball-bat',previousLevel:0,level:1,success:true,revision:8});
  assert.deepEqual(f,before);
});
test('ordinary +15 failure consumes materials but never destroys, downgrades or resets the weapon',()=>{
  const f=fixture(14,100), r=plan(f);
  assert.equal(r.ok,true);
  assert.equal(r.service.success,false);
  assert.equal(r.service.level,14);
  assert.deepEqual(r.next.backpack[0],f.record.backpack[0]);
  assert.equal(r.next.backpack[1].quantity,4);
  const win=plan(fixture(14,99));
  assert.equal(win.service.level,15);
  assert.equal(win.service.success,true);
  assert.equal(plan(fixture(15,0)).ok,false);
});
test('denies stale, cross-account, mismatched item/attempt and incorrect price without a mutation plan',()=>{
  for(const mutate of [
    f=>f.intent.revision++, f=>f.record.deadBy='death_record_0001',
    f=>f.proof.accountId='account_player_bravo', f=>f.proof.attemptId='another_order_0001',
    f=>f.proof.itemId='ice-pick', f=>f.proof.stackId=materialA,
    f=>f.proof.level=1, f=>f.proof.revision++, f=>f.proof.roll=10000, f=>f.intent.cost=1,
    f=>f.record.backpack[0].enhancementLevel=null, f=>f.record.backpack[0].quantity=2,
    f=>f.record.vault.push({...f.record.backpack[0]}),
  ]) {
    const f=fixture();mutate(f);const before=structuredClone(f);
    assert.equal(plan(f).ok,false);assert.deepEqual(f,before);
  }
});
test('only trusted supported recipe materials from backpack are consumed',()=>{
  for(const mutate of [
    f=>f.recipe=null, f=>f.recipe.targetLevel=2, f=>f.recipe.materials=[],
    f=>f.recipe.materials.push({...f.recipe.materials[0]}),
    f=>f.recipe.materials[0].itemId='baseball-bat',
    f=>f.recipe.materials[0].quantity=0, f=>f.recipe.materials[0].quantity=8,
    f=>{f.record.backpack.splice(1);},
    f=>{f.record.equipment.other=materialB;},
  ]) {
    const f=fixture();mutate(f);
    assert.equal(plan(f).ok,false);
  }
});
test('stack metadata survives serialization and is used for the next quote after an ownership move',()=>{
  const first=plan(fixture());
  // Represents the existing storage system moving the complete stack, not a live transfer test.
  const moved=JSON.parse(JSON.stringify(first.next.backpack[0]));
  const f=fixture(1);f.record.backpack[0]=moved;
  f.record.accountId='account_player_bravo';f.intent.accountId=f.record.accountId;
  f.proof.accountId=f.record.accountId;
  const r=plan(f);
  assert.equal(r.ok,true);assert.equal(r.service.previousLevel,1);
  assert.equal(r.service.level,2);assert.equal(r.next.backpack[0].id,weaponId);
});
