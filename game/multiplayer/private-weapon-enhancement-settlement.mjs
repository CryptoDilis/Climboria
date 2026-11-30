// Private enhancement transaction adapter. No public route or production recipe.
import {quoteWeaponEnhancement,validWeaponEnhancementHistory,WEAPON_ENHANCEMENT_HISTORY_LIMIT} from './modern-weapon-enhancement-policy.mjs';
import {createPrivateWeaponEnhancementRoll} from './private-weapon-enhancement-roll.mjs';
import {planWeaponEnhancementInventory} from './private-weapon-enhancement-inventory.mjs';
const ROOM='preview-weapon-enhancement-fixture';
const STORE='game:private:personal-storage:v1:';
const PREFIX='game:private:weapon-enhancement:v1:';
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const deny=reason=>({ok:false,reason});
const attemptKey=id=>PREFIX+'attempt:'+id;
const cpReceiptKey=id=>'game:private:cp:v1:receipt:'+id;
const lockKey=f=>PREFIX+'lock:'+f.accountId+':'+f.stackId+':'+f.revision;
const accountKey=id=>STORE+'account:'+id;
const indexKey=id=>STORE+'stack:'+id;

// All callbacks are trusted server adapters. The co-located personal storage
// service supplies the canonical record and item validation.
export function createPrivateWeaponEnhancementSettlement({roomId,storage,serverKey,keyId,
  resolveIntent,resolveStation,resolveRecipe,personalStorage,resolveRecoveryOwner=null}={}) {
  if(roomId!==ROOM||typeof storage?.transaction!=='function'||!(serverKey instanceof Uint8Array)||
    serverKey.length!==32||!idOk(keyId)||[resolveIntent,resolveStation,resolveRecipe,personalStorage?.validateRecord].some(f=>typeof f!=='function')||
    (resolveRecoveryOwner!==null&&typeof resolveRecoveryOwner!=='function'))
    throw Error('Explicit private weapon enhancement settlement authority required');
  const stableKey=serverKey.slice();
  const keyFingerprint=async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',stableKey)),
    b=>b.toString(16).padStart(2,'0')).join('');
  function fact(sessionId,orderId) {
    if(!idOk(sessionId)||!idOk(orderId))return null;
    const p=resolveIntent(sessionId,orderId,ROOM);
    const station=resolveStation(sessionId,ROOM);
    if(p?.roomId!==ROOM||p.sessionId!==sessionId||p.orderId!==orderId||
      p.registered!==true||p.actorType!=='player'||p.verified!==true||
      station?.roomId!==ROOM||station.sessionId!==sessionId||station.accountId!==p.accountId||
      station.station!=='forge'||station.inRange!==true||
      p.alive!==true||!idOk(p.accountId)||!idOk(p.stackId)||
      !Number.isSafeInteger(p.revision)||p.revision<0)return null;
    return {accountId:p.accountId,stackId:p.stackId,revision:p.revision};
  }
  async function owned(tx,f) {
    const record=await tx.get(accountKey(f.accountId));
    if(record?.accountId!==f.accountId||record.revision!==f.revision||record.deadBy!==undefined||
      personalStorage.validateRecord(record,f.accountId)!==true)return null;
    const all=[...record.backpack,...record.vault];
    for(const s of all)if(await tx.get(indexKey(s.id))!==f.accountId)return null;
    const weapon=record.backpack.find(s=>s.id===f.stackId);
    const level=weapon&&Object.hasOwn(weapon,'enhancementLevel')?weapon.enhancementLevel:0;
    if(weapon&&Object.hasOwn(weapon,'enhancementHistory')&&
       !validWeaponEnhancementHistory(weapon.item,level,weapon.enhancementHistory))return null;
    const quote=weapon?.quantity===1?quoteWeaponEnhancement(weapon.item,level):null;
    return quote?{record,weapon,level,quote}:null;
  }
  function recipeFor(itemId,level) {
    const r=resolveRecipe(itemId,level+1,ROOM);
    if(!r||r.approved!==true||r.itemId!==itemId||r.targetLevel!==level+1||
      !idOk(r.version)||!Array.isArray(r.materials))return null;
    return {itemId,targetLevel:level+1,version:r.version,
      materials:r.materials.map(m=>({itemId:m?.itemId,quantity:m?.quantity}))};
  }
  function plan(current,f,orderId,recipe,roll) {
    return planWeaponEnhancementInventory({record:current.record,
      intent:{...f,orderId,cost:current.quote.costCp},
      proof:{attemptId:orderId,...f,itemId:current.weapon.item,level:current.level,roll},recipe});
  }
  let unavailable=false;
  async function reserve(sessionId,orderId) {
    if(unavailable)return deny('enhancement-storage-unavailable');
    try{return await storage.transaction(async tx=>{
      const f=fact(sessionId,orderId);
      if(!f)return deny('enhancement-intent-denied');
      if(await tx.get(attemptKey(orderId))!==undefined||await tx.get(lockKey(f))!==undefined)
        return deny('enhancement-attempt-exists');
      const current=await owned(tx,f);
      if(!current)return deny('enhancement-ownership-denied');
      const recipe=recipeFor(current.weapon.item,current.level);
      if(!recipe||!plan(current,f,orderId,recipe,0).ok||!same(f,fact(sessionId,orderId)))
        return deny('enhancement-recipe-or-materials-denied');
      const attempt={version:1,orderId,...f,itemId:current.weapon.item,level:current.level,
        cost:current.quote.costCp,keyId,keyFingerprint:await keyFingerprint(),recipe,status:'reserved'};
      await tx.put(attemptKey(orderId),attempt);
      await tx.put(lockKey(f),orderId);
      if(!same(f,fact(sessionId,orderId))||!same(recipe,recipeFor(attempt.itemId,attempt.level)))
        throw Error('Enhancement reservation authority changed');
      // No outcome is computed or disclosed by reservation.
      return {ok:true,orderId,cost:attempt.cost};
    });}catch{unavailable=true;return deny('enhancement-storage-unavailable');}
  }

  // Called only inside the existing CP ledger spend transaction with the same storage.
  // A failed effect throws at the CP boundary, rolling back any partial writes.
  async function applyWeaponEnhancement(tx,p) {
    if(unavailable||p?.purpose!=='enhancement'||typeof tx?.delete!=='function')return deny('enhancement-effect-denied');
    const {sessionId,orderId,accountId,cost}=p;
    const f=fact(sessionId,orderId);
    if(!f||f.accountId!==accountId)return deny('enhancement-intent-denied');
    const attempt=await tx.get(attemptKey(orderId));
    if(attempt?.version!==1||attempt.status!=='reserved'||attempt.orderId!==orderId||
      attempt.keyId!==keyId||attempt.keyFingerprint!==await keyFingerprint()||attempt.cost!==cost||attempt.accountId!==accountId||
      attempt.stackId!==f.stackId||attempt.revision!==f.revision||
      await tx.get(lockKey(f))!==orderId)return deny('enhancement-attempt-denied');
    const current=await owned(tx,f);
    if(!current||attempt.itemId!==current.weapon.item||attempt.level!==current.level||
      current.quote.costCp!==cost)return deny('enhancement-ownership-denied');
    const recipe=recipeFor(attempt.itemId,attempt.level);
    const revalidate=()=>same(f,fact(sessionId,orderId))&&same(recipe,recipeFor(attempt.itemId,attempt.level));
    if(!recipe||!same(recipe,attempt.recipe)||!revalidate())return deny('enhancement-recipe-denied');
    const rolls=await createPrivateWeaponEnhancementRoll({roomId:ROOM,serverKey:stableKey,
      resolveAttempt:(s,i,r)=>s===sessionId&&i===orderId&&r===ROOM&&revalidate()?{
        ...f,roomId:ROOM,sessionId,attemptId:orderId,itemId:attempt.itemId,level:attempt.level,
        registered:true,actorType:'player',verified:true,committed:true}:null});
    const proof=await rolls.derive(sessionId,orderId);
    if(!proof||!revalidate())return deny('enhancement-roll-denied');
    const change=plan(current,f,orderId,recipe,proof.roll);
    if(!change.ok)return deny('enhancement-inventory-denied');
    const weapon=change.next.backpack.find(stack=>stack.id===f.stackId);
    const {previousLevel,level,success}=change.service;
    weapon.enhancementHistory=[{previousLevel,level,success,costCp:cost,atMs:Date.now()},
      ...(weapon.enhancementHistory??[])].slice(0,WEAPON_ENHANCEMENT_HISTORY_LIMIT);
    if(personalStorage.validateRecord(change.next,accountId)!==true||!revalidate())
      return deny('enhancement-inventory-denied');
    await tx.put(accountKey(accountId),change.next);
    for(const id of change.removedStackIds)await tx.delete(indexKey(id));
    await tx.put(attemptKey(orderId),{...attempt,status:'settled',service:change.service});
    if(!revalidate())throw Error('Enhancement settlement authority changed');
    return {ok:true,revalidate,service:change.service};
  }
  // Recovery is an independent authenticated owner read; no station presence is
  // necessary to learn whether an already submitted order committed.
  function recoveryOwner(sessionId) {
    if(!idOk(sessionId)||!resolveRecoveryOwner)return null;
    const p=resolveRecoveryOwner(sessionId,ROOM);
    return p?.roomId===ROOM&&p.sessionId===sessionId&&p.registered===true&&
      p.actorType==='player'&&p.verified===true&&idOk(p.accountId)?p.accountId:null;
  }
  async function recovery(sessionId,orderId,retire=false) {
    if(unavailable||!idOk(orderId))return deny('enhancement-recovery-unavailable');
    try{return await storage.transaction(async tx=>{
      const accountId=recoveryOwner(sessionId);
      if(!accountId)return deny('enhancement-recovery-denied');
      const a=await tx.get(attemptKey(orderId));
      if(a?.version!==1||a.orderId!==orderId||a.accountId!==accountId||!idOk(a.stackId)||
        !Number.isSafeInteger(a.revision)||a.revision<0||
        !['reserved','settled','stale'].includes(a.status)||
        await tx.get(lockKey(a))!==orderId||recoveryOwner(sessionId)!==accountId)
        return deny('enhancement-recovery-denied');
      const quote=quoteWeaponEnhancement(a.itemId,a.level);
      if(!quote||quote.costCp!==a.cost)return deny('enhancement-recovery-inconsistent');
      const receipt=await tx.get(cpReceiptKey(orderId));
      const view={ok:true,orderId,status:a.status,cost:a.cost};
      if(a.status==='settled'){
        const s=a.service;
        if(receipt?.version!==1||receipt.id!==orderId||receipt.accountId!==accountId||
          receipt.kind!=='spend'||receipt.activity!=='enhancement'||receipt.delta!==-a.cost||
          !s||s.itemId!==a.itemId||s.previousLevel!==a.level||typeof s.success!=='boolean'||
          s.level!==a.level+(s.success?1:0)||s.revision!==a.revision+1||
          !same(s,receipt.service))return deny('enhancement-recovery-inconsistent');
        return recoveryOwner(sessionId)===accountId?{...view,service:{itemId:s.itemId,
          previousLevel:s.previousLevel,level:s.level,success:s.success,revision:s.revision}}:
          deny('enhancement-recovery-denied');
      }
      if(receipt!==undefined)return deny('enhancement-recovery-inconsistent');
      if(a.status==='stale'||!retire)
        return recoveryOwner(sessionId)===accountId?view:deny('enhancement-recovery-denied');
      // No cancellation at the same revision. An interrupted reservation must
      // reuse its original order and key; keep its lock/tombstone permanently.
      const record=await tx.get(accountKey(accountId));
      if(record?.accountId!==accountId||!Number.isSafeInteger(record.revision)||
        record.revision<=a.revision||personalStorage.validateRecord(record,accountId)!==true||
        recoveryOwner(sessionId)!==accountId)return deny('enhancement-retry-original-order');
      await tx.put(attemptKey(orderId),{...a,status:'stale'});
      if(recoveryOwner(sessionId)!==accountId)throw Error('Enhancement recovery authority changed');
      return {...view,status:'stale'};
    });}catch{unavailable=true;return deny('enhancement-storage-unavailable');}
  }
  return Object.freeze({reserve,applyWeaponEnhancement,
    inspectAttempt:(sessionId,orderId)=>recovery(sessionId,orderId),
    retireStaleAttempt:(sessionId,orderId)=>recovery(sessionId,orderId,true),
    reviewedForProduction:false});
}
