import assert from 'node:assert/strict';
import test from 'node:test';
import { MODERN_ITEMS, MODERN_RARITIES, MAX_GEAR_ENHANCEMENT, modernItem, enhancementBonus, enhancementTerms } from './modern-gear.mjs';

test('the modern roster uses stable exact IDs and only authored stats', () => {
  assert.equal(new Set(MODERN_ITEMS.map(item => item.id)).size, MODERN_ITEMS.length);
  assert.equal(MODERN_ITEMS.filter(item => item.kind === 'weapon').length, 14);
  assert.deepEqual(modernItem('claw-hammer'), {
    id:'claw-hammer', name:'Claw Hammer', kind:'weapon', damage:35, speed:'medium', weightGrams:800,
  });
  assert.deepEqual(modernItem('heavy-tactical-shield'), {
    id:'heavy-tactical-shield', name:'Heavy Tactical Shield', kind:'shield', blockPercent:75, weightGrams:10_000,
  });
  assert.equal(modernItem('climbing-helmet').slot,'head');
  assert.equal(modernItem('lucky-ring').damage,undefined);
  for (const id of ['pistol','sword','fire-staff','toString']) assert.equal(modernItem(id),null);
});

test('rarity and enhancement terms honor the designed +15 ceiling and rates', () => {
  assert.deepEqual(MODERN_RARITIES,['Standard','Improved','Advanced','Elite','Prototype','Signature','Masterwork']);
  assert.equal(MAX_GEAR_ENHANCEMENT,15);
  assert.equal(enhancementBonus(0),0);
  assert.equal(enhancementBonus(15),85);
  assert.deepEqual(enhancementTerms(3),{level:4,costCp:25,chanceBasisPoints:9000,primaryStatBonusPercent:9});
  assert.deepEqual(enhancementTerms(14),{level:15,costCp:10000,chanceBasisPoints:100,primaryStatBonusPercent:85});
  for (const level of [15,16,-1,2.5,'2',NaN]) assert.equal(enhancementTerms(level),null);
});

import { weaponEnhancementStats, quoteWeaponEnhancement, evaluateWeaponEnhancement } from './multiplayer/modern-weapon-enhancement-policy.mjs';

test('modern weapon enhancement derives exact authored damage for every weapon and level', () => {
  const bonuses = [0,2,4,6,9,12,16,20,25,30,36,43,51,60,70,85];
  for (const weapon of MODERN_ITEMS.filter(item => item.kind === 'weapon')) {
    for (let level = 0; level <= 15; level++) {
      const stats = weaponEnhancementStats(weapon.id, level);
      assert.equal(stats.damageHundredths, weapon.damage * (100 + bonuses[level]));
      assert.equal(stats.weightGrams, weapon.weightGrams);
      assert.equal(stats.speed, weapon.speed);
      assert.ok(Object.isFrozen(stats));
    }
  }
  assert.equal(weaponEnhancementStats('baseball-bat', 15).damageHundredths, 8325);
  assert.equal(weaponEnhancementStats('butterfly-knife', 15).damageHundredths, 4070);
});

test('weapon enhancement quotes and internal outcomes match every cost and probability boundary', () => {
  const costs = [10,10,10,25,25,50,50,100,100,250,500,1000,2500,5000,10000];
  const chances = [10000,10000,10000,9000,9000,7500,7500,5500,5500,4000,3000,2000,1000,500,100];
  for (let level = 0; level < 15; level++) {
    const quote = quoteWeaponEnhancement('baseball-bat', level);
    assert.equal(quote.costCp, costs[level]);
    assert.equal(quote.chanceBasisPoints, chances[level]);
    assert.equal(quote.next.level, level + 1);
    const win = evaluateWeaponEnhancement('baseball-bat', level, chances[level] - 1);
    assert.equal(win.success, true);
    assert.equal(win.costCp, costs[level]);
    assert.deepEqual(win.result, quote.next);
    if (chances[level] < 10000) {
      const loss = evaluateWeaponEnhancement('baseball-bat', level, chances[level]);
      assert.equal(loss.success, false);
      assert.equal(loss.costCp, costs[level]);
      assert.deepEqual(loss.result, quote.current);
    }
  }
  assert.equal(quoteWeaponEnhancement('baseball-bat', 15), null);
  assert.equal(evaluateWeaponEnhancement('baseball-bat', 15, 0), null);
});

