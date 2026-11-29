// Pure inventory mutation planner; caller must authenticate ownership, validate the
// approved recipe, derive the private roll and commit the plan inside the CP transaction.
import {modernItem} from '../modern-gear.mjs';
import {evaluateWeaponEnhancement} from './modern-weapon-enhancement-policy.mjs';

const idOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(v);
const int = (v,min,max) => Number.isSafeInteger(v) && v>=min && v<=max;
const deny = reason => ({ok:false,reason});

export function planWeaponEnhancementInventory({record, intent, proof, recipe} = {}) {
  if (!record || ![1,2].includes(record.version) || !idOk(record.accountId) ||
      record.deadBy !== undefined || !int(record.revision,0,Number.MAX_SAFE_INTEGER-1) ||
      !Array.isArray(record.backpack) || record.backpack.length>120 ||
      !Array.isArray(record.vault) || record.vault.length>230 ||
      !intent || !idOk(intent.orderId) || !idOk(intent.stackId) ||
      intent.accountId!==record.accountId || intent.revision!==record.revision)
    return deny('enhancement-inventory-state');
  const all = [...record.backpack,...record.vault];
  const ids = new Set();
  for (const stack of all) {
    if (!idOk(stack?.id) || ids.has(stack.id) || typeof stack.item!=='string' ||
        !int(stack.quantity,1,10000)) return deny('enhancement-inventory-state');
    ids.add(stack.id);
  }
  const equipment = record.equipment === undefined ? {} : record.equipment;
  if (!equipment || typeof equipment!=='object' || Array.isArray(equipment) ||
      Object.values(equipment).some(id=>!record.backpack.some(s=>s.id===id)))
    return deny('enhancement-inventory-state');
  const weapon = record.backpack.find(s=>s.id===intent.stackId);
  if (!weapon || weapon.quantity!==1 || modernItem(weapon.item)?.kind!=='weapon')
    return deny('enhancement-weapon-unavailable');
  // Only absent metadata denotes legacy +0; explicit null/invalid values are corrupt.
  const level = Object.hasOwn(weapon,'enhancementLevel') ? weapon.enhancementLevel : 0;
  if (!int(level,0,14) || !proof || proof.attemptId!==intent.orderId ||
      proof.accountId!==record.accountId || proof.stackId!==weapon.id ||
      proof.itemId!==weapon.item || proof.level!==level || proof.revision!==record.revision)
    return deny('enhancement-proof-mismatch');
  const outcome = evaluateWeaponEnhancement(weapon.item,level,proof.roll);
  if (!outcome || outcome.costCp!==intent.cost) return deny('enhancement-price-mismatch');
  // Recipe is supplied by trusted policy, not the client. No default or guessed quantities.
  if (!recipe || recipe.itemId!==weapon.item || recipe.targetLevel!==level+1 ||
      !Array.isArray(recipe.materials) || !recipe.materials.length || recipe.materials.length>15)
    return deny('enhancement-recipe-unavailable');
  const required = new Map();
  for (const row of recipe.materials) {
    if (modernItem(row?.itemId)?.kind!=='material' || required.has(row.itemId) ||
        !int(row.quantity,1,10000)) return deny('enhancement-recipe-unavailable');
    required.set(row.itemId,row.quantity);
  }
  const remaining = new Map(required), removedStackIds=[], changedStackIds=[];
  const backpack=[];
  for (const stack of record.backpack) {
    if (stack.id===weapon.id) {
      backpack.push({...stack,enhancementLevel:outcome.result.level});
      changedStackIds.push(stack.id);
      continue;
    }
    const need=remaining.get(stack.item)??0;
    if (!need || Object.values(equipment).includes(stack.id)) {
      backpack.push({...stack}); continue;
    }
    const use=Math.min(need,stack.quantity);
    remaining.set(stack.item,need-use);
    if (use===stack.quantity) removedStackIds.push(stack.id);
    else {backpack.push({...stack,quantity:stack.quantity-use}); changedStackIds.push(stack.id);}
  }
  if ([...remaining.values()].some(n=>n!==0)) return deny('enhancement-materials-insufficient');
  // Both success and ordinary failure consume the recipe and advance the revision.
  // The storage adapter must validate every touched ownership index, delete removed
  // indexes, preserve stack metadata and commit atomically with CP and receipt.
  return {ok:true, next:{...record,revision:record.revision+1,backpack},
    removedStackIds,changedStackIds,
    service:{itemId:weapon.item,previousLevel:level,level:outcome.result.level,
      success:outcome.success,revision:record.revision+1}};
}
