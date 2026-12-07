/**
 * Versioned, server-private combat checkpoint codec.
 * No browser import/export, no session IDs, no inventory or wallet state.
 * Callers must scope storage by authenticated account AND room.
 * Decoding is structural validation only; movement.join must independently
 * revalidate saved ground and collision before allowing the player to return.
 */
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
 const m=raw.movement;
 if(!m||m.roomId!==roomId||!point(m.position)||
    !Number.isSafeInteger(m.stamina)||m.stamina<0||m.stamina>200000||
    typeof m.exhausted!=='boolean'||typeof m.downed!=='boolean'||m.downed!==(health===0)||
    (m.stamina===0&&!m.exhausted)||(m.exhausted&&m.stamina>=40000))return null;
 // Copy only allowed fields; no prototype or extra payload survives.
 return {version:raw.version,accountId,roomId,savedAtMs:raw.savedAtMs,
  ...(raw.version===1?{hp:raw.hp}:{hpHundredths:health}),downedAt:raw.downedAt,
  lastAttack:raw.lastAttack,lastAttempt:raw.lastAttempt,movement:{roomId,
   position:{x:m.position.x,y:m.position.y,z:m.position.z},stamina:m.stamina,
   exhausted:m.exhausted,downed:m.downed}};
}


/**
 * Durable Object storage adapter. A batch can commit the attacker's cooldown
 * and target's HP together, or neither on a revision conflict. The live
 * gateway still needs transactional orchestration before acknowledging hits.
 */
export function createCombatCheckpointStore({storage,roomId,clock=()=>Date.now(),trackDeathIdentity=false,settleLifeTransition=null}={}){
 if(typeof storage?.transaction!=='function'||typeof roomId!=='string'||!roomId||roomId.length>128||
    typeof clock!=='function'||typeof trackDeathIdentity!=='boolean'||(settleLifeTransition!==null&&(!trackDeathIdentity||typeof settleLifeTransition!=='function')))throw Error('Explicit transactional server storage required');
 const key=id=>'game:combat:v1:'+encodeURIComponent(roomId)+':'+id;
 const fenceKey='game:combat:fence:v1:'+encodeURIComponent(roomId);
 const validEpoch=n=>Number.isSafeInteger(n)&&n>0;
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
 // Stable across sessions, idle writes and ownership epochs. A new lethal
 // transition uses a new durable revision. Never derive from client input.
 async function deathId(id,revision){
  const bytes=new TextEncoder().encode(JSON.stringify(['combat-death-v1',roomId,id,revision]));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return 'death_'+Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 }
 async function read(raw,id,now){
  if(raw===undefined)return {ok:true,revision:0,checkpoint:null};
  if(!raw||!Number.isSafeInteger(raw.revision)||raw.revision<1)return invalid('invalid-stored-checkpoint');
  const checkpoint=decodeCombatCheckpoint(raw.checkpoint,{accountId:id,roomId,nowMs:now});
  if(!checkpoint)return invalid('invalid-stored-checkpoint');
  const identity=raw.deathIdentity;
  if(identity!==undefined){
   if(!trackDeathIdentity||checkpoint.downedAt===null||!identity||
      !Number.isSafeInteger(identity.revision)||identity.revision<1||identity.revision>raw.revision||
      identity.id!==await deathId(id,identity.revision))return invalid('invalid-stored-death-identity');
  }else if(trackDeathIdentity&&checkpoint.downedAt!==null)return invalid('missing-stored-death-identity');
  return {ok:true,revision:raw.revision,checkpoint,...(identity===undefined?{}:{deathIdentity:{id:identity.id,revision:identity.revision}})};

 }
 async function load(accountId,epoch=null){
  const now=clock();
  if(!idOk(accountId)||!tick(now))return invalid('invalid-checkpoint-request');
  try{return await storage.transaction(async tx=>await verifyFence(tx,epoch)?read(await tx.get(key(accountId)),accountId,now):invalid('room-fence-lost'))}
  catch{return invalid('checkpoint-storage-unavailable')}
 }
 async function saveBatch(changes,{verify=null,effect=null,epoch=null,skipUnchanged=false}={}){
  const now=clock();
  if(typeof skipUnchanged!=='boolean'||(skipUnchanged&&(verify!==null||effect!==null))||[verify,effect].some(fn=>fn!==null&&typeof fn!=='function')||!tick(now)||!Array.isArray(changes)||!changes.length||changes.length>32)return invalid('invalid-checkpoint-batch');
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
    if(verify&&await verify(tx)!==true)return invalid('checkpoint-authorization-changed');
    const transitions=[];
    for(const change of prepared){
     const prior=await read(await tx.get(key(change.id)),change.id,now);
     if(!prior.ok)return prior;
     if(prior.revision!==change.revision)return invalid('checkpoint-revision-conflict');
     if(prior.checkpoint&&change.checkpoint.savedAtMs<prior.checkpoint.savedAtMs)
      return invalid('checkpoint-time-rollback');
     change.unchanged=false;change.deathIdentity=undefined;
     if(trackDeathIdentity&&change.checkpoint.downedAt!==null){
      if(!prior.checkpoint)return invalid('missing-prior-life-checkpoint');
      if(prior.checkpoint.downedAt!==null){
       if(prior.checkpoint.downedAt!==change.checkpoint.downedAt)return invalid('death-transition-conflict');
       change.deathIdentity=prior.deathIdentity;
      }else{
       if(change.checkpoint.downedAt<prior.checkpoint.savedAtMs)return invalid('death-transition-conflict');
       const revision=change.revision+1;
       change.deathIdentity={id:await deathId(change.id,revision),revision};
      }
     }
     if(trackDeathIdentity&&prior.checkpoint){
      const previousDowned=prior.checkpoint.downedAt!==null,nextDowned=change.checkpoint.downedAt!==null;
      if(previousDowned!==nextDowned){
       const identity=nextDowned?change.deathIdentity:prior.deathIdentity;
       transitions.push(Object.freeze({kind:nextDowned?'death':'respawn',roomId,accountId:change.id,
        deathId:identity.id,deathRevision:identity.revision,checkpointRevision:change.revision+1,
        downedAt:nextDowned?change.checkpoint.downedAt:prior.checkpoint.downedAt,
        atMs:nextDowned?change.checkpoint.downedAt:change.checkpoint.savedAtMs,
        position:Object.freeze({...change.checkpoint.movement.position})}));
      }
     }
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
     if(!change.unchanged)await tx.put(key(change.id),{revision,checkpoint:change.checkpoint,...(change.deathIdentity===undefined?{}:{deathIdentity:change.deathIdentity})});
     // Account IDs are regex-validated; define own keys without prototype mutation.
     Object.defineProperty(revisions,change.id,{value:revision,enumerable:true});
    }
    if(verify&&await verify(tx)!==true)throw Error('Combat checkpoint authorization changed during writes');
    if(effect&&await effect(tx)!==true)throw Error('Combat checkpoint effect could not commit');
    // Run only for a verified durable edge, after optional hit wear.
    // The adapter must perform same-transaction storage effects only.
    if(settleLifeTransition)for(const transition of transitions)
     if(await settleLifeTransition(tx,transition)!==true)throw Error('Combat life transition could not commit');
    return {ok:true,revisions};
   });
  }catch{return invalid('checkpoint-storage-unavailable')}
 }
 return Object.freeze({load,saveBatch,acquireFence,checkFence});
}
