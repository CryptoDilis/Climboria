// Private authority for one Sanctuary or remote storage transfer intent at a time.
const ROOM = 'preview-personal-storage-fixture';
const ENTRIES = new Set(['sanctuary', 'expedition-menu', 'player-profile']);
const idOk = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(value);
const timeOk = value => Number.isSafeInteger(value) && value >= 0;
const deny = reason => ({ ok: false, reason });

export function createPrivatePersonalStorageAccess({
  roomId, clock, resolveActor,
  remoteChannelMs = 10_000, combatQuietMs = 60_000, proofGraceMs = 2_000, actorFreshMs = 1_000,
} = {}) {
  const windows = [remoteChannelMs, combatQuietMs, proofGraceMs, actorFreshMs];
  if (roomId !== ROOM || typeof clock !== 'function' || typeof resolveActor !== 'function' ||
      windows.some(value => !timeOk(value) || value === 0 || value > 300_000))
    throw Error('Explicit private storage access authority required');

  const pending = new Map();
  let latestClock = 0, clockFailed = false;
  function now() {
    const current = clock();
    if (clockFailed || !timeOk(current) || current < latestClock ||
        current > Number.MAX_SAFE_INTEGER - remoteChannelMs - proofGraceMs) {
      clockFailed = true;
      pending.clear();
      return null;
    }
    latestClock = current;
    return current;
  }

  function eligibleActor(session, entry, timestamp) {
    const actor = resolveActor(session, ROOM);
    if (actor?.sessionId !== session || actor.roomId !== ROOM || !idOk(actor.accountId) ||
        actor.actorType !== 'player' || actor.registered !== true || actor.alive !== true ||
        actor.outOfCombat !== true || actor.safeMovement !== true ||
        !timeOk(actor.observedAtMs) || actor.observedAtMs > timestamp ||
        timestamp - actor.observedAtMs > actorFreshMs || !timeOk(actor.activityRevision)) return null;
    if (entry === 'sanctuary') return actor.insideSanctuary === true ? actor : null;
    if (actor.lastCombatAtMs !== null && (!timeOk(actor.lastCombatAtMs) ||
        timestamp - actor.lastCombatAtMs < combatQuietMs)) return null;
    return actor;
  }

  function begin(session, input) {
    const intent = { id: input?.id, entry: input?.entry, from: input?.from,
      stackId: input?.stackId, revision: input?.revision };
    if (!idOk(session) || !idOk(intent.id) || !idOk(intent.stackId) ||
        !ENTRIES.has(intent.entry) || !['backpack', 'vault'].includes(intent.from) || !timeOk(intent.revision))
      return deny('invalid-storage-channel-intent');
    const timestamp = now();
    if (timestamp === null) return deny('storage-channel-clock-unavailable');
    for (const [key, active] of pending) {
      if (timestamp >= active.expiresAtMs) pending.delete(key);
    }
    if (pending.has(session) || pending.size >= 64) return deny('storage-channel-in-progress');
    const actor = eligibleActor(session, intent.entry, timestamp);
    if (!actor) return deny('storage-channel-denied');
    const availableAtMs = timestamp + (intent.entry === 'sanctuary' ? 0 : remoteChannelMs);
    pending.set(session, { ...intent, availableAtMs, expiresAtMs: availableAtMs + proofGraceMs,
      accountId: actor.accountId, activityRevision: actor.activityRevision });
    return { ok: true, availableAtMs };
  }

  function resolveTransfer(session, order, scope) {
    if (scope !== ROOM || !idOk(session) || !idOk(order)) return null;
    const timestamp = now();
    const active = pending.get(session);
    if (timestamp === null || !active || active.id !== order) return null;
    const actor = eligibleActor(session, active.entry, timestamp);
    // The trusted actor revision increments on movement, attack, damage, or transition.
    if (!actor || actor.accountId !== active.accountId ||
        actor.activityRevision !== active.activityRevision || timestamp >= active.expiresAtMs) {
      pending.delete(session);
      return null;
    }
    if (timestamp < active.availableAtMs) return null;
    return { roomId: ROOM, sessionId: session, accountId: active.accountId, transferId: order,
      entry: active.entry, from: active.from, stackId: active.stackId, revision: active.revision,
      alive: true, outOfCombat: true, safeMovement: true, insideSanctuary: actor.insideSanctuary === true,
      remoteChannelComplete: active.entry !== 'sanctuary' };
  }

  return Object.freeze({ begin, resolveTransfer, invalidate: session => pending.delete(session), reviewedForProduction: false });
}
