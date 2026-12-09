/**
 * Versioned, server-private combat checkpoint codec.
 * No browser import/export, no session IDs, no inventory or wallet state.
 * Callers must scope storage by authenticated account AND room.
 * Decoding is structural validation only; movement.join must independently
 * revalidate saved ground and collision before allowing the player to return.
 */
import {createCrossRoomAccountFence} from './cross-room-account-fence.mjs';
import {createDurableRoomCapacityLedger} from './durable-room-capacity-ledger.mjs';
const idOk=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(id);
const tick=n=>Number.isSafeInteger(n)&&n>=0;
const point=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<50000);
export function decodeCombatCheckpoint(raw,{accountId,roomId,nowMs}={}){
 if(!idOk(accountId)||typeof roomId!=='string'||!roomId||!tick(nowMs)||
    !raw||![1,2].includes(raw.version)||raw.accountId!==accountId||raw.roomId!==roomId||
    !tick(raw.savedAtMs)||raw.savedAtMs>nowMs||
    (raw.version===1&&(!Number.isInteger(raw.hp)||raw.hp<0||raw.hp>500||raw.hp%5!==0))||
    (raw.version===2&&(!Number.isSafeInteger(raw.hpHundredths)||raw.hpHundredths<0||raw.hpHundredths>50_000)))return null;
 const health=raw.version===1?raw.hp*100:raw.hpHundredths;
 const timestamp=t=>t===null||(tick(t)&&t<=raw.savedAtMs);
 if(!timestamp(raw.downedAt)||!timestamp(raw.lastAttack)||!timestamp(raw.lastAttempt)||
    (health===0)!==(raw.downedAt!==null)||
    (raw.lastAttack!==null&&(raw.lastAttempt===null||raw.lastAttack>raw.lastAttempt)))return null;
 // Optional server-private identity for a bound downed lifecycle. Legacy
 // checkpoints without it remain readable; alive checkpoints cannot carry it.
 if(Object.hasOwn(raw,'deathId')&&(health!==0||!idOk(raw.deathId)))return null;
 const m=raw.movement;
 if(!m||m.roomId!==roomId||!point(m.position)||
    !Number.isSafeInteger(m.stamina)||m.stamina<0||m.stamina>200000||
    typeof m.exhausted!=='boolean'||typeof m.downed!=='boolean'||m.downed!==(health===0)||
    (m.stamina===0&&!m.exhausted)||(m.exhausted&&m.stamina>=40000))return null;
 // Copy only allowed fields; no prototype or extra payload survives.
 return {version:raw.version,accountId,roomId,savedAtMs:raw.savedAtMs,
  ...(raw.version===1?{hp:raw.hp}:{hpHundredths:health}),downedAt:raw.downedAt,
  ...(Object.hasOwn(raw,'deathId')?{deathId:raw.deathId}:{}),
  lastAttack:raw.lastAttack,lastAttempt:raw.lastAttempt,movement:{roomId,
   position:{x:m.position.x,y:m.position.y,z:m.position.z},stamina:m.stamina,
   exhausted:m.exhausted,downed:m.downed}};
}


/**
 * Durable Object storage adapter. A batch can commit the attacker's cooldown
 * and target's HP together, or neither on a revision conflict. The live
 * gateway still needs transactional orchestration before acknowledging hits.
 */
