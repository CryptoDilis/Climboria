// Game catalog and approved initial enhancement terms. No ownership or purchase authority.
export const MODERN_RARITIES = Object.freeze([
  'Standard', 'Improved', 'Advanced', 'Elite', 'Prototype', 'Signature', 'Masterwork',
]);
export const MAX_GEAR_ENHANCEMENT = 15;

const weapons = [
  ['Butterfly Knife', 22, 'very fast', 300],
  ['Ice Pick', 28, 'fast', 400],
  ['Brass Knuckles', 18, 'very fast', 400],
  ['Combat Knife', 30, 'fast', 500],
  ['Escrima Sticks', 25, 'very fast', 800],
  ['Security Baton', 32, 'fast', 900],
  ['Tactical Baton', 38, 'medium', 1200],
  ['Rope Whip', 24, 'fast', 700],
  ['Baseball Bat', 45, 'medium', 1100],
  ['Aluminum Bat', 52, 'medium', 1300],
  ['Crowbar', 48, 'medium', 2000],
  ['Claw Hammer', 35, 'medium', 800],
  ['Pipe Wrench', 55, 'slow', 2500],
  ['Heavy Hammer', 65, 'very slow', 4000],
].map(([name, damage, speed, weightGrams]) => ({ name, kind: 'weapon', damage, speed, weightGrams }));

const shields = [
  ['Riot Shield', 35, 3000],
  ['Tactical Shield', 55, 6000],
  ['Heavy Tactical Shield', 75, 10_000],
].map(([name, blockPercent, weightGrams]) => ({ name, kind: 'shield', blockPercent, weightGrams }));

// Delegated initial balance, not a playtested or active combat/ownership policy.
// Defense is a rating, not a percentage of incoming damage.
// Secondary resistance values are provisional abstract ratings, not percentages.
// They do not scale with enhancement until a separate secondary cap is reviewed.
const clothing = [
  ['Baseball Cap', 'head', 100, 1, 0, 1, 0], ['Beanie', 'head', 80, 1, 0, 1, 0],
  ['Tactical Helmet', 'head', 1400, 12, 10, 8, 6], ['Climbing Helmet', 'head', 350, 5, 8, 3, 1],
  ['T-Shirt', 'upper-body', 180, 1, 0, 1, 0], ['Longsleeve Shirt', 'upper-body', 250, 2, 1, 2, 0],
  ['Hoodie', 'upper-body', 650, 3, 2, 3, 0], ['Expedition Jacket', 'upper-body', 1100, 6, 3, 5, 1],
  ['Tactical Vest', 'upper-body', 2500, 15, 8, 10, 8],
  ['Cargo Pants', 'lower-body', 550, 3, 2, 3, 1], ['Tactical Pants', 'lower-body', 850, 7, 4, 6, 2],
  ['Shorts', 'lower-body', 250, 1, 0, 1, 0], ['Joggers', 'lower-body', 400, 2, 1, 2, 0],
  ['Tactical Gloves', 'hands', 200, 4, 3, 5, 2], ['Work Gloves', 'hands', 150, 2, 1, 4, 1],
  ['Trail Shoes', 'feet', 750, 3, 3, 3, 1], ['Expedition Boots', 'feet', 1500, 6, 5, 5, 3],
].map(([name, slot, weightGrams, defenseRating, impactResistanceRating, cutResistanceRating, pierceResistanceRating]) =>
  ({ name, kind: 'clothing', slot, weightGrams, defenseRating, impactResistanceRating, cutResistanceRating, pierceResistanceRating }));

// Provisional initial balance. Luck+ is an abstract rating, NOT a percentage,
// currency multiplier, combat bonus or authority to grant any reward.
// Ordinary accessories without an authored effect retain zero Luck+.
const accessories = [
  ['Lucky Ring', 'ring', 12, 2], ['Silver Necklace', 'necklace', 25, 0],
  ['Gold Bracelet', 'bracelet', 35, 0], ['Tactical Watch', 'other', 90, 0],
  ['Dog Tag', 'necklace', 30, 0], ['Sports Wristband', 'bracelet', 20, 0],
  ['Lucky Pendant', 'necklace', 45, 3], ['Survival Bracelet', 'bracelet', 65, 0],
  ['Premium Sunglasses', 'other', 40, 0], ['Utility Belt', 'other', 350, 0],
].map(([name, slot, weightGrams, luckRating]) => ({ name, kind: 'accessory', slot, weightGrams, luckRating }));

// Initial inventory balance proposal. Each weight is per game inventory unit,
// not a real-world commodity unit, mint amount, drop probability or recipe.
const materials = [
  ['Scrap Metal', 'metal', 250], ['Iron Ore', 'ore', 500], ['Copper Ore', 'ore', 500],
  ['Steel Plate', 'metal', 750], ['Aluminum Alloy', 'metal', 350],
  ['Cotton Fiber', 'textile', 50], ['Nylon Fabric', 'textile', 100], ['Leather', 'textile', 200],
  ['Rubber', 'polymer', 150], ['Carbon Fiber', 'composite', 100], ['Reinforced Polymer', 'polymer', 250],
  ['Silver', 'precious-metal', 50], ['Gold', 'precious-metal', 50],
  ['Industrial Adhesive', 'consumable', 100], ['Synthetic Rope', 'textile', 300],
].map(([name, materialCategory, weightGrams]) => ({ name, kind: 'material', materialCategory, weightGrams }));


