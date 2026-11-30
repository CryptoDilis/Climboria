// Pure modern weapon enhancement policy. No ownership, randomness, debit or mutation authority.
import { quoteWeaponEnhancement } from '../modern-gear.mjs';
export { weaponEnhancementStats, quoteWeaponEnhancement } from '../modern-gear.mjs';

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

export const WEAPON_ENHANCEMENT_HISTORY_LIMIT = 5;

export function validWeaponEnhancementHistory(itemId, level, history) {
  if (!Array.isArray(history) || !history.length || history.length > WEAPON_ENHANCEMENT_HISTORY_LIMIT) return false;
  return history.every((entry,index) => {
    const quote = quoteWeaponEnhancement(itemId, entry?.previousLevel);
    return quote && typeof entry.success === 'boolean' && entry.costCp === quote.costCp &&
      entry.level === entry.previousLevel + Number(entry.success) &&
      entry.level === (index ? history[index - 1].previousLevel : level) &&
      Number.isSafeInteger(entry.atMs) && entry.atMs >= 0 && entry.atMs <= 8.64e15;
  });
}
