// Private combat projection only. Snapshot must come from a server-verified,
// current account/storage revision and independently checked stack ownership.
// Never accept this object from a browser or use it as an ownership authority.
import {weaponEnhancementStats} from './modern-weapon-enhancement-policy.mjs';
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v);

export function projectVerifiedWeaponDamage(sessionId,snapshot) {
  if(!idOk(sessionId)||snapshot?.sessionId!==sessionId||snapshot.verified!==true||
    snapshot.registered!==true||snapshot.actorType!=='player'||!idOk(snapshot.accountId)||
    !Number.isSafeInteger(snapshot.revision)||snapshot.revision<0)return null;
  const r=snapshot.record;
  if(!r||![1,2].includes(r.version)||r.accountId!==snapshot.accountId||
    r.revision!==snapshot.revision||r.deadBy!==undefined||
    !Array.isArray(r.backpack)||r.backpack.length>120||
    !Array.isArray(r.vault)||r.vault.length>230)return null;
  const equipment=r.equipment===undefined?{}:r.equipment;
  if(!equipment||typeof equipment!=='object'||Array.isArray(equipment))return null;
  const ids=new Set();
  for(const stack of [...r.backpack,...r.vault]){
    if(!idOk(stack?.id)||ids.has(stack.id))return null;
    ids.add(stack.id);
  }
  if(!Object.hasOwn(equipment,'main-hand')){
    // Explicit verified empty main hand; retain existing pre-release punch damage.
    return Object.freeze({damageHundredths:500,weaponId:null,stackId:null,level:null,revision:r.revision});
  }
  const stackId=equipment['main-hand'];
  const stack=r.backpack.find(s=>s.id===stackId);
  if(!idOk(stackId)||!stack||stack.quantity!==1||snapshot.stackId!==stackId||
    snapshot.stackOwner!==snapshot.accountId)return null;
  if(Object.hasOwn(stack,'durability')&&(!Number.isSafeInteger(stack.durability)||
    stack.durability<=0||stack.durability>100))return null;
  const level=Object.hasOwn(stack,'enhancementLevel')?stack.enhancementLevel:0;
  const stats=weaponEnhancementStats(stack.item,level);
  return stats?Object.freeze({damageHundredths:stats.damageHundredths,
    weaponId:stats.itemId,stackId,level,revision:r.revision}):null;
}