export const MODERN_ITEMS = Object.freeze([...weapons, ...shields, ...clothing, ...accessories, ...materials]
  .map(item => Object.freeze({ id: item.name.toLowerCase().replaceAll(' ', '-'), ...item })));
const byId = new Map(MODERN_ITEMS.map(item => [item.id, item]));
export function modernItem(id) {
  return byId.get(id) ?? null;
}

const primaryStatBonus = Object.freeze([0, 2, 4, 6, 9, 12, 16, 20, 25, 30, 36, 43, 51, 60, 70, 85]);
const cpCost = Object.freeze([10, 10, 10, 25, 25, 50, 50, 100, 100, 250, 500, 1000, 2500, 5000, 10000]);
const chance = Object.freeze([10000, 10000, 10000, 9000, 9000, 7500, 7500, 5500, 5500, 4000, 3000, 2000, 1000, 500, 100]);
function validLevel(level) {
  return Number.isSafeInteger(level) && level >= 0 && level <= MAX_GEAR_ENHANCEMENT;
}

export function enhancementBonus(level) {
  return validLevel(level) ? primaryStatBonus[level] : null;
}

export function enhancementTerms(currentLevel) {
  if (!validLevel(currentLevel) || currentLevel === MAX_GEAR_ENHANCEMENT) return null;
  return { level: currentLevel + 1, costCp: cpCost[currentLevel], chanceBasisPoints: chance[currentLevel],
    primaryStatBonusPercent: primaryStatBonus[currentLevel + 1] };
}

export function weaponEnhancementStats(itemId, level) {
  const item = modernItem(itemId);
  const bonusPercent = enhancementBonus(level);
  if (item?.kind !== 'weapon' || bonusPercent === null) return null;
  // Exact hundredths avoid floating point rounding and preserve authored base damage.
  return Object.freeze({
    itemId: item.id, level, baseDamage: item.damage, bonusPercent,
    damageHundredths: item.damage * (100 + bonusPercent),
    weightGrams: item.weightGrams, speed: item.speed,
  });
}

export function quoteWeaponEnhancement(itemId, level) {
  const current = weaponEnhancementStats(itemId, level);
  const terms = enhancementTerms(level);
  if (!current || !terms) return null;
  return Object.freeze({
    current, next: weaponEnhancementStats(itemId, terms.level),
    costCp: terms.costCp, chanceBasisPoints: terms.chanceBasisPoints,
  });
}


// Initial balance preview only: enhancement scales the primary defense rating.
// No change to movement, secondary resistance, durability or damage reduction.
export function clothingEnhancementStats(itemId, level) {
  const item = modernItem(itemId);
  const bonusPercent = enhancementBonus(level);
  if (item?.kind !== 'clothing' || bonusPercent === null) return null;
  return Object.freeze({itemId:item.id, slot:item.slot, level,
    baseDefenseRating:item.defenseRating, bonusPercent,
    defenseRatingHundredths:item.defenseRating*(100+bonusPercent), weightGrams:item.weightGrams});
}

// Read-only loadout planning. Only the three explicitly named accessory slots
// are currently supported. "other" awaits slot design and cannot stack effects.
// No ownership, equip, drop, CP, crypto or combat authority.
export function accessoryLuckPreview(loadout = []) {
  if (!Array.isArray(loadout) || loadout.length > 3) return null;
  const slots = new Set();
  let luckRating = 0, weightGrams = 0;
  for (const id of loadout) {
    const item = modernItem(id);
    if (item?.kind !== 'accessory' || !['ring','necklace','bracelet'].includes(item.slot) ||
        slots.has(item.slot)) return null;
    slots.add(item.slot);
    luckRating += item.luckRating;
    weightGrams += item.weightGrams;
  }
  return Object.freeze({luckRating, weightGrams, equippedSlots:slots.size});
}


// Initial shield balance proposal, NOT an active mitigation formula.
// Preserve the authored base block and tier ordering. The shared progression
// curve drives at most ten percentage points of additional preview block.
// Actual block eligibility, stamina costs, timing and damage composition await
// reviewed combat authority. This function must not authorize any hit.
export const SHIELD_PREVIEW_CAP_BPS = 8500;
export function shieldEnhancementPreview(itemId, level) {
  const item = modernItem(itemId);
  const bonus = enhancementBonus(level);
  if (item?.kind !== 'shield' || bonus === null) return null;
  const baseBlockBasisPoints = item.blockPercent * 100;
  const bonusBlockBasisPoints = Math.floor(bonus * 1000 / 85);
  const blockBasisPoints = Math.min(SHIELD_PREVIEW_CAP_BPS, baseBlockBasisPoints + bonusBlockBasisPoints);
  return Object.freeze({itemId:item.id, level, baseBlockBasisPoints,
    blockBasisPoints, addedBlockBasisPoints:blockBasisPoints-baseBlockBasisPoints,
    weightGrams:item.weightGrams});
}

// Read-only materials planning. Canonical inventory limits and ownership are
// enforced elsewhere. This cannot grant inventory or authorize a recipe.
export function materialWeightPreview(itemId, quantity) {
  const item = modernItem(itemId);
  if (item?.kind !== 'material' || !Number.isSafeInteger(quantity) ||
      quantity < 1 || quantity > 10000) return null;
  return Object.freeze({itemId:item.id, quantity, materialCategory:item.materialCategory,
    unitWeightGrams:item.weightGrams, totalWeightGrams:item.weightGrams*quantity});
}