test('weapon enhancement policy fails closed on invalid inputs and unauthored stat families', () => {
  for (const id of ['riot-shield','t-shirt','lucky-ring','scrap-metal','pistol','toString',null,{}]) {
    assert.equal(weaponEnhancementStats(id, 0), null);
    assert.equal(quoteWeaponEnhancement(id, 0), null);
    assert.equal(evaluateWeaponEnhancement(id, 0, 0), null);
  }
  for (const level of [-1,16,1.5,'1',NaN,Infinity,null]) {
    assert.equal(weaponEnhancementStats('baseball-bat', level), null);
    assert.equal(quoteWeaponEnhancement('baseball-bat', level), null);
  }
  for (const roll of [-1,10000,1.5,'0',NaN,Infinity,null,undefined]) {
    assert.equal(evaluateWeaponEnhancement('baseball-bat', 0, roll), null);
  }
});


import { clothingEnhancementStats } from './modern-gear.mjs';

test('all 17 modern clothing items have positive initial weights and defense ratings in valid slots',()=>{
 const clothing=MODERN_ITEMS.filter(item=>item.kind==='clothing');
 assert.equal(clothing.length,17);
 const slots=new Set(['head','upper-body','lower-body','hands','feet']);
 for(const item of clothing){
  assert.ok(slots.has(item.slot));
  assert.ok(Number.isSafeInteger(item.weightGrams)&&item.weightGrams>0&&item.weightGrams<=100000);
  assert.ok(Number.isSafeInteger(item.defenseRating)&&item.defenseRating>0);
  assert.equal(item.damage,undefined);
  assert.equal(item.blockPercent,undefined);
 }
 assert.ok(modernItem('tactical-vest').defenseRating>modernItem('t-shirt').defenseRating);
 assert.ok(modernItem('expedition-boots').weightGrams>modernItem('trail-shoes').weightGrams);
});

test('clothing +0 to +15 scales only the initial primary defense rating',()=>{
 const bonuses=[0,2,4,6,9,12,16,20,25,30,36,43,51,60,70,85];
 for(const item of MODERN_ITEMS.filter(i=>i.kind==='clothing')){
  for(let level=0;level<=15;level++){
   const result=clothingEnhancementStats(item.id,level);
   assert.equal(result.defenseRatingHundredths,item.defenseRating*(100+bonuses[level]));
   assert.equal(result.weightGrams,item.weightGrams);
   assert.equal(result.slot,item.slot);
   assert.equal(result.damage,undefined);
   assert.equal(result.blockPercent,undefined);
   assert.ok(Object.isFrozen(result));
  }
 }
 assert.equal(clothingEnhancementStats('t-shirt',15).defenseRatingHundredths,185);
 assert.equal(clothingEnhancementStats('tactical-vest',15).defenseRatingHundredths,2775);
});

test('clothing calculation rejects unsupported item families and invalid levels',()=>{
 for(const id of ['riot-shield','baseball-bat','lucky-ring','scrap-metal','toString',null,{}])
  assert.equal(clothingEnhancementStats(id,0),null);
 for(const level of [-1,16,1.5,'1',null,undefined,NaN,Infinity])
  assert.equal(clothingEnhancementStats('t-shirt',level),null);
});


import { accessoryLuckPreview } from './modern-gear.mjs';

test('modern accessory catalog has ten bounded integer weights and explicit Luck+ ratings',()=>{
 const entries=MODERN_ITEMS.filter(i=>i.kind==='accessory');
 assert.equal(entries.length,10);
 for(const item of entries){
  assert.ok(Number.isSafeInteger(item.weightGrams)&&item.weightGrams>0&&item.weightGrams<=1000);
  assert.ok(Number.isSafeInteger(item.luckRating)&&item.luckRating>=0&&item.luckRating<=3);
  assert.equal(item.damage,undefined);
  assert.equal(item.defenseRating,undefined);
  assert.equal(item.blockPercent,undefined);
  assert.equal(item.rewardMultiplier,undefined);
 }
 assert.equal(modernItem('lucky-ring').luckRating,2);
 assert.equal(modernItem('lucky-pendant').luckRating,3);
 assert.equal(modernItem('silver-necklace').luckRating,0);
});
test('Luck+ preview is deterministic, slot-limited and never emits reward probabilities',()=>{
 assert.deepEqual(accessoryLuckPreview(),{luckRating:0,weightGrams:0,equippedSlots:0});
 const result=accessoryLuckPreview(['lucky-ring','lucky-pendant','gold-bracelet']);
 assert.deepEqual(result,{luckRating:5,weightGrams:92,equippedSlots:3});
 assert.ok(Object.isFrozen(result));
 assert.deepEqual(accessoryLuckPreview(['gold-bracelet','lucky-pendant','lucky-ring']),result);
 for(const bad of [
  ['lucky-ring','lucky-ring'],['lucky-pendant','silver-necklace'],
  ['gold-bracelet','sports-wristband'],['utility-belt'],['baseball-bat'],
  ['scrap-metal'],['toString'],[null],['lucky-ring','lucky-pendant','gold-bracelet','dog-tag'],
  null,{},'lucky-ring',
 ])assert.equal(accessoryLuckPreview(bad),null);
});