export function createCombatCheckpointStore({storage,roomId,clock=()=>Date.now(),requireAccountFence=false}={}){
 if(typeof storage?.transaction!=='function'||typeof roomId!=='string'||!roomId||roomId.length>128||
    (typeof requireAccountFence!=='boolean'||typeof clock!=='function'))throw Error('Explicit transactional server storage required');
 const key=id=>'game:combat:v1:'+encodeURIComponent(roomId)+':'+id;
 const fenceKey='game:combat:fence:v1:'+encodeURIComponent(roomId);
 // Bounded latest committed handoff receipt per account, not an admission ACK.
 const receiptKey=id=>'game:combat:handoff-receipt:v1:'+id;
 const intentKey=id=>'game:combat:handoff-intent:v1:'+id;
 const validEpoch=n=>Number.isSafeInteger(n)&&n>0;
 const accountFence=requireAccountFence?createCrossRoomAccountFence({storage}):null;
 // Server-only grants are copied before the first await and must match every
 // account, the room and its epoch. Legacy unprotected stores remain unchanged.
 function copyGrant(grant){return grant&&{accountId:grant.accountId,roomId:grant.roomId,sessionId:grant.sessionId,roomEpoch:grant.roomEpoch,generation:grant.generation}}
 async function verifyAccounts(tx,ids,epoch,grants){
  if(!accountFence)return true;
  if(!validEpoch(epoch)||!Array.isArray(grants)||grants.length!==ids.length)return false;
  const byId=new Map(grants.map(g=>[g?.accountId,g]));
  if(byId.size!==ids.length)return false;
  for(const id of ids){const g=byId.get(id);
   if(!g||g.roomId!==roomId||g.roomEpoch!==epoch||!await accountFence.checkInTransaction(tx,g))return false;
  }
  return true;
 }
 async function acquireFence(expectedEpoch){
  if(expectedEpoch!==undefined&&expectedEpoch!==0&&!validEpoch(expectedEpoch))return invalid('invalid-expected-epoch');
  try{return await storage.transaction(async tx=>{
   const prior=await tx.get(fenceKey);
   if(prior!==undefined&&(!validEpoch(prior)||prior===Number.MAX_SAFE_INTEGER))return invalid('invalid-room-fence');
   if(expectedEpoch!==undefined&&(prior??0)!==expectedEpoch)return invalid('room-fence-conflict');
   const epoch=(prior??0)+1;
   await tx.put(fenceKey,epoch);
   return {ok:true,epoch};
  })}catch{return invalid('room-fence-unavailable')}
 }
 async function verifyFence(tx,epoch){
  const current=await tx.get(fenceKey);
  return epoch===null?current===undefined:validEpoch(epoch)&&current===epoch;
 }
 async function checkFence(epoch){
  try{return await storage.transaction(tx=>verifyFence(tx,epoch))}catch{return false}
 }
 const invalid=reason=>({ok:false,reason});
 function read(raw,id,now){
  if(raw===undefined)return {ok:true,revision:0,checkpoint:null};
  if(!raw||!Number.isSafeInteger(raw.revision)||raw.revision<1)return invalid('invalid-stored-checkpoint');
  const checkpoint=decodeCombatCheckpoint(raw.checkpoint,{accountId:id,roomId,nowMs:now});
  return checkpoint?{ok:true,revision:raw.revision,checkpoint}:invalid('invalid-stored-checkpoint');
 }
 // Optional trusted read-only validator runs within the same fenced transaction.
 async function load(accountId,epoch=null,{verify=null,accountGrant=null}={}){
  const now=clock(),grants=[copyGrant(accountGrant)];
  if(!idOk(accountId)||!tick(now)||(verify!==null&&typeof verify!=='function'))return invalid('invalid-checkpoint-request');
  try{return await storage.transaction(async tx=>{
   if(!await verifyFence(tx,epoch))return invalid('room-fence-lost');
   if(!await verifyAccounts(tx,[accountId],epoch,grants))return invalid('account-fence-lost');
   const stored=read(await tx.get(key(accountId)),accountId,now);
   if(!stored.ok)return stored;
   if(verify&&await verify(tx,stored.checkpoint,stored.revision)!==true)return invalid('checkpoint-authorization-changed');
   return stored;
  })}
  catch{return invalid('checkpoint-storage-unavailable')}
 }
 async function saveBatch(changes,{verify=null,effect=null,validateFinal=null,epoch=null,skipUnchanged=false,accountGrants=null}={}){
  const now=clock(),grants=Array.isArray(accountGrants)&&accountGrants.length<=32?accountGrants.map(copyGrant):null;
  if(typeof skipUnchanged!=='boolean'||(skipUnchanged&&(verify!==null||effect!==null))||[verify,effect,validateFinal].some(fn=>fn!==null&&typeof fn!=='function')||!tick(now)||!Array.isArray(changes)||!changes.length||changes.length>32)return invalid('invalid-checkpoint-batch');
  const prepared=[],seen=new Set();
  for(const change of changes){
   const id=change?.accountId,revision=change?.expectedRevision;
   if(!idOk(id)||seen.has(id)||!Number.isSafeInteger(revision)||revision<0||revision>=Number.MAX_SAFE_INTEGER)
    return invalid('invalid-checkpoint-batch');
   const checkpoint=decodeCombatCheckpoint(change.checkpoint,{accountId:id,roomId,nowMs:now});
   if(!checkpoint)return invalid('invalid-checkpoint-batch');
   prepared.push({id,revision,checkpoint});seen.add(id);
  }
  try{
   return await storage.transaction(async tx=>{
    if(!await verifyFence(tx,epoch))return invalid('room-fence-lost');
    if(!await verifyAccounts(tx,prepared.map(c=>c.id),epoch,grants))return invalid('account-fence-lost');
    if(verify&&await verify(tx)!==true)return invalid('checkpoint-authorization-changed');
    for(const change of prepared){
     const prior=read(await tx.get(key(change.id)),change.id,now);
     if(!prior.ok)return prior;
     if(prior.revision!==change.revision)return invalid('checkpoint-revision-conflict');
     if(prior.checkpoint&&change.checkpoint.savedAtMs<prior.checkpoint.savedAtMs)
      return invalid('checkpoint-time-rollback');
     if(prior.checkpoint?.deathId&&change.checkpoint.downedAt!==null&&
        (change.checkpoint.deathId!==prior.checkpoint.deathId||
         change.checkpoint.downedAt!==prior.checkpoint.downedAt))
      return invalid('checkpoint-death-identity-conflict');
     // Both checkpoints are canonical decoded values. Only save time may differ.
     if(skipUnchanged&&prior.checkpoint){
      const {savedAtMs:oldTime,...oldState}=prior.checkpoint;
      const {savedAtMs:newTime,...newState}=change.checkpoint;
      change.unchanged=JSON.stringify(oldState)===JSON.stringify(newState);
     }
    }
    const revisions={};
    for(const change of prepared){
     const revision=change.revision+(change.unchanged?0:1);
     if(!change.unchanged)await tx.put(key(change.id),{revision,checkpoint:change.checkpoint});
     // Account IDs are regex-validated; define own keys without prototype mutation.
     Object.defineProperty(revisions,change.id,{value:revision,enumerable:true});
    }
    if(verify&&await verify(tx)!==true)throw Error('Combat checkpoint authorization changed during writes');
    if(effect&&await effect(tx)!==true)throw Error('Combat checkpoint effect could not commit');
    // Trusted read-only final validation applies to every row, even if no put.
    if(validateFinal&&await validateFinal(tx)!==true)throw Error('Combat checkpoint final validation failed');
    if(!await verifyAccounts(tx,prepared.map(c=>c.id),epoch,grants))throw Error('Account fence changed during checkpoint commit');
    return {ok:true,revisions};
   });
  }catch{return invalid('checkpoint-storage-unavailable')}
 }
 // Trusted server-only effect scoped to an existing fenced account revision.
 // The effect owns its denial semantics (e.g. marking expired loot); throws
 // abort all staged writes. No HP mutation or new checkpoint is performed.
 async function runAccountEffect(accountId,epoch,expectedRevision,effect,{accountGrant=null}={}){
  const now=clock(),grants=[copyGrant(accountGrant)];
  if(!idOk(accountId)||!validEpoch(epoch)||!Number.isSafeInteger(expectedRevision)||expectedRevision<1||
     !tick(now)||typeof effect!=='function')return invalid('invalid-checkpoint-request');
  try{return await storage.transaction(async tx=>{
   if(!await verifyFence(tx,epoch))return invalid('room-fence-lost');
   const stored=read(await tx.get(key(accountId)),accountId,now);
   if(!stored.ok)return stored;
   if(!await verifyAccounts(tx,[accountId],epoch,grants))return invalid('account-fence-lost');
   if(!stored.checkpoint||stored.revision!==expectedRevision)return invalid('checkpoint-revision-conflict');
   const result=await effect(tx,stored.checkpoint);
   if(!result||typeof result.ok!=='boolean')throw Error('Invalid trusted account effect');
   if(!await verifyAccounts(tx,[accountId],epoch,grants))throw Error('Account fence changed during account effect');
   return {ok:true,result};
  })}catch{return invalid('checkpoint-storage-unavailable')}
 }
 // Bounded latest transfer intent, stored atomically with the source's
 // detached checkpoint. Private trusted room adapter only, not a client API.
 const validRoom=id=>typeof id==='string'&&id.length>0&&id.length<=128;
 const sameGrant=(a,b)=>!!a&&!!b&&['accountId','roomId','sessionId','roomEpoch','generation'].every(k=>a[k]===b[k]);
 const sameDestination=(a,b)=>!!a&&!!b&&['roomId','roomEpoch','sessionId'].every(k=>a[k]===b[k]);
 const samePoint=(a,b)=>point(a)&&point(b)&&['x','y','z'].every(k=>a[k]===b[k]);
 function validIntent(row,id){
  const g=row?.sourceGrant,d=row?.destination;
  return !!row&&row.version===1&&row.accountId===id&&idOk(row.transferId)&&
   ['prepared','committed','cancelled'].includes(row.status)&&g?.accountId===id&&
   validRoom(g.roomId)&&idOk(g.sessionId)&&validEpoch(g.roomEpoch)&&validEpoch(g.generation)&&
   validEpoch(row.sourceRevision)&&row.sourceRevision<Number.MAX_SAFE_INTEGER&&
   d&&validRoom(d.roomId)&&d.roomId!==g.roomId&&validEpoch(d.roomEpoch)&&idOk(d.sessionId)&&
   point(row.position)&&typeof row.allowReciprocalReturn==='boolean'&&
   (row.destinationReservationId===undefined||row.destinationReservationId===null||idOk(row.destinationReservationId))&&tick(row.preparedAtMs)&&
   (row.status==='prepared'?!Object.hasOwn(row,'resolvedAtMs'):
    tick(row.resolvedAtMs)&&row.resolvedAtMs>=row.preparedAtMs);
 }
 function matchesIntent(row,grant,transferId,revision,destination,position,allowReciprocalReturn,destinationReservationId){
  return row.status==='prepared'&&row.transferId===transferId&&sameGrant(row.sourceGrant,grant)&&
   row.sourceRevision===revision&&sameDestination(row.destination,destination)&&
   samePoint(row.position,position)&&row.allowReciprocalReturn===allowReciprocalReturn&&
   (row.destinationReservationId??null)===destinationReservationId;
 }
 async function prepareHandoffInTransaction(tx,{accountGrant,transferId,sourceRevision,destination,position,allowReciprocalReturn=false,destinationReservationId=null}={}){
  const grant=copyGrant(accountGrant),now=clock();
  const next=destination&&{roomId:destination.roomId,roomEpoch:destination.roomEpoch,sessionId:destination.sessionId};
  const spawn=position&&{x:position.x,y:position.y,z:position.z};
  const row={version:1,accountId:grant?.accountId,transferId,status:'prepared',sourceGrant:grant,
   sourceRevision,destination:next,position:spawn,allowReciprocalReturn,destinationReservationId,preparedAtMs:now};
  if(!accountFence||!grant||!idOk(grant.accountId)||grant.roomId!==roomId||!validIntent(row,grant.accountId))return false;
  const id=grant.accountId,previous=await tx.get(intentKey(id)),receipt=await tx.get(receiptKey(id));
  if(previous!==undefined&&(!validIntent(previous,id)||previous.status==='prepared'||
     previous.transferId===transferId||previous.sourceGrant.generation>grant.generation||now<previous.resolvedAtMs))return false;
  if(receipt!==undefined&&(!validReceipt(receipt,id)||receipt.transferId===transferId||
     receipt.destinationGrant.generation>grant.generation||now<receipt.committedAtMs))return false;
  if(!await verifyFence(tx,grant.roomEpoch)||!await accountFence.checkInTransaction(tx,grant)||
     await tx.get('game:combat:fence:v1:'+encodeURIComponent(next.roomId))!==next.roomEpoch)return false;
  const saved=read(await tx.get(key(id)),id,now);
  if(!saved.ok||!saved.checkpoint||saved.checkpoint.downedAt!==null||saved.revision!==sourceRevision)return false;
  await tx.put(intentKey(id),row);
  return true;
 }
 // Explicit cancellation only while the exact source grant and room epoch
 // still own a valid checkpoint. It never transfers ownership or joins a room.
 async function cancelHandoffIntent(accountGrant,transferId){
  const grant=copyGrant(accountGrant),now=clock();
  if(!accountFence||!grant||!idOk(grant.accountId)||grant.roomId!==roomId||!idOk(transferId)||!tick(now))
   return invalid('invalid-handoff-intent-request');
  try{return await storage.transaction(async tx=>{
   const id=grant.accountId,row=await tx.get(intentKey(id));
   if(!validIntent(row,id)||row.transferId!==transferId||row.status!=='prepared'||
      !sameGrant(row.sourceGrant,grant)||now<row.preparedAtMs)return invalid('handoff-intent-conflict');
   if(!await verifyFence(tx,grant.roomEpoch)||!await accountFence.checkInTransaction(tx,grant))
    return invalid('account-fence-lost');
   const saved=read(await tx.get(key(id)),id,now),receipt=await tx.get(receiptKey(id));
   if(!saved.ok||!saved.checkpoint||saved.revision<row.sourceRevision||
      (receipt!==undefined&&(!validReceipt(receipt,id)||receipt.transferId===transferId||
       receipt.destinationGrant.generation>grant.generation)))return invalid('handoff-intent-conflict');
   await tx.put(intentKey(id),{...row,status:'cancelled',resolvedAtMs:now});
   return {ok:true};
  })}catch{return invalid('handoff-intent-unavailable')}
 }
 async function readHandoffIntent(accountId,transferId){
  if(!accountFence||!idOk(accountId)||!idOk(transferId))return invalid('invalid-handoff-intent-request');
  try{return await storage.transaction(async tx=>{
   const row=await tx.get(intentKey(accountId));
   if(row===undefined)return invalid('handoff-intent-not-found');
   if(!validIntent(row,accountId))return invalid('invalid-handoff-intent');
   if(row.transferId!==transferId||row.sourceGrant.roomId!==roomId)return invalid('handoff-intent-not-found');
   const g=row.sourceGrant;
   const sourceOwnershipCurrent=await verifyFence(tx,g.roomEpoch)&&await accountFence.checkInTransaction(tx,g);
   return {ok:true,intent:structuredClone(row),sourceOwnershipCurrent};
  })}catch{return invalid('handoff-intent-unavailable')}
 }
 // Isolated first-arrival and explicitly enabled reciprocal return candidate.
 // Trusted coordinator must quiesce the source, prove inventory-free eligibility
 // and validate destination terrain/capacity using the read-only verifier.
 // Both room fences and all account state must share this transaction store.
 // Reciprocal return requires the exact retirement generation from the
 // current source room; multi-hop and post-recovery returns remain denied.
 async function handoff({accountGrant,expectedRevision,destination,position,verifyHandoff,allowReciprocalReturn=false,transferId=null,requirePreparedIntent=false,destinationReservationId=null}={}){
  const now=clock(),grant=copyGrant(accountGrant);
  const next=destination&&{roomId:destination.roomId,roomEpoch:destination.roomEpoch,sessionId:destination.sessionId};
  const spawn=position&&{x:position.x,y:position.y,z:position.z};
  if((destinationReservationId!==null&&(!idOk(destinationReservationId)||!idOk(transferId)||!requirePreparedIntent))||typeof requirePreparedIntent!=='boolean'||(requirePreparedIntent&&!idOk(transferId))||(transferId!==null&&!idOk(transferId))||typeof allowReciprocalReturn!=='boolean'||!accountFence||!grant||!idOk(grant.accountId)||grant.roomId!==roomId||!validEpoch(grant.roomEpoch)||
     !Number.isSafeInteger(expectedRevision)||expectedRevision<1||expectedRevision>=Number.MAX_SAFE_INTEGER||
     !next||typeof next.roomId!=='string'||!next.roomId||next.roomId.length>128||next.roomId===roomId||
     !validEpoch(next.roomEpoch)||!idOk(next.sessionId)||!point(spawn)||!tick(now)||typeof verifyHandoff!=='function')
   return invalid('invalid-handoff');
  const accountId=grant.accountId,destinationKey='game:combat:v1:'+encodeURIComponent(next.roomId)+':'+accountId;
  const destinationFence='game:combat:fence:v1:'+encodeURIComponent(next.roomId);
  try{return await storage.transaction(async tx=>{
   if(transferId!==null){
    const previous=await tx.get(receiptKey(accountId));
    if(previous!==undefined){
     if(!validReceipt(previous,accountId))return invalid('invalid-handoff-receipt');
     if(previous.transferId===transferId)return invalid('handoff-already-recorded');
     if(previous.destinationGrant.generation>grant.generation)return invalid('handoff-receipt-ahead');
    }
   }
   const intent=await tx.get(intentKey(accountId));
   if(intent!==undefined&&!validIntent(intent,accountId))return invalid('invalid-handoff-intent');
   const prepared=intent?.status==='prepared';
   if((requirePreparedIntent||prepared)&&(!prepared||
      !matchesIntent(intent,grant,transferId,expectedRevision,next,spawn,allowReciprocalReturn,destinationReservationId)||
      now<intent.preparedAtMs))return invalid('handoff-intent-conflict');
   if(intent&&!prepared&&intent.transferId===transferId)return invalid('handoff-intent-conflict');
   if(!await verifyFence(tx,grant.roomEpoch)||await tx.get(destinationFence)!==next.roomEpoch)return invalid('room-fence-lost');
   if(!await verifyAccounts(tx,[accountId],grant.roomEpoch,[grant]))return invalid('account-fence-lost');
   const sourceRaw=await tx.get(key(accountId)),prior=read(sourceRaw,accountId,now);
   if(!prior.ok)return prior;
   if(!prior.checkpoint||prior.revision!==expectedRevision)return invalid('checkpoint-revision-conflict');
   if(prior.checkpoint.downedAt!==null)return invalid('downed-handoff-disabled');
   const destinationRaw=await tx.get(destinationKey);
   let destinationRevision=1;
   if(destinationRaw!==undefined){
    if(!allowReciprocalReturn)return invalid('destination-checkpoint-exists');
    // Only the exact source-generated tombstone is eligible. Never overwrite
    // an active, malformed, unrelated or older retired checkpoint.
    if(!destinationRaw||Object.keys(destinationRaw).sort().join(',')!=='generation,revision,transferredTo'||
       destinationRaw.transferredTo!==roomId||destinationRaw.generation!==grant.generation||
       !Number.isSafeInteger(destinationRaw.revision)||destinationRaw.revision<2||
       destinationRaw.revision>=Number.MAX_SAFE_INTEGER)return invalid('destination-retirement-conflict');
    destinationRevision=destinationRaw.revision+1;
   }
   const migrated=decodeCombatCheckpoint({...prior.checkpoint,roomId:next.roomId,savedAtMs:now,
    movement:{...prior.checkpoint.movement,roomId:next.roomId,position:spawn}},{accountId,roomId:next.roomId,nowMs:now});
   if(!migrated)return invalid('invalid-destination-checkpoint');
   // Callback is trusted and read-only; pass copies, not mutable commit inputs.
   if(await verifyHandoff(tx,structuredClone({source:prior.checkpoint,destination:migrated,
     sourceGrant:grant,destinationOwner:next,expectedRevision,destinationRevision}))!==true)throw Error('Handoff eligibility denied');
   if(!await verifyFence(tx,grant.roomEpoch)||await tx.get(destinationFence)!==next.roomEpoch||
      JSON.stringify(await tx.get(key(accountId)))!==JSON.stringify(sourceRaw)||
      JSON.stringify(await tx.get(destinationKey))!==JSON.stringify(destinationRaw)||
      JSON.stringify(await tx.get(intentKey(accountId)))!==JSON.stringify(intent))throw Error('Handoff state changed');
   const moved=await accountFence.transferInTransaction(tx,grant,next);
   if(!moved.ok)throw Error('Handoff ownership changed');
   // A durable destination ledger must not be bypassed via the legacy path.
   const destinationLedgerKey='game:room-capacity:v1:'+encodeURIComponent(next.roomId);
   if(destinationReservationId!==null||await tx.get(destinationLedgerKey)!==undefined){
    const ledger=createDurableRoomCapacityLedger({storage,roomId:next.roomId});
    if(!await ledger.bindTransferInTransaction(tx,{...next,accountId,reservationId:destinationReservationId},moved.grant,transferId))
     throw Error('Destination capacity reservation changed');
   }
   await tx.put(destinationKey,{revision:destinationRevision,checkpoint:migrated});
   // A retired source row must never decode as a playable checkpoint.
   await tx.put(key(accountId),{revision:expectedRevision+1,transferredTo:next.roomId,generation:moved.grant.generation});
   if(transferId!==null)await tx.put(receiptKey(accountId),{version:1,transferId,accountId,sourceRoomId:roomId,
    sourceRevision:expectedRevision,sourceGeneration:grant.generation,destinationGrant:moved.grant,
    destinationRevision,committedAtMs:now});
   if(prepared)await tx.put(intentKey(accountId),{...intent,status:'committed',resolvedAtMs:now});
   return {ok:true,grant:moved.grant,revision:destinationRevision,...(transferId===null?{}:{transferId})};
  })}catch{return invalid('handoff-unavailable')}
 }
 function validReceipt(row,id){
  const g=row?.destinationGrant;
  return !!row&&row.version===1&&row.accountId===id&&idOk(row.transferId)&&
   typeof row.sourceRoomId==='string'&&row.sourceRoomId.length>0&&row.sourceRoomId.length<=128&&
   validEpoch(row.sourceRevision)&&validEpoch(row.sourceGeneration)&&validEpoch(row.destinationRevision)&&
   tick(row.committedAtMs)&&g?.accountId===id&&idOk(g.sessionId)&&
   typeof g.roomId==='string'&&g.roomId.length>0&&g.roomId.length<=128&&g.roomId!==row.sourceRoomId&&
   validEpoch(g.roomEpoch)&&validEpoch(g.generation)&&g.generation===row.sourceGeneration+1&&
   (Object.hasOwn(row,'admissionRevision')||Object.hasOwn(row,'admittedAtMs')?
    validEpoch(row.admissionRevision)&&row.admissionRevision===row.destinationRevision+1&&
    tick(row.admittedAtMs)&&row.admittedAtMs>=row.committedAtMs:true);
 }
 // Trusted room adapter only. The receipt must match the exact destination
 // grant and original transferred checkpoint revision. Called inside the
 // admission checkpoint transaction; false requires rollback by the caller.
 async function pendingAdmissionInTransaction(tx,grant,transferId,expectedRevision){
  if(!accountFence||!grant||!idOk(grant.accountId)||grant.roomId!==roomId||!idOk(transferId)||
     !validEpoch(expectedRevision)||expectedRevision>=Number.MAX_SAFE_INTEGER)return false;
  const row=await tx.get(receiptKey(grant.accountId)),g=row?.destinationGrant;
  if(!validReceipt(row,grant.accountId)||row.transferId!==transferId||
     Object.hasOwn(row,'admissionRevision')||row.destinationRevision!==expectedRevision||
     g.roomId!==grant.roomId||g.sessionId!==grant.sessionId||g.roomEpoch!==grant.roomEpoch||g.generation!==grant.generation)
   return false;
  return await verifyFence(tx,grant.roomEpoch)&&await accountFence.checkInTransaction(tx,grant);
 }
 async function recordAdmissionInTransaction(tx,grant,transferId,expectedRevision){
  if(!await pendingAdmissionInTransaction(tx,grant,transferId,expectedRevision))return false;
  const now=clock(),row=await tx.get(receiptKey(grant.accountId));
  if(!tick(now)||now<row.committedAtMs)return false;
  const stored=read(await tx.get(key(grant.accountId)),grant.accountId,now);
  if(!stored.ok||!stored.checkpoint||stored.revision!==expectedRevision+1)return false;
  await tx.put(receiptKey(grant.accountId),{...row,admissionRevision:stored.revision,admittedAtMs:now});
  return true;
 }
 // Trusted coordinator recovery read only. A receipt is historical evidence
 // of storage commit, not proof of current ownership or destination admission.
 // Only the latest receipt is retained. Absence does NOT prove non-commit.
 async function readHandoffReceipt(accountId,transferId){
  if(!accountFence||!idOk(accountId)||!idOk(transferId))return invalid('invalid-handoff-receipt-request');
  try{return await storage.transaction(async tx=>{
   const row=await tx.get(receiptKey(accountId));
   if(row===undefined)return invalid('handoff-receipt-not-found');
   if(!validReceipt(row,accountId))return invalid('invalid-handoff-receipt');
   if(row.transferId!==transferId||row.sourceRoomId!==roomId)return invalid('handoff-receipt-not-found');
   const g=copyGrant(row.destinationGrant);
   const ownershipCurrent=await accountFence.checkInTransaction(tx,g)&&
    await tx.get('game:combat:fence:v1:'+encodeURIComponent(g.roomId))===g.roomEpoch;
   return {ok:true,receipt:structuredClone(row),ownershipCurrent,
    destinationAdmissionCheckpointCommitted:Object.hasOwn(row,'admissionRevision'),destinationAdmissionConfirmed:false};
  })}catch{return invalid('handoff-receipt-unavailable')}
 }
 // Ordinary living checkpoints are eligible by default. An explicit private
 // HP-only recovery may include downed checkpoints without an inventory death
 // binding. Transfer history and bound deaths remain excluded. No state rewrite.
 async function recoverActiveCapacityEpoch(previousEpoch,nextEpoch,plan,{includeUnboundDowned=false}={}){
  if(!accountFence)return invalid('capacity-recovery-disabled');
  if(typeof includeUnboundDowned!=='boolean')return invalid('invalid-capacity-epoch-recovery');
  const ledger=createDurableRoomCapacityLedger({storage,roomId});
  return ledger.reconcileActiveEpoch(previousEpoch,nextEpoch,plan,async(tx,prior)=>{
   const now=clock();
   if(!tick(now))return false;
   const stored=read(await tx.get(key(prior.accountId)),prior.accountId,now);
   if(!stored.ok||!stored.checkpoint||stored.revision>=Number.MAX_SAFE_INTEGER)return false;
   if(stored.checkpoint.downedAt!==null&&(!includeUnboundDowned||Object.hasOwn(stored.checkpoint,'deathId')))return false;
   // Transfer journal recovery must be handled separately, even when its
   // historical record is resolved. Never silently supersede that evidence.
   return await tx.get(intentKey(prior.accountId))===undefined&&
    await tx.get(receiptKey(prior.accountId))===undefined;
  });
 }
 return Object.freeze({load,saveBatch,acquireFence,checkFence,runAccountEffect,handoff,readHandoffReceipt,pendingAdmissionInTransaction,recordAdmissionInTransaction,
  recoverActiveCapacityEpoch,
  prepareHandoffInTransaction,readHandoffIntent,cancelHandoffIntent});
}
