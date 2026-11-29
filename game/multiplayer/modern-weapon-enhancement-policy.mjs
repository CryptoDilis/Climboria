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
