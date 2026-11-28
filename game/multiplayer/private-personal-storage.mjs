// Isolated Game ownership fixture. Personal storage has no economy or public route.
const ROOM = 'preview-personal-storage-fixture';
const PREFIX = 'game:private:personal-storage:v1:';
const stackKey = id => PREFIX + 'stack:' + id;
export const STARTING_BACKPACK_SLOTS = 20;
export const STARTING_STORAGE_SLOTS = 30;
const BASE_CARRY_GRAMS = 30_000;
const BAG_UPGRADE_CP = Object.freeze([500,1500,3000,5000,10000,20000,35000,50000,75000,100000]);
const VAULT_UPGRADE_CP = Object.freeze([1000,2500,5000,10000,20000,35000,50000,75000,100000,150000]);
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
function loadProfile(occupied, slots, grams, capacityGrams) {
  const load = Math.max(occupied / slots, grams / capacityGrams);
  const full = load >= 1;
  const [, movementPenalty, attackSpeedPenalty, staminaCostIncrease] = full
    ? [1, 70, 40, 100]
    : bands.find(([upper]) => load <= upper);
  return { occupied, slots, grams, capacityGrams, full,
    movementPenalty, attackSpeedPenalty, staminaCostIncrease };
}

export function createPrivatePersonalStorage({
  roomId, storage, resolveOwner, resolveTransfer, resolveSeed, resolveItem, resolveUpgrade = null,
  capacityGrams = BASE_CARRY_GRAMS, bagUpgradeCosts = BAG_UPGRADE_CP, vaultUpgradeCosts = VAULT_UPGRADE_CP,
} = {}) {
  if (roomId !== ROOM || typeof storage?.transaction !== 'function' ||
      [resolveOwner, resolveTransfer, resolveSeed, resolveItem].some(fn => typeof fn !== 'function') ||
      resolveUpgrade !== null && typeof resolveUpgrade !== 'function' ||
      !int(capacityGrams, 1, 10_000_000) ||
      [bagUpgradeCosts, vaultUpgradeCosts].some(costs => !Array.isArray(costs) ||
        costs.length !== 10 || costs.some(cost => !int(cost, 1, 1_000_000_000))))
    throw Error('Explicit private personal storage authority required');
  const bagCosts = [...bagUpgradeCosts], vaultCosts = [...vaultUpgradeCosts];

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
    if (!record || ![1, 2].includes(record.version) || record.accountId !== account ||
        !int(record.revision, 0, Number.MAX_SAFE_INTEGER)) return null;
    const bagTier = record.version === 1 ? 0 : record.bagTier;
    const vaultTier = record.version === 1 ? 0 : record.vaultTier;
    if (!int(bagTier, 0, bagCosts.length) || !int(vaultTier, 0, vaultCosts.length)) return null;
    const bagSlots = STARTING_BACKPACK_SLOTS + 10 * bagTier;
    const vaultSlots = STARTING_STORAGE_SLOTS + 20 * vaultTier;
    if (!Array.isArray(record.backpack) || record.backpack.length > bagSlots ||
        !Array.isArray(record.vault) || record.vault.length > vaultSlots) return null;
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
        ...loadProfile(record.backpack.length, bagSlots, grams, capacityGrams + 15_000 * bagTier),
        tier: bagTier,
        stacks: record.backpack.map(({ id, item, quantity }) => ({ id, item, quantity })),
      },
      vault: {
        occupied: record.vault.length, slots: vaultSlots, tier: vaultTier,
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
      if (!view || destination === 'backpack' && view.backpack.grams > view.backpack.capacityGrams)
        return deny('storage-destination-full');
      await tx.put(key, next);
      await tx.put(receiptKey, { stackId: stack.id, from: intent.from, revision: next.revision });
      if (!validTransfer(session, account, intent)) throw Error('Personal storage transfer authorization changed');
      return view;
    });
  }

  // Invoked only by the trusted CP spend transaction, with the same storage.
  async function applyUpgradeInTransaction(tx, { sessionId, accountId, orderId, purpose, cost }) {
    if (!resolveUpgrade || !idOk(sessionId) || !idOk(accountId) || !idOk(orderId) ||
        !['bag-expansion', 'vault-expansion'].includes(purpose)) return deny('storage-upgrade-denied');
    const proof = resolveUpgrade(sessionId, orderId, ROOM);
    const revision = proof?.revision;
    const revalidate = () => {
      const latest = resolveUpgrade(sessionId, orderId, ROOM);
      return owner(sessionId) === accountId && latest?.roomId === ROOM &&
        latest.sessionId === sessionId && latest.accountId === accountId && latest.orderId === orderId &&
        latest.purpose === purpose && latest.revision === revision && latest.eligible === true;
    };
    if (!int(revision, 0, Number.MAX_SAFE_INTEGER - 1) || !revalidate()) return deny('storage-upgrade-denied');
    const key = PREFIX + 'account:' + accountId;
    const record = await tx.get(key);
    const current = profile(record, accountId);
    if (!revalidate()) return deny('storage-upgrade-denied');
    if (!current || current.revision !== revision) return deny('storage-revision-changed');
    const bag = purpose === 'bag-expansion';
    const tier = bag ? current.backpack.tier : current.vault.tier;
    const costs = bag ? bagCosts : vaultCosts;
    if (tier >= costs.length || cost !== costs[tier]) return deny('storage-upgrade-price-changed');
    const next = { ...record, version: 2, revision: revision + 1,
      bagTier: current.backpack.tier, vaultTier: current.vault.tier };
    next[bag ? 'bagTier' : 'vaultTier']++;
    await tx.put(key, next);
    return { ok: true, revalidate, service: { tier: tier + 1, revision: next.revision } };
  }

  return Object.freeze({ initialize, inspect, transfer, applyUpgradeInTransaction, reviewedForProduction: false });
}
