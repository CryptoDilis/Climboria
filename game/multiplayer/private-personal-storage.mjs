import { modernItem, weaponEnhancementStats } from '../modern-gear.mjs';
import { validWeaponEnhancementHistory } from './modern-weapon-enhancement-policy.mjs';
import { authorizeWorldGrab } from './server-authority-rules.mjs';

// Isolated Game ownership fixture. Personal storage has no economy or public route.
const ROOM = 'preview-personal-storage-fixture';
const PREFIX = 'game:private:personal-storage:v1:';
const stackKey = id => PREFIX + 'stack:' + id;
const dropKey = id => PREFIX + 'death:' + id;
const DEATH_CAUSES = new Set(['pvp', 'wildlife', 'fall', 'drowning', 'starvation', 'environment', 'trap', 'intentional']);
const DEATH_RECOVERY_MS = 90_000;
const MAX_DEATH_STACK_COUNT = 120;
const DEATH_HISTORY_LIMIT = 10;
const timeOk = n => Number.isSafeInteger(n) && n >= 0;
const pointOk = p => p && [p.x, p.y, p.z].every(n => Number.isFinite(n) && Math.abs(n) <= 100_000);
export const STARTING_BACKPACK_SLOTS = 20;
const equipmentSlots = new Set(['main-hand', 'off-hand']);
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
  roomId, storage, resolveOwner, resolveTransfer, resolveSeed, resolveItem, resolveUpgrade = null, resolveRepair = null, resolveCombatWear = null, resolveFishingCatch = null, durableFishing = null, resolveResourceMaterial = null,
  clock = Date.now, resolveDeath = null, resolveDeathClaim = null, resolveRespawn = null, clearDeathLootPath = null,
  combatLifeRoomId = null, selectCombatDeathStacks = null,
  capacityGrams = BASE_CARRY_GRAMS, bagUpgradeCosts = BAG_UPGRADE_CP, vaultUpgradeCosts = VAULT_UPGRADE_CP,
} = {}) {
  if (roomId !== ROOM || typeof storage?.transaction !== 'function' ||
      [resolveOwner, resolveTransfer, resolveSeed, resolveItem].some(fn => typeof fn !== 'function') ||
      [resolveUpgrade, resolveRepair, resolveCombatWear, resolveFishingCatch, resolveResourceMaterial].some(fn => fn !== null && typeof fn !== 'function') ||
      (durableFishing !== null && (resolveFishingCatch !== null || typeof durableFishing.readProof !== 'function' || typeof durableFishing.markSettled !== 'function')) ||
      (combatLifeRoomId === null ? selectCombatDeathStacks !== null :
        typeof combatLifeRoomId !== 'string' || !combatLifeRoomId || combatLifeRoomId.length > 128 ||
        typeof selectCombatDeathStacks !== 'function' || resolveDeath !== null || resolveRespawn !== null) ||
      typeof clock !== 'function' ||
      [resolveDeath, resolveDeathClaim, resolveRespawn, clearDeathLootPath].some(fn => fn !== null && typeof fn !== 'function') ||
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
        record.deadBy !== undefined && !idOk(record.deadBy) ||
        !int(record.revision, 0, Number.MAX_SAFE_INTEGER)) return null;
    const bagTier = record.version === 1 ? 0 : record.bagTier;
    const vaultTier = record.version === 1 ? 0 : record.vaultTier;
    if (!int(bagTier, 0, bagCosts.length) || !int(vaultTier, 0, vaultCosts.length)) return null;
    const bagSlots = STARTING_BACKPACK_SLOTS + 10 * bagTier;
    const vaultSlots = STARTING_STORAGE_SLOTS + 20 * vaultTier;
    if (!Array.isArray(record.backpack) || record.backpack.length > bagSlots ||
        !Array.isArray(record.vault) || record.vault.length > vaultSlots) return null;
    const copyStack = ({ id, item, quantity, enhancementLevel, enhancementHistory, durability }) => ({ id, item, quantity,
      ...(enhancementLevel !== undefined ? { enhancementLevel } : {}),
      ...(enhancementHistory ? { enhancementHistory: enhancementHistory.map(({ previousLevel, level, success, costCp, atMs }) =>
        ({ previousLevel, level, success, costCp, atMs })) } : {}),
      ...(durability !== undefined ? { durability } : {}) });
    const ids = new Set();
    let grams = 0;
    for (const stacks of [record.backpack, record.vault]) {
      for (const stack of stacks) {
        if (!idOk(stack?.id) || ids.has(stack.id) || !itemOk(stack.item)) return null;
        const item = resolveItem(stack.item, ROOM);
        if (item?.id !== stack.item || !int(item.weightGrams, 1, 100_000) ||
            !int(item.stackLimit, 1, 10_000) || !int(stack.quantity, 1, item.stackLimit)) return null;
        if (Object.hasOwn(stack,'enhancementLevel') &&
            (stack.quantity !== 1 || !weaponEnhancementStats(stack.item,stack.enhancementLevel))) return null;
        if (Object.hasOwn(stack,'enhancementHistory') && (!Object.hasOwn(stack,'enhancementLevel') ||
            !validWeaponEnhancementHistory(stack.item,stack.enhancementLevel,stack.enhancementHistory))) return null;
        if (Object.hasOwn(stack,'durability') && (!int(stack.durability,0,100) || stack.quantity !== 1 ||
            !['weapon','shield'].includes(modernItem(stack.item)?.kind))) return null;
        ids.add(stack.id);
        if (stacks === record.backpack) grams += stack.quantity * item.weightGrams;
      }
    }
    const equipment = record.equipment === undefined ? {} : record.equipment;
    if (!equipment || typeof equipment !== 'object' || Array.isArray(equipment)) return null;
    for (const [slot, id] of Object.entries(equipment)) {
      const equipped = record.backpack.find(stack => stack.id === id);
      if (!equipmentSlots.has(slot) || !equipped || equipped.quantity !== 1 ||
          resolveItem(equipped.item, ROOM)?.slot !== slot) return null;
    }
    const history = record.deathHistory;
    if (history !== undefined && (!int(history?.count, 1, Number.MAX_SAFE_INTEGER) || !Array.isArray(history.entries) ||
        history.entries.length !== Math.min(history.count, DEATH_HISTORY_LIMIT) ||
        !history.entries.every(entry => timeOk(entry?.atMs) && DEATH_CAUSES.has(entry.cause) && int(entry.droppedStacks, 0, MAX_DEATH_STACK_COUNT)))) return null;
    return {
      ok: true,
      revision: record.revision,
      equipment: { ...equipment },
      deathHistory: history ? { count: history.count, entries: history.entries.map(({atMs,cause,droppedStacks})=>({atMs,cause,droppedStacks})) } : null,
      upgrades: record.deadBy ? null : {
        bag: bagTier < bagCosts.length ? { cost: bagCosts[bagTier], slots: bagSlots + 10,
          capacityGrams: capacityGrams + 15_000 * (bagTier + 1) } : null,
        vault: vaultTier < vaultCosts.length ? { cost: vaultCosts[vaultTier], slots: vaultSlots + 20 } : null,
      },
      backpack: {
        ...loadProfile(record.backpack.length, bagSlots, grams, capacityGrams + 15_000 * bagTier),
        tier: bagTier,
        stacks: record.backpack.map(copyStack),
      },
      vault: {
        occupied: record.vault.length, slots: vaultSlots, tier: vaultTier,
        stacks: record.vault.map(copyStack),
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

  // Only a trusted resource ledger may call this hook inside its own world
  // transaction. Fixed recipe-compatible material IDs, no caller quantity,
  // item, currency or client-origin proof accepted.
  async function applyResourceMaterialInTransaction(tx, {sessionId,accountId,actionId,action,site,revision}={}) {
    if (unavailable || !resolveResourceMaterial || !idOk(sessionId) || !idOk(accountId) ||
        !idOk(actionId) || !int(revision,0,Number.MAX_SAFE_INTEGER-1) ||
        !['gather','harvest'].includes(action) || site !== (action==='gather'?'forest-log':'farm-plot'))
      return deny('material-award-denied');
    const itemId = action==='gather'?'wood':'fiber';
    const revalidate = () => {
      const p=resolveResourceMaterial(sessionId,actionId,ROOM);
      return owner(sessionId)===accountId && p?.roomId===ROOM && p.sessionId===sessionId &&
        p.accountId===accountId && p.actionId===actionId && p.action===action && p.site===site &&
        p.revision===revision && p.verified===true && p.completed===true && p.inRangeThroughout===true;
    };
    if(!revalidate())return deny('material-award-denied');
    const item=resolveItem(itemId,ROOM);
    if(item?.id!==itemId || item.slot!=null || !int(item.weightGrams,1,100_000) ||
        !int(item.stackLimit,1,10_000))return deny('material-item-unavailable');
    const receipt=PREFIX+'resource-receipt:'+actionId;
    if(await tx.get(receipt)!==undefined)return deny('material-action-replay');
    const key=PREFIX+'account:'+accountId,record=await tx.get(key);
    if(!profile(record,accountId) || record.deadBy!==undefined ||
        record.revision===Number.MAX_SAFE_INTEGER || !revalidate())return deny('material-storage-denied');
    const existing=record.backpack.find(stack=>stack.item===itemId && stack.quantity<item.stackLimit &&
      !Object.hasOwn(stack,'durability') && !Object.hasOwn(stack,'enhancementLevel') && !Object.hasOwn(stack,'enhancementHistory'));
    const stackId=existing?.id??actionId;
    const currentOwner=await tx.get(stackKey(stackId));
    if(existing?currentOwner!==accountId:currentOwner!==undefined)return deny('material-stack-ownership-denied');
    const backpack=existing?record.backpack.map(stack=>stack.id===stackId?{...stack,quantity:stack.quantity+1}:stack):
      [...record.backpack,{id:stackId,item:itemId,quantity:1}];
    const next={...record,revision:record.revision+1,backpack};
    const view=profile(next,accountId);
    if(!view||view.backpack.grams>view.backpack.capacityGrams)return deny('storage-destination-full');
    if(!revalidate())return deny('material-award-denied');
    await tx.put(key,next);
    if(!existing)await tx.put(stackKey(stackId),accountId);
    await tx.put(receipt,{version:1,accountId,actionId,itemId,stackId,revision:next.revision});
    if(!revalidate())throw Error('Material authority changed during settlement');
    return {ok:true,actionId,itemId,quantity:1,revision:next.revision};
  }

  // Private nonfinancial settlement. Only an independently trusted durable
  // completion resolver may authorize a single fish. No public route is wired.
  async function settleFishingCatch(session, completionId) {
    if ((!resolveFishingCatch && !durableFishing) || !idOk(session) || !idOk(completionId)) return deny('fishing-settlement-denied');
    return transaction(async tx => {
      const account = owner(session);
      if (!account) return deny('storage-owner-unverified');
      const readProof = () => durableFishing ? durableFishing.readProof(tx,session,completionId,ROOM) : resolveFishingCatch(session,completionId,ROOM);
      const proof = await readProof();
      const itemId = proof?.itemId;
      const revalidate = async () => {
        const p = await readProof();
        return owner(session) === account && p?.roomId === ROOM && p.sessionId === session &&
          p.accountId === account && p.completionId === completionId && p.itemId === itemId &&
          p.verified === true && p.source === 'server-fishing' && p.quantity === 1;
      };
      if (!itemOk(itemId) || !(await revalidate())) return deny('fishing-settlement-denied');
      const item = resolveItem(itemId, ROOM);
      if (item?.id !== itemId || item.slot != null || !int(item.weightGrams, 1, 100_000) ||
          !int(item.stackLimit, 1, 10_000)) return deny('fishing-item-unavailable');
      const receipt = PREFIX + 'fishing-receipt:' + completionId;
      if (await tx.get(receipt) !== undefined) return deny('fishing-completion-replay');
      const key = PREFIX + 'account:' + account;
      const record = await tx.get(key);
      if (!profile(record, account) || record.deadBy !== undefined ||
          record.revision === Number.MAX_SAFE_INTEGER || !(await revalidate())) return deny('fishing-storage-denied');
      const existing = record.backpack.find(stack => stack.item === itemId && stack.quantity < item.stackLimit &&
        !Object.hasOwn(stack, 'durability') && !Object.hasOwn(stack, 'enhancementLevel') &&
        !Object.hasOwn(stack, 'enhancementHistory'));
      const id = existing?.id ?? completionId;
      const priorOwner = await tx.get(stackKey(id));
      if (existing ? priorOwner !== account : priorOwner !== undefined) return deny('fishing-stack-ownership-denied');
      const backpack = existing
        ? record.backpack.map(stack => stack.id === id ? {...stack, quantity:stack.quantity+1} : stack)
        : [...record.backpack, {id, item:itemId, quantity:1}];
      const next = {...record, revision:record.revision+1, backpack};
      const view = profile(next, account);
      if (!view || view.backpack.grams > view.backpack.capacityGrams) return deny('storage-destination-full');
      if (!(await revalidate())) return deny('fishing-settlement-denied');
      await tx.put(key,next);
      if (!existing) await tx.put(stackKey(id),account);
      await tx.put(receipt,{version:1,completionId,accountId:account,itemId,stackId:id,revision:next.revision});
      if (!(await revalidate())) throw Error('Fishing completion authority changed during settlement');
      if (durableFishing && (await durableFishing.markSettled(tx,session,completionId,ROOM)) !== true)
        throw Error('Fishing completion could not be consumed atomically');
      if (owner(session) !== account) throw Error('Fishing owner changed during settlement');
      return {ok:true,completionId,itemId,quantity:1,revision:next.revision};
    });
  }

  // Private target eligibility: independent of weapon condition or equipped slot.
  async function combatTargetSnapshotInTransaction(tx, session) {
    if (unavailable || !idOk(session)) return null;
    const account = owner(session);
    if (!account) return null;
    const record = await tx.get(PREFIX + 'account:' + account);
    if (!validateRecord(record, account) || record.deadBy !== undefined || owner(session) !== account) return null;
    return Object.freeze({accountId:account, revision:record.revision});
  }

  // Trusted combat callers read this in the same transaction as the resulting hit.
  async function combatWeaponSnapshotInTransaction(tx, session) {
    if (unavailable || !idOk(session)) return null;
    const account = owner(session);
    if (!account) return null;
    const record = await tx.get(PREFIX + 'account:' + account);
    if (!validateRecord(record, account) || record.deadBy !== undefined) return null;
    const stackId = record.equipment?.['main-hand'];
    const stackOwner = stackId === undefined ? undefined : await tx.get(stackKey(stackId));
    if ((stackId !== undefined && stackOwner !== account) || owner(session) !== account) return null;
    return { sessionId: session, accountId: account, registered: true, verified: true,
      actorType: 'player', revision: record.revision, record, stackId, stackOwner };
  }

  // Called only by the protected hit writer inside its checkpoint transaction.
  async function applyCombatWearInTransaction(tx, session, expected) {
    if (!resolveCombatWear || !expected?.weaponId) return false;
    const snapshot = await combatWeaponSnapshotInTransaction(tx,session);
    if (!snapshot || snapshot.revision !== expected.revision || snapshot.stackId !== expected.stackId) return false;
    const {accountId,stackId,record}=snapshot;
    const weapon = record.backpack.find(stack => stack.id === stackId);
    if (weapon?.item !== expected.weaponId) return false;
    const before=weapon.durability??100;
    const proof=resolveCombatWear(session,ROOM);
    const nextDurability=proof?.resultDurability;
    const validProof = () => {
      const latest=resolveCombatWear(session,ROOM);
      return owner(session) === accountId && latest?.roomId === ROOM && latest.sessionId === session &&
        latest.accountId === accountId && latest.stackId === stackId && latest.revision === expected.revision &&
        latest.approved === true && latest.resultDurability === nextDurability;
    };
    if (!int(nextDurability,0,before-1) || !int(expected.revision,0,Number.MAX_SAFE_INTEGER-1) || !validProof()) return false;
    const next = { ...record, revision: expected.revision+1,
      backpack: record.backpack.map(stack => stack === weapon ? { ...stack, durability: nextDurability } : stack) };
    if (!validateRecord(next,accountId)) return false;
    await tx.put(PREFIX + 'account:' + accountId,next);
    if (!validProof()) throw Error('Combat wear authority changed during write');
    return true;
  }

  async function setEquipment(session, { slot, index, revision } = {}) {
    if (!idOk(session) || !equipmentSlots.has(slot) || (index !== null && !int(index, 0, 119)) ||
        !int(revision, 0, Number.MAX_SAFE_INTEGER - 1)) return deny('invalid-equipment-intent');
    return transaction(async tx => {
      const account = owner(session);
      if (!account) return deny('storage-owner-unverified');
      const key = PREFIX + 'account:' + account;
      const record = await tx.get(key);
      const view = profile(record, account);
      if (!view || record.deadBy || owner(session) !== account) return deny('equipment-unavailable');
      if (revision !== view.revision) return deny('storage-revision-changed');
      const equipment = { ...view.equipment };
      if (index === null) {
        if (!equipment[slot]) return view;
        delete equipment[slot];
      } else {
        const stack = record.backpack[index];
        if (!stack || stack.quantity !== 1 || stack.durability === 0 || resolveItem(stack.item, ROOM)?.slot !== slot ||
            await tx.get(stackKey(stack.id)) !== account) return deny('equipment-item-unavailable');
        if (equipment[slot] === stack.id) return view;
        equipment[slot] = stack.id;
      }
      const next = { ...record, revision: revision + 1, equipment };
      const result = profile(next, account);
      if (!result || owner(session) !== account) return deny('equipment-unavailable');
      await tx.put(key, next);
      if (owner(session) !== account) throw Error('Equipment authorization changed');
      return result;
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
      if (record.deadBy) return deny('storage-transfer-denied');
      const from = record[intent.from];
      const stack = from.find(item => item.id === intent.stackId);
      if (!stack || await tx.get(stackKey(stack.id)) !== account) return deny('storage-stack-unavailable');
      if (Object.values(record.equipment ?? {}).includes(stack.id)) return deny('storage-stack-equipped');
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

  function deathProof(deathId) {
    return normalizeDeathProof(deathId,resolveDeath?.(deathId, ROOM));
  }

  function normalizeDeathProof(deathId,proof) {
    if (proof?.roomId !== ROOM || proof.deathId !== deathId || proof.verified !== true ||
        proof.actorType !== 'player' || proof.registered !== true || !idOk(proof.accountId) || !DEATH_CAUSES.has(proof.cause) ||
        !pointOk(proof.position) || !timeOk(proof.atMs) || !Array.isArray(proof.selectedStackIds) ||
        proof.selectedStackIds.length > MAX_DEATH_STACK_COUNT ||
        !proof.selectedStackIds.every(idOk) || new Set(proof.selectedStackIds).size !== proof.selectedStackIds.length)
      return null;
    return { accountId: proof.accountId, atMs: proof.atMs, cause: proof.cause,
      position: { x: proof.position.x, y: proof.position.y, z: proof.position.z },
      ids: [...proof.selectedStackIds] };
  }

  // Trusted death proof selects carried stacks with the upstream Game drop policy.
  async function dropOnDeath(deathId) {
    if (!idOk(deathId)) return deny('invalid-death-loot-intent');
    return transaction(tx => dropOnDeathInTransaction(tx,deathId));
  }

  // Trusted same-storage transaction composition only. Caller must abort
  // the entire outer transaction on denial or error; never expose to clients.
  async function dropOnDeathInTransaction(tx, deathId, expected = null) {
    return applyDeath(tx,deathId,expected,()=>deathProof(deathId));
  }

  async function applyDeath(tx, deathId, expected, readProof, combatRoom = null) {
      if (unavailable || !idOk(deathId)) return deny('invalid-death-loot-intent');
      const proof = readProof();
      const timestamp = clock();
      if (!proof || !timeOk(timestamp) || proof.atMs > timestamp ||
          !timeOk(proof.atMs + DEATH_RECOVERY_MS)) return deny('death-loot-proof-denied');
      const key = PREFIX + 'account:' + proof.accountId;
      const record = await tx.get(key);
      if (await tx.get(dropKey(deathId)) !== undefined) return deny('death-loot-replay');
      if (!profile(record, proof.accountId) || record.deadBy ||
          record.revision === Number.MAX_SAFE_INTEGER) return deny('death-loot-state-denied');
      if (expected !== null && (expected.accountId !== proof.accountId || expected.revision !== record.revision)) return deny('death-loot-state-denied');
      // A composed combat caller can bind the proof to the actual lethal
      // transition, not just to an account and inventory revision.
      if (expected !== null && Object.hasOwn(expected,'transition')) {
        const transition = expected.transition;
        if (!transition || !timeOk(transition.atMs) || !pointOk(transition.position) ||
            transition.atMs !== proof.atMs || transition.cause !== proof.cause ||
            !['x','y','z'].every(axis => transition.position[axis] === proof.position[axis]))
          return deny('death-loot-transition-mismatch');
      }
      const selected = new Set(proof.ids);
      const dropped = record.backpack.filter(stack => selected.has(stack.id));
      if (proof.ids.length && dropped.length !== proof.ids.length) return deny('death-loot-stale-ownership');
      for (const stack of dropped) {
        if (await tx.get(stackKey(stack.id)) !== proof.accountId) return deny('death-loot-stale-ownership');
      }
      const expiresAtMs = proof.atMs + DEATH_RECOVERY_MS;
      const status = !dropped.length ? 'empty' : timestamp >= expiresAtMs ? 'expired' : 'open';
      const drop = { version: 1, id: deathId, owner: proof.accountId, position: proof.position,
        openedAtMs: proof.atMs, expiresAtMs, status, stacks: dropped,
        ...(combatRoom === null ? {} : {combatRoomId:combatRoom}) };
      const equipment = Object.fromEntries(Object.entries(record.equipment ?? {}).filter(([, id]) => !selected.has(id)));
      const history = record.deathHistory ?? { count: 0, entries: [] };
      const deathHistory = { count: Math.min(Number.MAX_SAFE_INTEGER, history.count + 1), entries:
        [{atMs:proof.atMs,cause:proof.cause,droppedStacks:dropped.length}, ...history.entries].slice(0, DEATH_HISTORY_LIMIT) };
      await tx.put(key, { ...record, revision: record.revision + 1, deadBy: deathId, equipment, deathHistory,
        backpack: record.backpack.filter(stack => !selected.has(stack.id)) });
      await tx.put(dropKey(deathId), drop);
      for (const stack of dropped) await tx.put(stackKey(stack.id), 'drop:' + deathId);
      if (JSON.stringify(readProof()) !== JSON.stringify(proof)) throw Error('Death proof changed');
      return { ok: true, deathId, status, expiresAtMs, droppedStacks: dropped.length };
  }

  async function respawnAfterDeath(deathId) {
    if (!idOk(deathId) || !resolveRespawn) return deny('invalid-death-loot-intent');
    return transaction(tx => respawnAfterDeathInTransaction(tx,deathId));
  }

  async function respawnAfterDeathInTransaction(tx, deathId, expected = null) {
    if (!resolveRespawn) return deny('invalid-death-loot-intent');
    return applyRespawn(tx,deathId,expected,()=>resolveRespawn(deathId,ROOM));
  }

  async function applyRespawn(tx,deathId,expected,readProof,combatRoom=null) {
      if (unavailable || !idOk(deathId)) return deny('invalid-death-loot-intent');
      const drop = await tx.get(dropKey(deathId));
      const verified = () => {
        const proof = readProof();
        return drop && (drop.combatRoomId??null)===combatRoom && proof?.roomId === ROOM && proof.accountId === drop.owner &&
          proof.deathId === deathId && proof.verified === true;
      };
      if (!verified()) return deny('death-respawn-denied');
      const key = PREFIX + 'account:' + drop.owner;
      const record = await tx.get(key);
      if (!profile(record, drop.owner) || record.deadBy !== deathId ||
          record.revision === Number.MAX_SAFE_INTEGER || !verified()) return deny('death-respawn-denied');
      if (expected !== null && (expected.accountId !== drop.owner || expected.revision !== record.revision)) return deny('death-respawn-denied');
      const { deadBy, ...next } = record;
      await tx.put(key, { ...next, revision: record.revision + 1 });
      if (!verified()) throw Error('Respawn proof changed');
      return { ok: true, revision: record.revision + 1 };
  }

  // Only the private checkpoint transaction supplies this edge. No client
  // packet, independent death resolver or external side effect is accepted.
  async function settleCombatLifeTransitionInTransaction(tx,session,edge) {
    if(unavailable||combatLifeRoomId===null||!idOk(session)||edge?.roomId!==combatLifeRoomId||
       !idOk(edge.accountId)||!/^death_[a-f0-9]{64}$/.test(edge.deathId??'')||
       !['death','respawn'].includes(edge.kind)||!timeOk(edge.atMs)||!timeOk(edge.downedAt)||
       !pointOk(edge.position)||owner(session)!==edge.accountId)return false;
    const account=edge.accountId,key=PREFIX+'account:'+account,record=await tx.get(key);
    if(!validateRecord(record,account)||owner(session)!==account)return false;
    const expected={accountId:account,revision:record.revision};
    if(edge.kind==='death'){
      if(edge.atMs!==edge.downedAt||record.deadBy!==undefined)return false;
      const selectedStackIds=selectCombatDeathStacks(Object.freeze(record.backpack.map(s=>Object.freeze({id:s.id,item:s.item,quantity:s.quantity}))));
      const proof=normalizeDeathProof(edge.deathId,{roomId:ROOM,deathId:edge.deathId,accountId:account,
       verified:true,registered:true,actorType:'player',cause:'pvp',position:edge.position,atMs:edge.atMs,selectedStackIds});
      if(!proof)return false;
      const result=await applyDeath(tx,edge.deathId,{...expected,transition:{atMs:edge.atMs,cause:'pvp',position:edge.position}},
       ()=>owner(session)===account?proof:null,combatLifeRoomId);
      return result.ok===true;
    }
    if(record.deadBy!==edge.deathId||edge.atMs<edge.downedAt)return false;
    const drop=await tx.get(dropKey(edge.deathId));
    if(drop?.openedAtMs!==edge.downedAt)return false;
    const result=await applyRespawn(tx,edge.deathId,expected,
     ()=>owner(session)===account?{roomId:ROOM,deathId:edge.deathId,accountId:account,verified:true}:null,combatLifeRoomId);
    return result.ok===true;
  }

  async function claimDeathDrop(session, deathId, intentId, revision) {
    if (!resolveDeathClaim || !clearDeathLootPath || !idOk(session) || !idOk(deathId) ||
        !idOk(intentId) || !int(revision, 0, Number.MAX_SAFE_INTEGER - 1)) return deny('invalid-death-loot-intent');
    return transaction(async tx => {
      const account = owner(session);
      if (!account) return deny('storage-owner-unverified');
      const drop = await tx.get(dropKey(deathId));
      const timestamp = clock();
      if (drop?.version !== 1 || drop.id !== deathId || drop.status !== 'open' ||
          !pointOk(drop.position) || !timeOk(drop.openedAtMs) ||
          drop.expiresAtMs !== drop.openedAtMs + DEATH_RECOVERY_MS ||
          !timeOk(timestamp) || timestamp < drop.openedAtMs) return deny('death-loot-unavailable');
      if (timestamp >= drop.expiresAtMs) {
        await tx.put(dropKey(deathId), { ...drop, status: 'expired' });
        return deny('death-loot-expired');
      }
      const verified = () => {
        const now = clock(), actor = resolveDeathClaim(session, intentId, ROOM);
        return owner(session) === account && timeOk(now) && now >= timestamp && now < drop.expiresAtMs &&
          actor?.roomId === ROOM && actor.serverId === session && actor.accountId === account &&
          actor.deathId === deathId && actor.intentId === intentId && actor.revision === revision &&
          actor.safeMovement === true && timeOk(actor.observedAtMs) && actor.observedAtMs <= now &&
          now - actor.observedAtMs <= 1_000 &&
          authorizeWorldGrab({ actor, nowMs: now, drop: { ...drop, roomId: ROOM, type: 'world_drop',
            binding: 'unbound', authoritative: true, claimed: false, paid: false, onChain: false,
            protectedUntilMs: 0 } }).ok &&
          clearDeathLootPath(actor.position, drop.position, ROOM) === true;
      };
      if (!verified()) return deny('death-loot-claim-denied');
      const key = PREFIX + 'account:' + account;
      const receipt = key + ':death-receipt:' + intentId;
      const record = await tx.get(key);
      if (await tx.get(receipt) !== undefined) return deny('death-loot-replay');
      if (!profile(record, account) || revision !== record.revision || record.deadBy ||
          !Array.isArray(drop.stacks) || !drop.stacks.length || !verified()) return deny('death-loot-claim-denied');
      const next = { ...record, revision: revision + 1, backpack: [...record.backpack, ...drop.stacks] };
      const view = profile(next, account);
      if (!view || view.backpack.grams > view.backpack.capacityGrams) return deny('storage-destination-full');
      for (const stack of drop.stacks) {
        if (await tx.get(stackKey(stack.id)) !== 'drop:' + deathId) return deny('death-loot-stale-ownership');
      }
      if (!verified()) return deny('death-loot-claim-denied');
      await tx.put(key, next);
      await tx.put(dropKey(deathId), { ...drop, status: 'claimed', claimedBy: account });
      await tx.put(receipt, { deathId, revision: next.revision });
      for (const stack of drop.stacks) await tx.put(stackKey(stack.id), account);
      if (!verified()) throw Error('Death claim proof changed');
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
    if (!revalidate() || record?.deadBy) return deny('storage-upgrade-denied');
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

  // The crafting ledger supplies a reader and atomically consumes its crafted kit.
  async function planCraftedRepairInTransaction(reader, session, account, revision) {
    if (unavailable || !resolveRepair || !idOk(session) || !idOk(account) || !int(revision,0,Number.MAX_SAFE_INTEGER-1))
      return deny('repair-unavailable');
    const repair = resolveRepair(session, ROOM);
    if (repair?.roomId !== ROOM || repair.sessionId !== session || repair.accountId !== account ||
        repair.approved !== true || repair.revision !== revision || !idOk(repair.stackId) ||
        !int(repair.resultDurability,1,100)) return deny('repair-proof-denied');
    const {stackId,resultDurability}=repair;
    const revalidate = () => {
      const latest = resolveRepair(session, ROOM);
      return owner(session) === account && latest?.roomId === ROOM && latest.sessionId === session &&
        latest.accountId === account && latest.approved === true && latest.revision === revision &&
        latest.stackId === stackId && latest.resultDurability === resultDurability;
    };
    if (!revalidate()) return deny('repair-proof-denied');
    const key = PREFIX + 'account:' + account;
    const record = await reader.get(key);
    if (!validateRecord(record,account) || record.deadBy !== undefined || record.revision !== revision)
      return deny('repair-storage-changed');
    const gear = record.backpack.find(stack => stack.id === stackId);
    if (!int(gear?.durability,0,resultDurability-1) ||
        await reader.get(stackKey(stackId)) !== account || !revalidate())
      return deny('repair-item-unavailable');
    const state = { ...record, revision: revision+1,
      backpack: record.backpack.map(stack => stack === gear ? { ...stack, durability: resultDurability } : stack) };
    if (!validateRecord(state,account)) return deny('repair-storage-changed');
    return {ok:true,key,state,revalidate,view:{revision:state.revision,durability:resultDurability}};
  }

  // Private composition can validate an in-transaction record with the same catalog and limits as storage.
  function validateRecord(record, account) {
    return idOk(account) && profile(record, account) !== null;
  }

  return Object.freeze({ initialize, inspect, setEquipment, transfer, settleFishingCatch, applyResourceMaterialInTransaction, validateRecord, combatTargetSnapshotInTransaction, combatWeaponSnapshotInTransaction, applyCombatWearInTransaction, planCraftedRepairInTransaction, applyUpgradeInTransaction, dropOnDeath, dropOnDeathInTransaction, respawnAfterDeath, respawnAfterDeathInTransaction, settleCombatLifeTransitionInTransaction, claimDeathDrop,
    reviewedForProduction: false });
}
