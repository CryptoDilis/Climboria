// Pure modern weapon enhancement policy. No ownership, randomness, debit or mutation authority.
import { modernItem, enhancementBonus, enhancementTerms } from '../modern-gear.mjs';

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

// Internal candidate only: caller must supply a trusted, independently derived
// zero-based roll, verified ownership/revision and atomic material/CP effects.
// Do not wire to an untrusted request or treat a result as a committed attempt.
export function evaluateWeaponEnhancement(itemId, level, trustedRoll) {
  const quote = quoteWeaponEnhancement(itemId, level);
  if (!quote || !Number.isSafeInteger(trustedRoll) || trustedRoll < 0 || trustedRoll >= 10000) return null;
  const success = trustedRoll < quote.chanceBasisPoints;
  // Higher-tier destruction, downgrade and durability loss remain unapproved.
  return Object.freeze({
    success, costCp: quote.costCp,
    result: success ? quote.next : quote.current,
  });
}
