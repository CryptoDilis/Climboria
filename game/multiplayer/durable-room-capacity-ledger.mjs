/**
 * Private bounded room-capacity ledger. Not imported by the live gateway.
 * All rooms, account ownership and checkpoint mutations must share the same
 * authoritative transactional storage. Entries are retained across restart.
 * Epoch rollover deliberately blocks mutation until explicit reconciliation;
 * no automatic reclaim of occupied or reserved capacity.
 */
import {createCrossRoomAccountFence} from './cross-room-account-fence.mjs';
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v);
const roomOk=v=>typeof v==='string'&&v.length>0&&v.length<=128;
const epochOk=v=>Number.isSafeInteger(v)&&v>0;
const deny=reason=>({ok:false,reason});
const CAPACITY=32;
export function createDurableRoomCapacityLedger({storage,roomId}={}){
 if(typeof storage?.transaction!=='function'||!roomOk(roomId))throw Error('Explicit shared room storage required');
 const key='game:room-capacity:v1:'+encodeURIComponent(roomId);
 const fenceKey='game:combat:fence:v1:'+encodeURIComponent(roomId);
 const fence=createCrossRoomAccountFence({storage});
 const validIdentity=r=>!!r&&idOk(r.reservationId)&&idOk(r.accountId)&&idOk(r.sessionId)&&
  r.roomId===roomId&&epochOk(r.roomEpoch);
 const copy=r=>({reservationId:r?.reservationId,accountId:r?.accountId,sessionId:r?.sessionId,roomId:r?.roomId,roomEpoch:r?.roomEpoch});
 const same=(a,b)=>validIdentity(a)&&validIdentity(b)&&['reservationId','accountId','sessionId','roomId','roomEpoch'].every(k=>a[k]===b[k]);
 const validRow=row=>!!row&&row.version===1&&row.roomId===roomId&&epochOk(row.roomEpoch)&&
  Array.isArray(row.slots)&&row.slots.length<=CAPACITY&&
  row.slots.every(r=>validIdentity(r)&&r.roomEpoch===row.roomEpoch&&
   (r.state==='reserved'&&!Object.hasOwn(r,'generation')&&!Object.hasOwn(r,'transferId')||
    r.state==='committed'&&epochOk(r.generation)&&idOk(r.transferId)||
    r.state==='active'&&epochOk(r.generation)&&(!Object.hasOwn(r,'transferId')||idOk(r.transferId))))&&
  ['reservationId','accountId','sessionId'].every(k=>new Set(row.slots.map(r=>r[k])).size===row.slots.length);
 async function read(tx,epoch){
  if(!epochOk(epoch)||await tx.get(fenceKey)!==epoch)return deny('room-fence-lost');
  const raw=await tx.get(key);
  if(raw===undefined)return {ok:true,row:{version:1,roomId,roomEpoch:epoch,slots:[]}};
  if(!validRow(raw))return deny('invalid-capacity-ledger');
  if(raw.roomEpoch!==epoch)return deny('capacity-reconciliation-required');
  return {ok:true,row:raw};
 }
 async function write(tx,row,slots){await tx.put(key,{...row,slots})}
 async function reserve(identity){
  const r=copy(identity);
  if(!validIdentity(r))return deny('invalid-reservation');
  try{return await storage.transaction(async tx=>{
   const loaded=await read(tx,r.roomEpoch);if(!loaded.ok)return loaded;
   const {row}=loaded;
   if(row.slots.some(s=>s.reservationId===r.reservationId||s.accountId===r.accountId||s.sessionId===r.sessionId))
    return deny('reservation-conflict');
   if(row.slots.length>=CAPACITY)return deny('room-capacity');
   await write(tx,row,[...row.slots,{...r,state:'reserved'}]);
   return {ok:true,reservation:{...r}};
  })}catch{return deny('capacity-storage-unavailable')}
 }
 async function cancel(identity){
  const r=copy(identity);
  if(!validIdentity(r))return deny('invalid-reservation');
  try{return await storage.transaction(async tx=>{
   const loaded=await read(tx,r.roomEpoch);if(!loaded.ok)return loaded;
   const {row}=loaded,i=row.slots.findIndex(s=>same(s,r)&&s.state==='reserved');
   if(i<0)return deny('invalid-reservation');
   // Trusted coordinator must first resolve any transfer intent. This primitive
   // alone does not atomically bind cancellation to cross-room ownership.
   await write(tx,row,row.slots.filter((_,j)=>i!==j));
   return {ok:true};
  })}catch{return deny('capacity-storage-unavailable')}
 }
 async function transitionInTransaction(tx,identity,accountGrant,activate,transferId=null,readOnly=false){
  const r=copy(identity),g=accountGrant&&{accountId:accountGrant.accountId,sessionId:accountGrant.sessionId,
   roomId:accountGrant.roomId,roomEpoch:accountGrant.roomEpoch,generation:accountGrant.generation};
  if(!validIdentity(r)||!g||!epochOk(g.generation)||
   !['accountId','sessionId','roomId','roomEpoch'].every(k=>g[k]===r[k]))return false;
  const loaded=await read(tx,r.roomEpoch);
  if(!loaded.ok||!await fence.checkInTransaction(tx,g))return false;
  const {row}=loaded,i=row.slots.findIndex(s=>same(s,r)&&
   (activate?(transferId===null?s.state==='reserved':s.state==='committed'&&s.transferId===transferId&&s.generation===g.generation):
    s.state==='active'&&s.generation===g.generation));
  if(i<0)return false;
  if(readOnly)return true;
  const slots=activate?row.slots.map((s,j)=>i===j?{...s,state:'active',generation:g.generation}:s):
   row.slots.filter((_,j)=>i!==j);
  await write(tx,row,slots);
  return true;
 }
 // Called only within the ownership/checkpoint transfer transaction, after
 // the exact destination grant has been staged. Committed slots cannot be
 // cancelled by the ordinary reservation cancellation path.
 async function bindTransferInTransaction(tx,identity,grant,transferId){
  const r=copy(identity);
  if(!validIdentity(r)||!idOk(transferId)||!grant||!epochOk(grant.generation)||
     !['accountId','sessionId','roomId','roomEpoch'].every(k=>grant[k]===r[k]))return false;
  const loaded=await read(tx,r.roomEpoch);
  if(!loaded.ok||!await fence.checkInTransaction(tx,grant))return false;
  const {row}=loaded,i=row.slots.findIndex(s=>same(s,r)&&s.state==='reserved');
  if(i<0)return false;
  await write(tx,row,row.slots.map((s,j)=>i===j?{...s,state:'committed',generation:grant.generation,transferId}:s));
  return true;
 }
 // Caller MUST compose with authoritative admission/disconnect checkpoint
 // commit and throw on false. No stand-alone active slot claim/release.
 function activateInTransaction(tx,identity,grant,transferId=null){return transitionInTransaction(tx,identity,grant,true,transferId)}
 function canActivateInTransaction(tx,identity,grant,transferId=null){return transitionInTransaction(tx,identity,grant,true,transferId,true)}
 function releaseInTransaction(tx,identity,grant){return transitionInTransaction(tx,identity,grant,false)}
 // Explicit empty-ledger recovery only. The current room fence must already
 // be the immediate successor. Never discard or migrate any slot here.
 async function reconcileEmptyEpoch(previousEpoch,nextEpoch){
  if(!epochOk(previousEpoch)||!epochOk(nextEpoch)||nextEpoch!==previousEpoch+1)
   return deny('invalid-capacity-epoch-recovery');
  try{return await storage.transaction(async tx=>{
   if(await tx.get(fenceKey)!==nextEpoch)return deny('room-fence-lost');
   const row=await tx.get(key);
   if(row===undefined)return deny('capacity-ledger-not-found');
   if(!validRow(row))return deny('invalid-capacity-ledger');
   if(row.roomEpoch!==previousEpoch)return deny('capacity-epoch-conflict');
   if(row.slots.length!==0)return deny('capacity-reconciliation-required');
   await tx.put(key,{...row,roomEpoch:nextEpoch});
   return {ok:true,roomEpoch:nextEpoch};
  })}catch{return deny('capacity-storage-unavailable')}
 }
 // All-or-nothing successor recovery for ordinary active slots only.
 // The trusted checkpoint adapter verifies each account in the same
 // transaction. No committed/reserved/mixed/transfer-bound rows reclaimed.
 async function reconcileActiveEpoch(previousEpoch,nextEpoch,plan,verifyCheckpoint){
  if(!epochOk(previousEpoch)||!epochOk(nextEpoch)||nextEpoch!==previousEpoch+1||
     !Array.isArray(plan)||!plan.length||plan.length>CAPACITY||typeof verifyCheckpoint!=='function')
   return deny('invalid-capacity-epoch-recovery');
  const requests=plan.map(p=>({accountId:p?.accountId,sessionId:p?.sessionId,reservationId:p?.reservationId}));
  if(requests.some(p=>!idOk(p.accountId)||!idOk(p.sessionId)||!idOk(p.reservationId))||
     ['accountId','sessionId','reservationId'].some(k=>new Set(requests.map(p=>p[k])).size!==requests.length))
   return deny('invalid-capacity-epoch-recovery');
  try{return await storage.transaction(async tx=>{
   if(await tx.get(fenceKey)!==nextEpoch)return deny('room-fence-lost');
   const row=await tx.get(key);
   if(!validRow(row))return deny('invalid-capacity-ledger');
   if(row.roomEpoch!==previousEpoch)return deny('capacity-epoch-conflict');
   if(row.slots.length!==requests.length||row.slots.some(s=>s.state!=='active'||Object.hasOwn(s,'transferId')))
    return deny('capacity-reconciliation-required');
   const prepared=[];
   for(const r of requests){
    const slot=row.slots.find(s=>s.accountId===r.accountId);
    if(!slot||row.slots.some(s=>s.sessionId===r.sessionId||s.reservationId===r.reservationId))
     return deny('capacity-recovery-plan-conflict');
    const prior={accountId:slot.accountId,roomId,roomEpoch:previousEpoch,sessionId:slot.sessionId,generation:slot.generation};
    if(!await fence.checkInTransaction(tx,prior)||await verifyCheckpoint(tx,{...prior})!==true)
     return deny('capacity-recovery-account-conflict');
    prepared.push({prior,reservation:{...r,roomId,roomEpoch:nextEpoch}});
   }
   const recovered=[];
   for(const {prior,reservation} of prepared){
    const moved=await fence.transferInTransaction(tx,prior,{roomId,roomEpoch:nextEpoch,sessionId:reservation.sessionId});
    if(!moved.ok)throw Error('Account recovery changed');
    recovered.push({reservation,grant:moved.grant});
   }
   await tx.put(key,{...row,roomEpoch:nextEpoch,slots:recovered.map(r=>({...r.reservation,state:'reserved'}))});
   return {ok:true,roomEpoch:nextEpoch,recovered};
  })}catch{return deny('capacity-storage-unavailable')}
 }
 async function inspect(){
  try{return await storage.transaction(async tx=>{
   const raw=await tx.get(key),epoch=await tx.get(fenceKey);
   if(raw===undefined)return {ok:true,ledger:null,epochCurrent:false};
   if(!validRow(raw))return deny('invalid-capacity-ledger');
   return {ok:true,ledger:structuredClone(raw),epochCurrent:raw.roomEpoch===epoch};
  })}catch{return deny('capacity-storage-unavailable')}
 }
 return Object.freeze({reserve,cancel,bindTransferInTransaction,canActivateInTransaction,activateInTransaction,releaseInTransaction,reconcileEmptyEpoch,reconcileActiveEpoch,inspect,reviewedForProduction:false});
}
