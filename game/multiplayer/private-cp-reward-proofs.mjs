// Private adapter: committed activity facts and a dedicated stable server key determine CP rolls.
import { CP_RATES } from './private-cp-economy.mjs';

const ROOM = 'preview-cp-economy-fixture';
const BUCKETS = 10_000;
const ACCEPT_BELOW = Math.floor(2 ** 32 / BUCKETS) * BUCKETS;
const idOk = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(value);

export async function createPrivateCpRewardProofs({ roomId, serverKey, resolveCompletion } = {}) {
  if (roomId !== ROOM || !(serverKey instanceof Uint8Array) || serverKey.byteLength < 32 ||
      typeof resolveCompletion !== 'function') throw Error('Explicit private CP reward proof authority required');

  const key = await crypto.subtle.importKey('raw', serverKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const cache = new Map(), encoder = new TextEncoder();

  function committedFact(session, completionId) {
    const p = resolveCompletion(session, completionId, ROOM);
    if (p?.roomId !== ROOM || p.sessionId !== session || p.completionId !== completionId ||
        !idOk(p.accountId) || p.actorType !== 'player' || p.registered !== true ||
        p.verified !== true || p.committed !== true || p.eligible !== true || !Object.hasOwn(CP_RATES, p.activity))
      return null;
    return { accountId: p.accountId, activity: p.activity };
  }

  async function roll(completionId, fact, purpose) {
    // Domain-separated rejection sampling avoids modulo bias and remains stable on a same-key restart.
    for (let attempt = 0; attempt < 16; attempt++) {
      const domain = ['climboria-cp-roll-v1', ROOM, completionId, fact.accountId, fact.activity, purpose, attempt];
      const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify(domain)));
      const view = new DataView(digest);
      for (let offset = 0; offset < view.byteLength; offset += 4) {
        const value = view.getUint32(offset, false);
        if (value < ACCEPT_BELOW) return value % BUCKETS;
      }
    }
    throw Error('CP roll unavailable');
  }

  function resolveEarn(session, completionId, requestedRoom) {
    if (requestedRoom !== ROOM || !idOk(session) || !idOk(completionId)) return null;
    const proof = cache.get(completionId), actual = committedFact(session, completionId);
    if (proof?.sessionId !== session || !actual || proof.accountId !== actual.accountId ||
        proof.activity !== actual.activity) return null;
    return proof;
  }

  // The caller prepares after a durable server result, then calls the existing CP ledger.
  // No outcome is returned to a player before the ledger consumes the completion.
  async function prepare(session, completionId) {
    if (!idOk(session) || !idOk(completionId)) return false;
    const fact = committedFact(session, completionId);
    if (!fact) return false;
    if (resolveEarn(session, completionId, ROOM)) return true;
    const [chanceRoll, amountRoll] = await Promise.all([
      roll(completionId, fact, 'chance'), roll(completionId, fact, 'amount'),
    ]);
    const latest = committedFact(session, completionId);
    if (!latest || latest.accountId !== fact.accountId || latest.activity !== fact.activity) return false;
    cache.delete(completionId);
    if (cache.size >= 256) cache.delete(cache.keys().next().value);
    cache.set(completionId, Object.freeze({ ...fact, roomId: ROOM, sessionId: session, completionId,
      verified: true, actorType: 'player', chanceRoll, amountRoll }));
    return true;
  }

  return Object.freeze({ prepare, resolveEarn, reviewedForProduction: false });
}
