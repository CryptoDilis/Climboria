/**
 * Isolated transactional room runtime prototype. NOT imported by the live
 * gateway. The caller MUST authenticate and bind account/session identifiers
 * before calling join or any session operation. Never expose methods directly
 * to browser packets. No rewards, inventory, wallet, or financial effects.
 *
 * All mutations/read snapshots are serialized. If a durable commit fails
 * after in-memory mutation, quarantine the entire instance (including reads)
 * and require a fresh runtime restored from durable checkpoints. No retry of
 * an ambiguous hit, no in-memory rollback, no successful uncommitted ACK.
 * Prototype deliberately writes each tick; production needs cost, latency,
 * hibernation, exclusive room ownership and bounded scheduling review.
 */
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {projectVerifiedWeaponDamage} from './private-weapon-combat-projection.mjs';
import {ServerHpLifecycle} from './server-hp-lifecycle.mjs';
import {createCombatCheckpointStore} from './server-combat-checkpoint.mjs';
import {createCrossRoomAccountFence} from './cross-room-account-fence.mjs';
import {createDurableRoomCapacityLedger} from './durable-room-capacity-ledger.mjs';
const idOk=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(id);
const deny=reason=>({ok:false,reason});
export function createTransactionalRoomPrototype({roomId,clock=()=>Date.now(),spawn,sampleWalkableGround,collision,storage,personalStorage=null,wearOnHit=false,roomFencing=false,expectedRoomEpoch,requireRegisteredTarget=false,requireInventoryLifecycleOnJoin=false,atomicInventoryRespawn=false,atomicInventoryDeath=false,atomicLootClaim=false,requireAccountFence=false,requireCapacityReservation=false,requireDurableCapacity=false}={}){
 if(typeof requireDurableCapacity!=='boolean'||(requireDurableCapacity&&!requireCapacityReservation)||
    typeof requireCapacityReservation!=='boolean'||(requireCapacityReservation&&(!requireAccountFence||personalStorage!==null))||
    typeof requireAccountFence!=='boolean'||(requireAccountFence&&(!roomFencing||!Number.isSafeInteger(expectedRoomEpoch)||expectedRoomEpoch<0||expectedRoomEpoch>=Number.MAX_SAFE_INTEGER))||
    (personalStorage!==null&&typeof personalStorage?.combatWeaponSnapshotInTransaction!=='function')||
    typeof atomicLootClaim!=='boolean'||(atomicLootClaim&&(!atomicInventoryDeath||typeof personalStorage?.claimDeathDropInTransaction!=='function'))||
    typeof atomicInventoryDeath!=='boolean'||(atomicInventoryDeath&&(!atomicInventoryRespawn||!requireRegisteredTarget||typeof personalStorage?.dropOnDeathInTransaction!=='function'))||
    typeof atomicInventoryRespawn!=='boolean'||(atomicInventoryRespawn&&(!requireInventoryLifecycleOnJoin||!roomFencing||typeof personalStorage?.respawnAfterDeathInTransaction!=='function'))||
    typeof requireInventoryLifecycleOnJoin!=='boolean'||(requireInventoryLifecycleOnJoin&&typeof personalStorage?.lifecycleSnapshotInTransaction!=='function')||
    typeof requireRegisteredTarget!=='boolean'||(requireRegisteredTarget&&typeof personalStorage?.combatTargetSnapshotInTransaction!=='function')||typeof roomFencing!=='boolean'||(expectedRoomEpoch!==undefined&&(!roomFencing||!Number.isSafeInteger(expectedRoomEpoch)||expectedRoomEpoch<0))||typeof wearOnHit!=='boolean'||(wearOnHit&&typeof personalStorage?.applyCombatWearInTransaction!=='function'))
  throw Error('Explicit registered combat storage required');
 const movement=new ServerGroundMovement({roomId,clock,spawn,sampleWalkableGround,collision});
 let weaponDamage=null;
 const lifecycle=new ServerHpLifecycle({movement,roomId,clock,collision,
  trustedWeaponDamage:personalStorage?sessionId=>weaponDamage?.sessionId===sessionId?weaponDamage.value:null:null});
 const store=createCombatCheckpointStore({storage,roomId,clock,requireAccountFence});
 const accountFence=requireAccountFence?createCrossRoomAccountFence({storage}):null;
 const capacityLedger=requireDurableCapacity?createDurableRoomCapacityLedger({storage,roomId}):null;
 const grants=new Map(),admissionReservations=new Map(),activeCapacitySlots=new Map();
 const sessions=new Map(),active=new Map(),revisions=new Map(),deathIds=new Map();
 let epoch=null;
 let tail=Promise.resolve(),pending=0,quarantined=false;
 function fail(){quarantined=true;return deny('room-quarantined')}
 function enqueue(operation,{fencedRead=false}={}){
  if(quarantined)return Promise.resolve(deny('room-quarantined'));
  if(pending>=128)return Promise.resolve(deny('room-busy'));
  pending++;
  const task=tail.then(async()=>{
   if(quarantined)return deny('room-quarantined');
   try{
    if(!fencedRead&&roomFencing&&epoch!==null&&!await store.checkFence(epoch))return fail();
    return await operation()
   }catch{return fail()}
  }).finally(()=>{pending--});
  tail=task.then(()=>{},()=>{});return task;
 }
 function boundCheckpoint(accountId){
  const checkpoint=lifecycle.exportAccountCheckpoint(accountId);
  const deathId=deathIds.get(accountId);
  return checkpoint&&checkpoint.downedAt!==null&&deathId?{...checkpoint,deathId}:checkpoint;
 }
 async function persist(accounts,checks,{skipUnchanged=false}={}){
  const batch=[];
  for(const accountId of new Set(accounts)){
   const checkpoint=boundCheckpoint(accountId),revision=revisions.get(accountId);
   if(!checkpoint||!Number.isSafeInteger(revision))return false;
   batch.push({accountId,expectedRevision:revision,checkpoint});
  }
  if(!batch.length)return true;
  // A protected active account must not publish a checkpoint that disagrees
  // with its final durable inventory lifecycle, including after any wear effect.
  // Missing or denied lifecycle effects roll back mismatched transitions.
  const guarded=requireInventoryLifecycleOnJoin?batch.filter(row=>active.has(row.accountId)):[];
  if(guarded.length){
   const priorValidation=checks?.validateFinal;
   checks={...checks,validateFinal:async tx=>{
    if(priorValidation&&await priorValidation(tx)!==true)return false;
    for(const row of guarded){
     const sessionId=active.get(row.accountId);
     const state=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
     if(!matchesInventoryLifecycle(state,row.accountId,row.checkpoint))return false;
    }
    return true;
   }};
   // Read-only final validation runs even for unchanged rows. Mutating
   // lifecycle effects and authorization callbacks still require full writes.
   if(checks.effect||checks.verify)skipUnchanged=false;
  }
  const saved=await store.saveBatch(batch,{...checks,epoch,skipUnchanged,accountGrants:requireAccountFence?batch.map(row=>grants.get(row.accountId)):null});
  if(!saved.ok||batch.some(row=>{
   const revision=saved.revisions?.[row.accountId];
   return revision!==row.expectedRevision+1&&!(skipUnchanged&&revision===row.expectedRevision);
  }))return false;
  for(const row of batch){
   revisions.set(row.accountId,saved.revisions[row.accountId]);
   if(row.checkpoint.downedAt===null)deathIds.delete(row.accountId);
  }
  return true;
 }
 function snapshot(id){
  const health=lifecycle.snapshot(id),position=movement.snapshot(id,roomId);
  return health&&position?{...position,...health}:null;
 }
 function matchesInventoryLifecycle(state,accountId,checkpoint,{allowLegacy=false}={}){
  return !!checkpoint&&state?.accountId===accountId&&Number.isSafeInteger(state.revision)&&state.revision>=0&&
   (state.deathId===null||idOk(state.deathId))&&
   (state.deathId!==null)===(checkpoint.downedAt!==null)&&state.deathAtMs===checkpoint.downedAt&&
   (checkpoint.downedAt===null||state.deathId===checkpoint.deathId||
    (allowLegacy&&checkpoint.deathId===undefined));
 }
 // Private room-local capacity reservation. All admissions in this opt-in
 // mode require a server-issued reservation. Optional durable ledger writes
 // precede local ACKs; epoch rollover blocks old ledger reuse until reconciled.
 // Neither mode alone is a cross-room commitment or inventory authorization.
 // Trusted restart coordinator must explicitly reconcile an empty prior
 // ledger. Occupied, committed and reserved rows remain blocked.
 function reconcileEmptyCapacityEpoch(){
  return enqueue(async()=>{
   if(!capacityLedger||expectedRoomEpoch<1)return deny('capacity-recovery-disabled');
   if(sessions.size||active.size||admissionReservations.size||activeCapacitySlots.size||revisions.size)
    return deny('capacity-reconciliation-required');
   if(epoch===null){
    const acquired=await store.acquireFence(expectedRoomEpoch);
    if(!acquired.ok)return fail();
    epoch=acquired.epoch;
   }
   return capacityLedger.reconcileEmptyEpoch(expectedRoomEpoch,epoch);
  });
 }
 // Trusted coordinator supplies one new session and reservation ID per
 // ordinary active predecessor slot. Optional HP-only downed recovery never
 // includes inventory-bound deaths. No socket is admitted by recovery.
 function reconcileActiveCapacityEpoch(plan,{includeUnboundDowned=false}={}){
  const requests=Array.isArray(plan)&&plan.length<=32?
   plan.map(p=>({accountId:p?.accountId,sessionId:p?.sessionId,reservationId:p?.reservationId})):null;
  return enqueue(async()=>{
   if(!capacityLedger||expectedRoomEpoch<1)return deny('capacity-recovery-disabled');
   if(!requests||!requests.length||typeof includeUnboundDowned!=='boolean')return deny('invalid-capacity-epoch-recovery');
   if(sessions.size||active.size||admissionReservations.size||activeCapacitySlots.size||revisions.size)
    return deny('capacity-reconciliation-required');
   if(epoch===null){
    const acquired=await store.acquireFence(expectedRoomEpoch);
    if(!acquired.ok)return fail();
    epoch=acquired.epoch;
   }
   const result=await store.recoverActiveCapacityEpoch(expectedRoomEpoch,epoch,requests,{includeUnboundDowned});
   if(!result.ok)return result;
   for(const entry of result.recovered){
    const reservation=Object.freeze({...entry.reservation});
    admissionReservations.set(reservation.reservationId,reservation);
   }
   return result;
  });
 }
 function reserveAdmission(identity){
  const accountId=identity?.accountId,sessionId=identity?.sessionId;
  return enqueue(async()=>{
   if(!requireCapacityReservation)return deny('reservation-disabled');
   if(!idOk(accountId)||!idOk(sessionId)||active.has(accountId)||sessions.has(sessionId))return deny('invalid-or-active-session');
   for(const r of admissionReservations.values())if(r.accountId===accountId||r.sessionId===sessionId)return deny('reservation-conflict');
   if(sessions.size+admissionReservations.size>=32)return deny('room-capacity');
   if(epoch===null){
    const acquired=await store.acquireFence(expectedRoomEpoch);
    if(!acquired.ok)return fail();
    epoch=acquired.epoch;
   }
   const reservationId='reservation_'+globalThis.crypto.randomUUID();
   if(!idOk(reservationId)||admissionReservations.has(reservationId))return fail();
   const reservation=Object.freeze({reservationId,accountId,sessionId,roomId,roomEpoch:epoch});
   if(capacityLedger){
    const saved=await capacityLedger.reserve(reservation);
    if(!saved.ok)return saved;
   }
   admissionReservations.set(reservationId,reservation);
   return {ok:true,reservation:{...reservation}};
  });
 }
 function cancelAdmissionReservation(identity){
  const reservationId=identity?.reservationId,accountId=identity?.accountId,sessionId=identity?.sessionId;
  const reservationRoom=identity?.roomId,reservationEpoch=identity?.roomEpoch;
  return enqueue(async()=>{
   if(!requireCapacityReservation)return deny('reservation-disabled');
   const r=admissionReservations.get(reservationId);
   if(!r||r.accountId!==accountId||r.sessionId!==sessionId||reservationRoom!==roomId||
      r.roomEpoch!==reservationEpoch||r.roomEpoch!==epoch)return deny('invalid-reservation');
   // Only the trusted coordinator may cancel after resolving any handoff.
   if(capacityLedger){
    const cancelled=await capacityLedger.cancel(r);
    if(!cancelled.ok)return cancelled;
   }
   admissionReservations.delete(reservationId);
   return {ok:true};
  });
 }
 function join(identity){
  const sessionId=identity?.sessionId,accountId=identity?.accountId,reservationId=identity?.reservationId,transferId=identity?.transferId??null;
  // Trusted caller supplies an already acquired grant. No automatic transfer
  // or release; cross-room durable state migration is deliberately separate.
  const g=identity?.accountGrant;
  const grant=g?{accountId:g.accountId,roomId:g.roomId,sessionId:g.sessionId,roomEpoch:g.roomEpoch,generation:g.generation}:null;
  return enqueue(async()=>{
   if(!idOk(sessionId)||!idOk(accountId)||sessions.has(sessionId)||active.has(accountId))
    return deny('invalid-or-active-session');
   if(transferId!==null&&(!requireAccountFence||personalStorage!==null||!idOk(transferId)))return deny('invalid-transfer-admission');
   if(sessions.size>=32||(!revisions.has(accountId)&&revisions.size>=128))return deny('room-capacity');
   if(requireCapacityReservation){
    const r=admissionReservations.get(reservationId);
    if(!r||r.accountId!==accountId||r.sessionId!==sessionId||r.roomEpoch!==epoch)return deny('invalid-reservation');
   }
   if(requireAccountFence){
    if(!grant||grant.accountId!==accountId||grant.sessionId!==sessionId||grant.roomId!==roomId||grant.roomEpoch!==(epoch??expectedRoomEpoch+1))return deny('invalid-account-grant');
    if(!await storage.transaction(tx=>accountFence.checkInTransaction(tx,grant)))return deny('invalid-account-grant');
   }
   if(roomFencing&&epoch===null){
    const acquired=await store.acquireFence(expectedRoomEpoch);
    if(!acquired.ok)return fail();
    epoch=acquired.epoch;
   }
   let observed=null;
   const verifyAdmission=requireInventoryLifecycleOnJoin?async(tx,checkpoint)=>{
    const state=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
    if(!matchesInventoryLifecycle(state,accountId,checkpoint??{downedAt:null},{allowLegacy:true}))return false;
    observed={revision:state.revision,deathId:state.deathId};
    return true;
   }:null;
   const stored=await store.load(accountId,epoch,{verify:verifyAdmission,accountGrant:grant});
   if(!stored.ok)return fail();
   if(transferId!==null&&(!stored.checkpoint||!await storage.transaction(tx=>store.pendingAdmissionInTransaction(tx,grant,transferId,stored.revision))))return deny('invalid-transfer-admission');
   if(capacityLedger&&!await storage.transaction(tx=>capacityLedger.canActivateInTransaction(tx,admissionReservations.get(reservationId),grant,transferId)))return deny('invalid-reservation');
   if(revisions.has(accountId)){
    if(stored.revision!==revisions.get(accountId))return fail();
   }else{
    if(stored.checkpoint&&!lifecycle.restoreAccountCheckpoint(accountId,stored.checkpoint))return fail();
    revisions.set(accountId,stored.revision);
   }
   const joined=lifecycle.join({sessionId,accountId});
   if(!joined.ok)return joined;
   // Opt-in admission and snapshot guard: compare durable inventory death status against the HP
   // checkpoint within the checkpoint commit transaction, including recheck
   // after writes. Actual death/respawn orchestration is not enabled here.
   let checks;
   if(requireInventoryLifecycleOnJoin){
    if(!observed)return fail();
    if(observed.deathId!==null)deathIds.set(accountId,observed.deathId);
    else deathIds.delete(accountId);
    const checkpoint=boundCheckpoint(accountId);
    if(!checkpoint)return fail();
    checks={verify:async tx=>{
     const state=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
     return matchesInventoryLifecycle(state,accountId,checkpoint)&&
      state.revision===observed.revision&&state.deathId===observed.deathId;
    }};
   }
   if(transferId!==null){
    // Record evidence only in the transaction committing this admission's
    // checkpoint, before publishing the in-memory session or success ACK.
    checks={...checks,effect:tx=>store.recordAdmissionInTransaction(tx,grant,transferId,stored.revision)};
   }
   const reservedSlot=admissionReservations.get(reservationId);
   if(capacityLedger){
    const priorEffect=checks?.effect;
    checks={...checks,effect:async tx=>{
     if(priorEffect&&await priorEffect(tx)!==true)return false;
     return capacityLedger.activateInTransaction(tx,reservedSlot,grant,transferId);
    }};
   }
   if(requireAccountFence)grants.set(accountId,grant);
   if(!await persist([accountId],checks))return fail();
   if(capacityLedger)activeCapacitySlots.set(accountId,reservedSlot);
   sessions.set(sessionId,accountId);active.set(accountId,sessionId);
   if(requireCapacityReservation)admissionReservations.delete(reservationId);
   return {ok:true,snapshot:snapshot(sessionId)};
  });
 }
 function input(sessionId,packet){
  // Copy primitive intent immediately, never retain a mutable packet.
  const intent={x:packet?.x,z:packet?.z,sequence:packet?.sequence,sprint:packet?.sprint??false};
  return enqueue(async()=>{
   const accountId=sessions.get(sessionId);
   if(!accountId)return deny('unknown-session');
   if(requireAccountFence){
    const stored=await store.load(accountId,epoch,{accountGrant:grants.get(accountId)});
    if(!stored.ok||stored.revision!==revisions.get(accountId))return fail();
   }
   return lifecycle.input(sessionId,intent);
  });
 }
 function attack(sessionId,targetId){
  return enqueue(async()=>{
   const actor=sessions.get(sessionId),target=sessions.get(targetId);
   if(!actor||!target||actor===target)return deny('unknown-or-same-session');
   let checks,lethalTargetState;
   if(personalStorage){
    const load=async tx=>{
     const snapshot=await personalStorage.combatWeaponSnapshotInTransaction(tx,sessionId);
     if(snapshot?.accountId!==actor)return null;
     return projectVerifiedWeaponDamage(sessionId,snapshot);
    };
    const targetLoad=async tx=>{
     const current=await personalStorage.combatTargetSnapshotInTransaction(tx,targetId);
     return current?.accountId===target?current:null;
    };
    const {current,targetState}=await storage.transaction(async tx=>({
     current:await load(tx),targetState:requireRegisteredTarget?await targetLoad(tx):null
    }));
    if(!current)return deny('unverified-weapon-damage');
    if(requireRegisteredTarget&&!targetState)return deny('unverified-combat-target');
    lethalTargetState=targetState;
    const verifyTarget=async tx=>!requireRegisteredTarget||(await targetLoad(tx))?.revision===targetState.revision;
    weaponDamage={sessionId,value:current.damageHundredths};
    const verify=async tx=>{
     const latest=await load(tx);
     return latest?.revision===current.revision&&latest.weaponId===current.weaponId&&latest.stackId===current.stackId&&
      latest.level===current.level&&latest.damageHundredths===current.damageHundredths&&await verifyTarget(tx);
    };
    checks={verify};
    if(wearOnHit&&current.weaponId)
     checks.effect=async tx=>await personalStorage.applyCombatWearInTransaction(tx,sessionId,current)&&await verifyTarget(tx);
   }
   let result;
   try{result=lifecycle.attack(sessionId,targetId)}finally{weaponDamage=null}
   if(atomicInventoryDeath&&result.ok&&result.downed){
    const checkpoint=lifecycle.exportAccountCheckpoint(target);
    if(!checkpoint||checkpoint.downedAt===null||!lethalTargetState||deathIds.has(target))return fail();
    const deathId='death_'+globalThis.crypto.randomUUID();
    if(!idOk(deathId))return fail();
    const transition=Object.freeze({atMs:checkpoint.downedAt,cause:'pvp',
     position:Object.freeze({...checkpoint.movement.position})});
    deathIds.set(target,deathId);
    const priorEffect=checks?.effect;
    checks={...checks,effect:async tx=>{
     if(priorEffect&&await priorEffect(tx)!==true)return false;
     const state=await personalStorage.lifecycleSnapshotInTransaction(tx,targetId);
     if(!matchesInventoryLifecycle(state,target,{downedAt:null})||state.revision!==lethalTargetState.revision)return false;
     const applied=await personalStorage.dropOnDeathInTransaction(tx,deathId,{accountId:target,revision:state.revision,transition});
     if(!applied?.ok||applied.deathId!==deathId)return false;
     const final=await personalStorage.lifecycleSnapshotInTransaction(tx,targetId);
     return matchesInventoryLifecycle(final,target,{...checkpoint,deathId})&&final.revision===state.revision+1;
    }};
   }
   // Failed attempts may update the server attempt throttle. Save both
   // account states as one batch even on denial, before returning anything.
   if(!await persist([actor,target],result.ok?checks:undefined))return fail();
   return result;
  });
 }
 function tick(){
  return enqueue(async()=>{
   const downed=new Map();
   if(atomicInventoryRespawn){
    for(const [accountId,sessionId] of active){
     const checkpoint=boundCheckpoint(accountId);
     if(!checkpoint)return fail();
     if(checkpoint.downedAt!==null)downed.set(sessionId,checkpoint);
    }
   }
   const result=lifecycle.tick();
   if(!result.ok)return fail();
   let checks;
   if(atomicInventoryRespawn&&result.respawned.length){
    checks={effect:async tx=>{
     for(const sessionId of result.respawned){
      const accountId=sessions.get(sessionId),prior=downed.get(sessionId);
      if(!prior||!idOk(prior.deathId)||prior.accountId!==accountId)return false;
      const state=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
      if(!matchesInventoryLifecycle(state,accountId,prior))return false;
      const applied=await personalStorage.respawnAfterDeathInTransaction(tx,prior.deathId,{accountId,revision:state.revision});
      if(!applied?.ok||applied.revision!==state.revision+1)return false;
      const final=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
      if(!matchesInventoryLifecycle(final,accountId,{downedAt:null})||final.revision!==applied.revision)return false;
     }
     return true;
    }};
   }
   if(!await persist([...active.keys()],checks,{skipUnchanged:roomFencing}))return fail();
   return {ok:true,respawned:result.respawned};
  });
 }
 // Compose release with the detached checkpoint, and with intent preparation
 // when present. A failed effect rolls back all durable writes; room quarantines.
 function withCapacityRelease(accountId,checks){
  if(!capacityLedger)return checks;
  const slot=activeCapacitySlots.get(accountId),grant=grants.get(accountId),priorEffect=checks?.effect;
  return {...checks,effect:async tx=>{
   if(priorEffect&&await priorEffect(tx)!==true)return false;
   return capacityLedger.releaseInTransaction(tx,slot,grant);
  }};
 }
 function disconnect(sessionId){
  return enqueue(async()=>{
   const accountId=sessions.get(sessionId);
   if(!accountId)return deny('unknown-session');
   if(!lifecycle.disconnect(sessionId)||!await persist([accountId],withCapacityRelease(accountId)))return fail();
   activeCapacitySlots.delete(accountId);
   sessions.delete(sessionId);active.delete(accountId);grants.delete(accountId);
   // A later admission may carry a newer durable checkpoint after a room
   // handoff. Never retain disconnected state as authority in fenced mode.
   // Eviction follows the successful commit above; legacy rooms unchanged.
   if(requireAccountFence){
    if(!lifecycle.evictInactiveAccount(accountId))return fail();
    revisions.delete(accountId);deathIds.delete(accountId);
   }
   return {ok:true};
  });
 }
 // Private, trusted coordinator entry point. Keep source detachment and
 // transfer in the same serialized room operation. Never expose to packets.
 // Only inventory-free prototype rooms may opt in. Eligibility/capacity and
 // terrain verification must be supplied by a trusted read-only coordinator;
 // it must not reenter the room queue or perform network side effects.
 // Destination admission is separate; no automatic retry after uncertainty.
 function handoffTo(sessionId,{destination,position,verifyHandoff,allowReciprocalReturn=false,transferId=null,destinationReservationId=null}={}){
  const next=destination&&{roomId:destination.roomId,roomEpoch:destination.roomEpoch,sessionId:destination.sessionId};
  const spawn=position&&{x:position.x,y:position.y,z:position.z};
  return enqueue(async()=>{
   if(!requireAccountFence||personalStorage!==null)return deny('room-handoff-disabled');
   if((capacityLedger||destinationReservationId!==null)&&(!idOk(transferId)||!idOk(destinationReservationId)))return deny('invalid-handoff');
   if(!next||typeof next.roomId!=='string'||!next.roomId||next.roomId.length>128||next.roomId===roomId||
      !Number.isSafeInteger(next.roomEpoch)||next.roomEpoch<1||!idOk(next.sessionId)||
      !spawn||!['x','y','z'].every(k=>Number.isFinite(spawn[k])&&Math.abs(spawn[k])<50000)||
      typeof verifyHandoff!=='function'||typeof allowReciprocalReturn!=='boolean'||(transferId!==null&&!idOk(transferId)))return deny('invalid-handoff');
   const accountId=sessions.get(sessionId),grant=grants.get(accountId);
   if(!accountId||!grant)return deny('unknown-session');
   const current=snapshot(sessionId);
   if(!current||current.downed||current.health<=0)return deny('downed-handoff-disabled');
   const nextRevision=revisions.get(accountId)+1;
   const intentChecks=transferId===null?undefined:{effect:tx=>store.prepareHandoffInTransaction(tx,{
    accountGrant:grant,transferId,sourceRevision:nextRevision,destination:next,position:spawn,allowReciprocalReturn,destinationReservationId})};
   if(!lifecycle.disconnect(sessionId)||!await persist([accountId],withCapacityRelease(accountId,intentChecks)))return fail();
   activeCapacitySlots.delete(accountId);
   const expectedRevision=revisions.get(accountId);
   sessions.delete(sessionId);active.delete(accountId);grants.delete(accountId);
   if(!lifecycle.evictInactiveAccount(accountId))return fail();
   revisions.delete(accountId);deathIds.delete(accountId);
   const result=await store.handoff({accountGrant:grant,expectedRevision,destination:next,
    position:spawn,verifyHandoff,allowReciprocalReturn,transferId,requirePreparedIntent:transferId!==null,destinationReservationId});
   if(!result.ok)return {ok:false,reason:'handoff-recovery-required',sourceDetached:true,...(transferId===null?{}:{transferId})};
   return {...result,sourceDetached:true,destinationAdmissionRequired:true};
  });
 }
 // Trusted authenticated caller supplies only intent identity and revision;
 // position/health are taken from the serialized, durable room checkpoint.
 function claimDeathLoot(sessionId,deathId,intentId,revision){
  return enqueue(async()=>{
   if(!atomicLootClaim)return deny('loot-claim-disabled');
   const accountId=sessions.get(sessionId);
   if(!accountId||!idOk(deathId)||!idOk(intentId)||!Number.isSafeInteger(revision)||revision<0||
      revision>=Number.MAX_SAFE_INTEGER)return deny('invalid-loot-claim');
   const local=snapshot(sessionId);
   if(!local||local.downed||local.health<=0)return deny('inactive-fighter');
   const trusted=movement.trustedSnapshot(sessionId,roomId);
   if(!trusted)return deny('loot-claim-position-unverified');
   const sameTrustedPosition=()=>{
    const current=movement.trustedSnapshot(sessionId,roomId);
    return current&&current.observedAtMs===trusted.observedAtMs&&
     ['x','y','z'].every(axis=>current.position[axis]===trusted.position[axis]);
   };
   const settled=await store.runAccountEffect(accountId,epoch,revisions.get(accountId),async(tx,checkpoint)=>{
    const health=checkpoint.version===1?checkpoint.hp:checkpoint.hpHundredths/100;
    const position=checkpoint.movement.position;
    if(health!==local.health||checkpoint.downedAt!==null||
       !['x','y','z'].every(axis=>position[axis]===local.position[axis]))throw Error('Stale local loot claimant');
    const state=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
    if(!matchesInventoryLifecycle(state,accountId,checkpoint))throw Error('Loot claimant lifecycle changed');
    if(state.revision!==revision)return deny('storage-revision-changed');
    if(!sameTrustedPosition())return deny('loot-claim-position-unverified');
    const expected=Object.freeze({accountId,health,observedAtMs:trusted.observedAtMs,
     position:Object.freeze({...position})});
    const result=await personalStorage.claimDeathDropInTransaction(tx,sessionId,deathId,intentId,revision,expected);
    if(result?.ok){
     const final=await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId);
     if(!sameTrustedPosition()||!matchesInventoryLifecycle(final,accountId,checkpoint)||final.revision!==revision+1)
      throw Error('Loot claimant authorization changed');
    }
    return result;
   },{accountGrant:grants.get(accountId)});
   if(!settled.ok)return fail();
   return settled.result;
  },{fencedRead:true});
 }
 function readSnapshot(sessionId){
  return enqueue(async()=>{
   const accountId=sessions.get(sessionId);
   if(!accountId){
    if(roomFencing&&epoch!==null&&!await store.checkFence(epoch))return fail();
    return deny('unknown-session');
   }
   // A competing instance may have advanced this account since our last write.
   // Validate the durable revision before publishing a private snapshot. This
   // is a point-in-time check, not a distributed room lease or production fencing.
   const verify=requireInventoryLifecycleOnJoin?async(tx,checkpoint,revision)=>{
    if(!checkpoint||revision!==revisions.get(accountId))return false;
    return matchesInventoryLifecycle(await personalStorage.lifecycleSnapshotInTransaction(tx,sessionId),accountId,checkpoint);
   }:null;
   const stored=await store.load(accountId,epoch,{verify,accountGrant:grants.get(accountId)});
   if(!stored.ok||!stored.checkpoint||stored.revision!==revisions.get(accountId))return fail();
   const current=snapshot(sessionId);
   return current?{ok:true,snapshot:current}:fail();
  },{fencedRead:true});
 }
 return Object.freeze({join,input,attack,tick,disconnect,readSnapshot,claimDeathLoot,handoffTo,reserveAdmission,cancelAdmissionReservation,reconcileEmptyCapacityEpoch,reconcileActiveCapacityEpoch,reviewedForProduction:false});
}
