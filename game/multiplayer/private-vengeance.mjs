// Private Game policy. Trusted room adapters supply combat facts, collision, and atomic effects.
import { inSanctuarySafeZone } from './server-authority-rules.mjs';

const ROOM = 'preview-vengeance-fixture';
const PREFIX = 'game:private:vengeance:v1:';
const EFFECT_DENIED = new Error('Vengeance effect denied');
const idOk = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(value);
const pointOk = p => p && [p.x, p.y, p.z].every(value => Number.isFinite(value) && Math.abs(value) < 50_000);
const deny = reason => ({ ok: false, reason });
const position = ({ x, y, z }) => ({ x, y, z });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const historyKey = (account, target) => PREFIX + 'history:' + account + ':' + target;
const receiptKey = id => PREFIX + 'activation:' + id;

export function createPrivateVengeance({
  roomId, storage, resolveViewer, resolveDefeat, resolveActivation,
  landingCandidates, landingClear, applyActivation,
} = {}) {
  if (roomId !== ROOM || typeof storage?.transaction !== 'function' ||
      [resolveViewer, resolveDefeat, resolveActivation, landingCandidates, landingClear, applyActivation]
        .some(fn => typeof fn !== 'function')) throw Error('Explicit private vengeance authority required');
  let unavailable = false;
  async function transaction(run) {
    if (unavailable) return deny('vengeance-storage-unavailable');
    try { return await storage.transaction(run); }
    catch (error) {
      if (error === EFFECT_DENIED) return deny('vengeance-effect-denied');
      unavailable = true;
      return deny('vengeance-storage-unavailable');
    }
  }
  function owner(session) {
    const proof = resolveViewer(session, ROOM);
    return proof?.sessionId === session && proof.roomId === ROOM && proof.registered === true &&
      proof.actorType === 'player' && idOk(proof.accountId) ? proof.accountId : null;
  }
  function defeat(eventId) {
    const data = resolveDefeat(eventId, ROOM);
    return data?.roomId === ROOM && data.eventId === eventId && data.verified === true &&
      data.victimRegistered === true && data.killerRegistered === true &&
      idOk(data.victimAccountId) && idOk(data.killerAccountId) && data.victimAccountId !== data.killerAccountId
      ? { victim: data.victimAccountId, killer: data.killerAccountId } : null;
  }
  async function recordDefeat(eventId) {
    if (!idOk(eventId)) return deny('invalid-vengeance-intent');
    return transaction(async tx => {
      const proof = defeat(eventId);
      if (!proof) return deny('vengeance-defeat-denied');
      const receipt = PREFIX + 'defeat:' + eventId;
      if (await tx.get(receipt) !== undefined) return deny('vengeance-defeat-replay');
      const key = historyKey(proof.victim, proof.killer);
      const existing = await tx.get(key);
      if (existing !== undefined && existing !== true) return deny('invalid-vengeance-state');
      await tx.put(key, true);
      await tx.put(receipt, proof);
      if (JSON.stringify(defeat(eventId)) !== JSON.stringify(proof)) throw Error('Defeat authority changed');
      return { ok: true };
    });
  }
  async function hasHistory(session, target) {
    if (!idOk(session) || !idOk(target)) return deny('invalid-vengeance-intent');
    return transaction(async tx => {
      const account = owner(session);
      if (!account) return deny('vengeance-owner-denied');
      const eligible = await tx.get(historyKey(account, target)) === true;
      return owner(session) === account ? { ok: true, eligible } : deny('vengeance-owner-denied');
    });
  }
  function activationProof(session, orderId, targetId, account) {
    const proof = resolveActivation(session, orderId, ROOM);
    const target = proof?.target;
    if (owner(session) !== account || proof?.roomId !== ROOM || proof.sessionId !== session ||
        proof.orderId !== orderId || proof.initiatorAccountId !== account ||
        !['vengeance-stone', 'vengeance-pact-stone'].includes(proof.stone) ||
        target?.accountId !== targetId || target.online !== true || target.alive !== true ||
        target.registered !== true || target.roomId !== ROOM || !pointOk(target.position) ||
        inSanctuarySafeZone(target.position) || !Number.isSafeInteger(target.revision) || target.revision < 0 ||
        !Array.isArray(proof.members) || !proof.members.length ||
        (proof.stone === 'vengeance-stone' && proof.members.length !== 1)) return null;

    const members = proof.members.map(member =>
      member?.roomId === ROOM && idOk(member.accountId) && member.accountId !== targetId &&
      member.alive === true && member.online === true && member.registered === true &&
      (member.accountId === account || member.consented === true) && Number.isSafeInteger(member.revision) && member.revision >= 0
      ? { accountId: member.accountId, revision: member.revision } : null);
    if (members.some(member => member === null) || members[0].accountId !== account ||
        new Set(members.map(member => member.accountId)).size !== members.length) return null;
    return { stone: proof.stone, target: { position: position(target.position), revision: target.revision }, members };
  }
  function planLanding(proof) {
    const candidates = landingCandidates(proof.target.position, ROOM);
    if (!Array.isArray(candidates) || candidates.length > 64) return null;
    const nearest = candidates.filter(pointOk).sort((a, b) => distance(a, proof.target.position) - distance(b, proof.target.position));
    const plan = [];
    for (const member of proof.members) {
      const safe = nearest.find(candidate => !inSanctuarySafeZone(candidate) &&
        !plan.some(entry => distance(entry.position, candidate) === 0) &&
        landingClear(member.accountId, candidate, proof.target.position, plan, ROOM) === true);
      if (!safe) return null;
      plan.push({ accountId: member.accountId, revision: member.revision, position: position(safe) });
    }
    return plan;
  }
  async function activate(session, orderId, targetId) {
    if (!idOk(session) || !idOk(orderId) || !idOk(targetId)) return deny('invalid-vengeance-intent');
    return transaction(async tx => {
      const account = owner(session);
      if (!account || account === targetId) return deny('vengeance-owner-denied');
      if (await tx.get(receiptKey(orderId)) !== undefined) return deny('vengeance-replay');
      const proof = activationProof(session, orderId, targetId, account);
      if (!proof) return deny('vengeance-target-or-party-unavailable');
      for (const member of proof.members) {
        if (await tx.get(historyKey(member.accountId, targetId)) !== true) return deny('vengeance-ineligible');
      }
      const plan = planLanding(proof);
      if (!plan) return deny('vengeance-no-safe-landing');
      const stillValid = () =>
        JSON.stringify(activationProof(session, orderId, targetId, account)) === JSON.stringify(proof) &&
        JSON.stringify(planLanding(proof)) === JSON.stringify(plan);
      if (!stillValid()) return deny('vengeance-authority-changed');
      const effect = await applyActivation(tx, { orderId, accountId: account, stone: proof.stone, plan });
      // The adapter participates in this transaction. Any failed effect must roll back all staged writes.
      if (effect !== true || !stillValid()) throw EFFECT_DENIED;
      await tx.put(receiptKey(orderId), { account, targetId, moved: plan.length });
      if (!stillValid()) throw EFFECT_DENIED;
      return { ok: true, moved: plan.length };
    });
  }

  return Object.freeze({ recordDefeat, hasHistory, activate, reviewedForProduction: false });
}
