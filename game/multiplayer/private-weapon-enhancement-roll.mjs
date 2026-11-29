// Server-only candidate. No public route, debit, item mutation or receipt authority.
const ROOM = 'preview-weapon-enhancement-fixture';
const BUCKETS = 10_000;
const LIMIT = Math.floor(2 ** 32 / BUCKETS) * BUCKETS;
const idOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(v);
const itemOk = v => typeof v === 'string' && /^[a-z][a-z0-9-]{1,63}$/.test(v);

export async function createPrivateWeaponEnhancementRoll({roomId, serverKey, resolveAttempt} = {}) {
  if (roomId !== ROOM || !(serverKey instanceof Uint8Array) || serverKey.length !== 32 ||
      typeof resolveAttempt !== 'function') throw Error('Explicit private enhancement roll authority required');
  const key = await crypto.subtle.importKey('raw', serverKey, {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const encoder = new TextEncoder();
  function fact(sessionId, attemptId) {
    const p = resolveAttempt(sessionId, attemptId, ROOM);
    if (p?.roomId !== ROOM || p.sessionId !== sessionId || p.attemptId !== attemptId ||
        p.registered !== true || p.actorType !== 'player' || p.verified !== true || p.committed !== true ||
        !idOk(p.accountId) || !idOk(p.stackId) || !itemOk(p.itemId) ||
        !Number.isSafeInteger(p.level) || p.level < 0 || p.level >= 15 ||
        !Number.isSafeInteger(p.revision) || p.revision < 0) return null;
    return [p.accountId, p.stackId, p.itemId, p.level, p.revision];
  }
  // Session is deliberately excluded from the HMAC domain so reconnect cannot reroll.
  // The committed intent must be immutable, unique, and reserved before derivation;
  // callers must never disclose a roll before atomic consumption of the attempt.
  async function derive(sessionId, attemptId) {
    if (!idOk(sessionId) || !idOk(attemptId)) return null;
    const bound = fact(sessionId, attemptId);
    if (!bound) return null;
    const encoded = JSON.stringify(bound);
    for (let counter = 0; counter < 16; counter++) {
      const domain = JSON.stringify(['climboria-weapon-enhancement-roll-v1', ROOM, attemptId, ...bound, counter]);
      const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(domain));
      if (JSON.stringify(fact(sessionId, attemptId)) !== encoded) return null;
      const view = new DataView(bytes);
      for (let offset = 0; offset < view.byteLength; offset += 4) {
        const n = view.getUint32(offset, false);
        if (n < LIMIT) return Object.freeze({attemptId, accountId:bound[0], stackId:bound[1],
          itemId:bound[2], level:bound[3], revision:bound[4], roll:n % BUCKETS});
      }
    }
    return null;
  }
  return Object.freeze({derive, reviewedForProduction:false});
}
