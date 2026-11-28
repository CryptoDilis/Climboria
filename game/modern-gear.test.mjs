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
