/**
 * GAME ONLY — private durable completion bridge for server fishing.
 * Owns the cast engine; callers cannot submit a cast result or item choice.
 * No public Worker route or production catalog/contact approval.
 */
import {createServerFishingCast} from './server-fishing-cast.mjs';
import {createRegisteredFishingMasteryCredit} from './private-mastery-ledger.mjs';

const ROOM='jarrell-peak', STORAGE_ROOM='preview-personal-storage-fixture';
const PREFIX='game:private:server-fishing:v1:account:';
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v);
const itemOk=v=>typeof v==='string'&&/^[a-z][a-z0-9-]{1,63}$/.test(v);
const siteOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(v);
const deny=reason=>({ok:false,reason});
const valid=(r,account)=>r?.version===1&&r.accountId===account&&idOk(r.completionId)&&
 itemOk(r.itemId)&&siteOk(r.siteId)&&['pending','settled'].includes(r.status);
export function createServerFishingCompletion({storage,resolveOwner,selectItem,newId=()=>crypto.randomUUID(),masteryThresholds=null,...castOptions}={}){
 if(typeof storage?.transaction!=='function'||typeof resolveOwner!=='function'||
  typeof selectItem!=='function'||typeof newId!=='function')throw Error('Explicit durable fishing authority required');
 const cast=createServerFishingCast({...castOptions,resolveOwner});
 const creditMastery=masteryThresholds===null?null:createRegisteredFishingMasteryCredit({thresholds:masteryThresholds,readProof,resolveOwner});
 function owner(session){
  if(!idOk(session))return null;
  const o=resolveOwner(session,ROOM);
  return o?.sessionId===session&&o.roomId===ROOM&&idOk(o.accountId)&&o.registered===true&&o.actorType==='player'?o.accountId:null;
 }
 async function pending(session){
  try{return await storage.transaction(async tx=>{
   const account=owner(session);
   if(!account)return deny('fishing-owner-unverified');
   const r=await tx.get(PREFIX+account);
   if(owner(session)!==account)return deny('fishing-owner-unverified');
   if(r!==undefined&&!valid(r,account))return deny('invalid-fishing-completion');
   return {ok:true,completionId:r?.status==='pending'?r.completionId:null};
  });}catch{return deny('fishing-completion-unavailable')}
 }
 async function begin(session,siteId){
  const check=await pending(session);
  if(!check.ok)return check;
  if(check.completionId)return deny('fishing-completion-pending');
  return cast.begin(session,siteId);
 }
 async function reel(session){
  try{
   const account=owner(session);
   if(!account)return deny('fishing-owner-unverified');
   const result=cast.reel(session);
   if(!result.ok)return result;
   if(result.accountId!==account)return deny('fishing-owner-unverified');
   const completionId=newId(),itemId=selectItem(result.siteId);
   if(!idOk(completionId)||!itemOk(itemId))return deny('fishing-completion-invalid');
   const candidate={version:1,accountId:account,completionId,itemId,siteId:result.siteId,status:'pending'};
   // Cast is consumed before the retryable storage callback. A failed write
   // never awards an item; an existing pending catch is never overwritten.
   return await storage.transaction(async tx=>{
    const key=PREFIX+account,prior=await tx.get(key);
    if(owner(session)!==account)return deny('fishing-owner-unverified');
    if(prior!==undefined&&!valid(prior,account))return deny('invalid-fishing-completion');
    if(prior?.status==='pending')return deny('fishing-completion-pending');
    if(prior?.completionId===completionId||await tx.get('game:private:server-fishing:v1:issued:'+completionId)!==undefined)
     return deny('fishing-completion-id-reused');
    if(owner(session)!==account)return deny('fishing-owner-unverified');
    await tx.put(key,candidate);
    await tx.put('game:private:server-fishing:v1:issued:'+completionId,account);
    if(owner(session)!==account)throw Error('Fishing owner changed during completion write');
    return {ok:true,completionId};
   });
  }catch{return deny('fishing-completion-unavailable')}
 }
 // Read/consume are private composition hooks invoked inside the same
 // personal-storage transaction, never from an HTTP or socket payload.
 async function readProof(tx,session,completionId,room){
  if(room!==STORAGE_ROOM||!idOk(completionId))return null;
  const account=owner(session);
  if(!account)return null;
  const r=await tx.get(PREFIX+account);
  if(!valid(r,account)||r.status!=='pending'||r.completionId!==completionId||
   await tx.get('game:private:server-fishing:v1:issued:'+completionId)!==account||owner(session)!==account)return null;
  return {roomId:room,sessionId:session,accountId:account,completionId,itemId:r.itemId,
   verified:true,source:'server-fishing',quantity:1};
 }
 async function markSettled(tx,session,completionId,room){
  const proof=await readProof(tx,session,completionId,room);
  if(!proof)return false;
  const key=PREFIX+proof.accountId,r=await tx.get(key);
  if(!valid(r,proof.accountId)||r.status!=='pending'||r.completionId!==completionId||
   r.itemId!==proof.itemId||owner(session)!==proof.accountId)return false;
  if(creditMastery&&!(await creditMastery(tx,session,completionId)).ok)return false;
  await tx.put(key,{...r,status:'settled'});
  if(owner(session)!==proof.accountId)throw Error('Fishing owner changed during consumption');
  return true;
 }
 return Object.freeze({begin,reel,pending,tick:cast.tick,status:cast.status,cancel:cast.cancel,
  settlement:Object.freeze({readProof,markSettled})});
}
