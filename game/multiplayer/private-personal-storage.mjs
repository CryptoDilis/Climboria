// Isolated Game ownership fixture. Personal storage has no economy or public route.
const ROOM = 'preview-personal-storage-fixture';
const PREFIX = 'game:private:personal-storage:v1:';
const stackKey = id => PREFIX + 'stack:' + id;
export const STARTING_BACKPACK_SLOTS = 20;
export const STARTING_STORAGE_SLOTS = 30;
const BASE_CARRY_GRAMS = 30_000;
const entries = new Set(['sanctuary', 'expedition-menu', 'player-profile']);
const idOk = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(value);
const itemOk = value => typeof value === 'string' && /^[a-z][a-z0-9-]{1,63}$/.test(value);
const int = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const deny = reason => ({ ok: false, reason });

// Proposed balancing for private acceptance. Selection is by the greater of weight and slot load.
const bands = [
  [0.40, 0, 0, 0], [0.60, 5, 0, 10], [0.75, 15, 5, 20],
  [0.90, 30, 15, 40], [1, 50, 25, 70],
];
function loadProfile(occupied, grams, capacityGrams) {
  const load = Math.max(occupied / STARTING_BACKPACK_SLOTS, grams / capacityGrams);
  const full = load >= 1;
  const [, movementPenalty, attackSpeedPenalty, staminaCostIncrease] = full
    ? [1, 70, 40, 100]
    : bands.find(([upper]) => load <= upper);
  return { occupied, slots: STARTING_BACKPACK_SLOTS, grams, capacityGrams, full,
    movementPenalty, attackSpeedPenalty, staminaCostIncrease };
}

export function createPrivatePersonalStorage({
  roomId, storage, resolveOwner, resolveTransfer, resolveSeed, resolveItem,
  capacityGrams = BASE_CARRY_GRAMS,
} = {}) {
  if (roomId !== ROOM || typeof storage?.transaction !== 'function' ||
      [resolveOwner, resolveTransfer, resolveSeed, resolveItem].some(fn => typeof fn !== 'function') ||
      !int(capacityGrams, 1, 10_000_000)) throw Error('Explicit private personal storage authority required');

  let unavailable = false;
  async function transaction(run) {
    if (unavailable) return deny('personal-storage-unavailable');
    try { return await storage.transaction(run); }
    catch { unavailable = true; return deny('personal-storage-unavailable'); }
  }

  function owner(session) {
    const proof = resolveOwner(session, ROOM);
    return proof?.sessionId === session && proof.roomId === ROOM && proof.registered === true &&
      proof.actorType === 'player' && idOk(proof.accountId) ? proof.accountId : null;
  }

  function validTransfer(session, account, intent) {
    const proof = resolveTransfer(session, intent.id, ROOM);
    return owner(session) === account && proof?.sessionId === session && proof.roomId === ROOM &&
      proof.accountId === account && proof.transferId === intent.id && proof.entry === intent.entry &&
      proof.stackId === intent.stackId && proof.from === intent.from && proof.revision === intent.revision &&
      proof.alive === true && proof.outOfCombat === true && proof.safeMovement === true &&
      (intent.entry === 'sanctuary' ? proof.insideSanctuary === true : proof.remoteChannelComplete === true);
  }

  function profile(record, account) {
    if (record?.version !== 1 || record.accountId !== account ||
        !int(record.revision, 0, Number.MAX_SAFE_INTEGER) ||
        !Array.isArray(record.backpack) || record.backpack.length > STARTING_BACKPACK_SLOTS ||
        !Array.isArray(record.vault) || record.vault.length > STARTING_STORAGE_SLOTS) return null;
    const ids = new Set();
    let grams = 0;
    for (const stacks of [record.backpack, record.vault]) {
      for (const stack of stacks) {
        if (!idOk(stack?.id) || ids.has(stack.id) || !itemOk(stack.item)) return null;
        const item = resolveItem(stack.item, ROOM);
        if (item?.id !== stack.item || !int(item.weightGrams, 1, 100_000) ||
            !int(item.stackLimit, 1, 10_000) || !int(stack.quantity, 1, item.stackLimit)) return null;
        ids.add(stack.id);
        if (stacks === record.backpack) grams += stack.quantity * item.weightGrams;
      }
    }
    return {
      ok: true,
      revision: record.revision,
      backpack: {
        ...loadProfile(record.backpack.length, grams, capacityGrams),
        stacks: record.backpack.map(({ id, item, quantity }) => ({ id, item, quantity })),
      },
      vault: {
        occupied: record.vault.length, slots: STARTING_STORAGE_SLOTS,
        stacks: record.vault.map(({ id, item, quantity }) => ({ id, item, quantity })),
      },
    };
  }

  function seedProof(intent) {
    const proof = resolveSeed(intent, ROOM);
    return proof?.roomId === ROOM && proof.intent === intent && proof.verified === true &&
      idOk(proof.accountId) && Array.isArray(proof.backpack) &&
      proof.backpack.length <= STARTING_BACKPACK_SLOTS ? proof : null;
  }

  async function initialize(intent) {
    if (!idOk(intent)) return deny('invalid-storage-intent');
    return transaction(async tx => {
      const proof = seedProof(intent);
      if (!proof) return deny('storage-initialization-denied');
      const { accountId } = proof;
      const stackSnapshot = JSON.stringify(proof.backpack);
      const key = PREFIX + 'account:' + accountId;
      if (await tx.get(key) !== undefined) return deny('storage-already-initialized');
      const record = { version: 1, accountId, revision: 0, backpack: JSON.parse(stackSnapshot), vault: [] };
      const view = profile(record, accountId);
      if (!view || view.backpack.grams > capacityGrams) return deny('invalid-storage-state');
      for (const stack of record.backpack) {
        if (await tx.get(stackKey(stack.id)) !== undefined) return deny('storage-stack-already-owned');
      }
      await tx.put(key, record);
      for (const stack of record.backpack) await tx.put(stackKey(stack.id), accountId);
      const latest = seedProof(intent);
      if (latest?.accountId !== accountId || JSON.stringify(latest.backpack) !== stackSnapshot)
        throw Error('Personal storage seed authority changed');
      return view;
    });
  }

  async function inspect(session) {
    if (!idOk(session)) return deny('invalid-storage-intent');
    return transaction(async tx => {
      const account = owner(session);
      if (!account) return deny('storage-owner-unverified');
      const record = await tx.get(PREFIX + 'account:' + account);
      if (owner(session) !== account) return deny('storage-owner-unverified');
      return profile(record, account) ?? deny('invalid-storage-state');
    });
  }

  async function transfer(session, input) {
    const intent = { id: input?.id, stackId: input?.stackId, from: input?.from,
      entry: input?.entry, revision: input?.revision };
    if (!idOk(session) || !idOk(intent.id) || !idOk(intent.stackId) ||
        !entries.has(intent.entry) || !['backpack', 'vault'].includes(intent.from) ||
        !int(intent.revision, 0, Number.MAX_SAFE_INTEGER - 1)) return deny('invalid-storage-intent');
    return transaction(async tx => {
      const account = owner(session);
      if (!account || !validTransfer(session, account, intent)) return deny('storage-transfer-denied');
      const key = PREFIX + 'account:' + account;
      const receiptKey = key + ':receipt:' + intent.id;
      const record = await tx.get(key);
      if (await tx.get(receiptKey) !== undefined) return deny('storage-transfer-replay');
      if (!validTransfer(session, account, intent)) return deny('storage-transfer-denied');
      if (!profile(record, account)) return deny('invalid-storage-state');
      if (record.revision !== intent.revision) return deny('storage-revision-changed');
      const from = record[intent.from];
      const stack = from.find(item => item.id === intent.stackId);
      if (!stack || await tx.get(stackKey(stack.id)) !== account) return deny('storage-stack-unavailable');
      if (!validTransfer(session, account, intent)) return deny('storage-transfer-denied');
      const destination = intent.from === 'backpack' ? 'vault' : 'backpack';
      const next = {
        ...record,
        revision: record.revision + 1,
        [intent.from]: from.filter(item => item.id !== stack.id),
        [destination]: [...record[destination], stack],
      };
      const view = profile(next, account);
      if (!view || destination === 'backpack' && view.backpack.grams > capacityGrams)
        return deny('storage-destination-full');
      await tx.put(key, next);
      await tx.put(receiptKey, { stackId: stack.id, from: intent.from, revision: next.revision });
      if (!validTransfer(session, account, intent)) throw Error('Personal storage transfer authorization changed');
      return view;
    });
  }

  return Object.freeze({ initialize, inspect, transfer, reviewedForProduction: false });
}
