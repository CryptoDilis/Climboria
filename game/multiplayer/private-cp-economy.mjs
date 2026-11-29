// Private game-only CP authority. No official token, wallet, treasury, NFT or public route.
export const CP_MAX=1_000_000_000;
export const CP_RATES=Object.freeze(Object.fromEntries(Object.entries({
 monster:[10,1,3],elite:[200,3,10],worldBoss:[10000,10,50],chest:[100,1,5],rareChest:[500,5,20],
 fishing:[10,1,3],mining:[10,1,3],dailyQuest:[10000,1,5],weeklyQuest:[10000,5,20],legendaryEvent:[10000,20,100]
}).map(([k,v])=>[k,Object.freeze(v)])));
const ROOM='preview-cp-economy-fixture',KEY='game:private:cp:v1';
const idOk=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(x);
const int=(n,min=0,max=CP_MAX)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const deny=reason=>({ok:false,reason});
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const accountKey=a=>KEY+':account:'+a,receiptKey=i=>KEY+':receipt:'+i;
const bountyKey=i=>KEY+':bounty:'+i,initializedKey=KEY+':initialized';
function globalState(v){
 if(!v||!int(v.unmined)||!int(v.circulating)||v.unmined+v.circulating!==CP_MAX||
    !int(v.revision,0,Number.MAX_SAFE_INTEGER))return null;
 if(v.version===1&&v.escrowed===undefined)return {...v,version:2,escrowed:0};
 return v.version===2&&int(v.escrowed,0,v.circulating)?v:null;
}
function accountState(v,a){if(v===undefined)return {version:1,accountId:a,balance:0};return v&&v.version===1&&v.accountId===a&&int(v.balance)?v:null;}
function supplyView(g){
 return {ok:true,currency:'CP',max:CP_MAX,unmined:g.unmined,circulating:g.circulating,
  playerBalances:g.circulating-g.escrowed,escrowed:g.escrowed,revision:g.revision};
}
function view(g,a){return {...supplyView(g),balance:a.balance};}
function bountyState(v,id,g){
 return v?.version===1&&v.id===id&&idOk(v.issuerAccountId)&&idOk(v.targetAccountId)&&
  v.issuerAccountId!==v.targetAccountId&&int(v.reward,1)&&int(v.remaining,0,g.escrowed)&&
  v.remaining%v.reward===0&&
  (v.status==='open'&&v.remaining>=v.reward||['cancelled','exhausted'].includes(v.status)&&v.remaining===0)?v:null;
}
// All resolvers are trusted server-side adapters, not client data. No random roll or
// amount may be supplied by a public client. Stable globally unique completion IDs
// must be issued by authoritative activity systems. No production initialization.
export function createPrivateCpEconomy({roomId,storage,resolveOwner,resolveEarn,resolveSpend,resolveInitialization,resolveBountyFunding=null,resolveBountyKill=null,applyStorageUpgrade=null,applyWeaponEnhancement=null}={}){
 if(roomId!==ROOM||typeof storage?.transaction!=='function'||
    [resolveOwner,resolveEarn,resolveSpend,resolveInitialization].some(f=>typeof f!=='function')||
    [resolveBountyFunding,resolveBountyKill,applyStorageUpgrade,applyWeaponEnhancement].some(f=>f!==null&&typeof f!=='function'))
  throw Error('Explicit private CP authority required');
 let unavailable=false;
 async function tx(fn){if(unavailable)return deny('cp-storage-unavailable');try{return await storage.transaction(fn);}catch{unavailable=true;return deny('cp-storage-unavailable');}}
 async function readGlobal(tx){return await tx.get(initializedKey)===true?globalState(await tx.get(KEY)):null;}
 function owner(session){const p=resolveOwner(session,ROOM);return p?.sessionId===session&&p.roomId===ROOM&&p.registered===true&&p.actorType==='player'&&idOk(p.accountId)?p.accountId:null;}
 function earnProof(session,i,a){const p=resolveEarn(session,i,ROOM);if(!p||p.roomId!==ROOM||p.sessionId!==session||p.accountId!==a||p.completionId!==i||p.verified!==true||p.actorType!=='player'||!Object.hasOwn(CP_RATES,p.activity)||!int(p.chanceRoll,0,9999)||!int(p.amountRoll,0,9999))return null;return {activity:p.activity,chanceRoll:p.chanceRoll,amountRoll:p.amountRoll};}
 const purposes=new Set(['bait','enhancement','fabrication','npc-purchase','repair','crafting','bag-expansion','vault-expansion']);
 function spendProof(session,i,a){const p=resolveSpend(session,i,ROOM);return p?.roomId===ROOM&&p.sessionId===session&&p.accountId===a&&p.orderId===i&&p.verified===true&&purposes.has(p.purpose)&&int(p.cost,1)?{purpose:p.purpose,cost:p.cost}:null;}
 async function initialize(i){
  if(!idOk(i))return deny('invalid-cp-intent');
  return tx(async t=>{const permitted=()=>resolveInitialization(i,ROOM)===true;
   if(!permitted())return deny('cp-initialization-denied');
   if(await t.get(KEY)!==undefined||await t.get(initializedKey)!==undefined)return deny('cp-already-initialized');
   if(!permitted())return deny('cp-initialization-denied');
   await t.put(KEY,{version:2,unmined:CP_MAX,circulating:0,escrowed:0,revision:0});await t.put(initializedKey,true);
   if(!permitted())throw Error('CP initialization authority changed');return {ok:true};});
 }
 async function inspect(session){if(!idOk(session))return deny('invalid-cp-intent');return tx(async t=>{const a=owner(session);if(!a)return deny('cp-owner-unverified');const g=await readGlobal(t),p=accountState(await t.get(accountKey(a)),a);if(owner(session)!==a)return deny('cp-owner-unverified');return g&&p&&p.balance<=g.circulating-g.escrowed?view(g,p):deny('cp-invalid-state');});}
 async function supply(){return tx(async t=>{const g=await readGlobal(t);return g?supplyView(g):deny('cp-invalid-state');});}
 async function apply(session,i,kind){
  if(!idOk(session)||!idOk(i))return deny('invalid-cp-intent');
  return tx(async t=>{
   const a=owner(session);if(!a)return deny('cp-owner-unverified');
   const resolve=kind==='earn'?earnProof:spendProof,q=resolve(session,i,a);if(!q)return deny('cp-action-unverified');
   const valid=()=>owner(session)===a&&same(q,resolve(session,i,a));
   const g=await readGlobal(t),p=accountState(await t.get(accountKey(a)),a),old=await t.get(receiptKey(i));
   if(!valid())return deny('cp-action-unverified');
   if(!g||!p||p.balance>g.circulating-g.escrowed||g.revision===Number.MAX_SAFE_INTEGER)return deny('cp-invalid-state');
   if(old!==undefined)return deny('cp-replay');
   let delta;
   if(kind==='earn'){
    const [chance,min,max]=CP_RATES[q.activity];const award=q.chanceRoll<chance?min+Math.floor(q.amountRoll*(max-min+1)/10000):0;
    // Consume an eligible completion even if the roll fails or reserve is insufficient.
    delta=award<=g.unmined?award:0;
   }else{if(p.balance<q.cost)return deny('cp-insufficient-balance');delta=-q.cost;}
   const next={...g,unmined:g.unmined-delta,circulating:g.circulating+delta,revision:g.revision+1},account={...p,balance:p.balance+delta};
   if(!globalState(next)||!int(account.balance)||account.balance>next.circulating-next.escrowed)return deny('cp-invalid-state');
   let upgrade;
   if(kind==='spend'&&q.purpose==='enhancement'){
    // No enhancement charge without a transaction-bound item/material effect.
    if(!applyWeaponEnhancement)return deny('cp-spend-service-unavailable');
    upgrade=await applyWeaponEnhancement(t,{sessionId:session,accountId:a,orderId:i,purpose:q.purpose,cost:q.cost});
    // Abort the transaction even if a defective effect wrote before returning denial.
    if(upgrade?.ok!==true||typeof upgrade.revalidate!=='function'||!upgrade.revalidate()||!valid())
     throw Error('Weapon enhancement effect denied or authority changed');
   }
   if(kind==='spend'&&['bag-expansion','vault-expansion'].includes(q.purpose)){
    if(!applyStorageUpgrade)return deny('cp-spend-service-unavailable');
    upgrade=await applyStorageUpgrade(t,{sessionId:session,accountId:a,orderId:i,purpose:q.purpose,cost:q.cost});
    if(!upgrade?.ok)return deny(upgrade?.reason??'cp-spend-service-unavailable');
    if(typeof upgrade.revalidate!=='function'||!upgrade.revalidate()||!valid())
     throw Error('Storage upgrade authority changed');
   }
   const receipt={version:1,id:i,accountId:a,kind,activity:kind==='earn'?q.activity:q.purpose,delta,revision:next.revision};
   if(upgrade)receipt.service=upgrade.service;
   await t.put(KEY,next);await t.put(accountKey(a),account);await t.put(receiptKey(i),receipt);
   if(!valid()||upgrade&&!upgrade.revalidate())throw Error('CP authority changed during write');
   return {...view(next,account),receipt};
  });
 }
 function fundingProof(session,id,a){
  const p=resolveBountyFunding?.(session,id,ROOM);
  if(p?.roomId!==ROOM||p.sessionId!==session||p.issuerAccountId!==a||p.bountyId!==id||
     p.verified!==true||p.targetRegistered!==true||!idOk(p.targetAccountId)||p.targetAccountId===a||
     !int(p.reward,1)||!int(p.amount,p.reward)||p.amount%p.reward!==0)return null;
  return {targetAccountId:p.targetAccountId,reward:p.reward,amount:p.amount};
 }
 function killProof(session,bounty,id,a){
  const p=resolveBountyKill?.(session,bounty.id,id,ROOM);
  return p?.roomId===ROOM&&p.sessionId===session&&p.bountyId===bounty.id&&p.killId===id&&
   p.verified===true&&p.antiAbuseApproved===true&&p.actorType==='player'&&p.recipientAccountId===a&&
   a!==bounty.issuerAccountId&&a!==bounty.targetAccountId&&p.targetAccountId===bounty.targetAccountId;
 }
 async function applyBounty(session,bountyId,id,kind){
  if(!idOk(session)||!idOk(id)||!idOk(bountyId))return deny('invalid-cp-intent');
  return tx(async t=>{
   const a=owner(session);
   if(!a)return deny('cp-owner-unverified');
   const g=await readGlobal(t),p=accountState(await t.get(accountKey(a)),a);
   const stored=await t.get(bountyKey(bountyId)),previous=await t.get(receiptKey(id));
   if(owner(session)!==a)return deny('cp-owner-unverified');
   if(!g||!p||p.balance>g.circulating-g.escrowed||g.revision===Number.MAX_SAFE_INTEGER)
    return deny('cp-invalid-state');
   if(previous!==undefined)return deny('cp-replay');
   let nextBounty,delta,valid;
   if(kind==='bounty-fund'){
    const proof=fundingProof(session,bountyId,a);
    if(!proof||stored!==undefined)return deny('cp-bounty-funding-denied');
    if(proof.amount>p.balance)return deny('cp-insufficient-balance');
    delta=-proof.amount;
    nextBounty={version:1,id:bountyId,issuerAccountId:a,targetAccountId:proof.targetAccountId,
     reward:proof.reward,remaining:proof.amount,status:'open'};
    valid=()=>owner(session)===a&&same(proof,fundingProof(session,bountyId,a));
   }else{
    const bounty=bountyState(stored,bountyId,g);
    if(!bounty||bounty.status!=='open')return deny('cp-bounty-unavailable');
    if(kind==='bounty-claim'){
     valid=()=>owner(session)===a&&killProof(session,bounty,id,a);
     if(!valid())return deny('cp-bounty-kill-denied');
     delta=bounty.reward;
     const remaining=bounty.remaining-delta;
     nextBounty={...bounty,remaining,status:remaining===0?'exhausted':'open'};
    }else{
     if(a!==bounty.issuerAccountId)return deny('cp-bounty-cancel-denied');
     valid=()=>owner(session)===a;
     delta=bounty.remaining;
     nextBounty={...bounty,remaining:0,status:'cancelled'};
    }
   }
   const next={...g,escrowed:g.escrowed-delta,revision:g.revision+1};
   const account={...p,balance:p.balance+delta};
   if(!globalState(next)||!bountyState(nextBounty,bountyId,next)||
     !int(account.balance,0,next.circulating-next.escrowed))return deny('cp-invalid-state');
   const receipt={version:1,id,accountId:a,kind,bountyId,delta,revision:next.revision};
   await t.put(KEY,next);
   await t.put(accountKey(a),account);
   await t.put(bountyKey(bountyId),nextBounty);
   await t.put(receiptKey(id),receipt);
   if(!valid())throw Error('CP bounty authority changed during write');
   return {...view(next,account),bounty:nextBounty,receipt};
  });
 }
 async function inspectBounty(session,id){
  if(!idOk(session)||!idOk(id))return deny('invalid-cp-intent');
  return tx(async t=>{
   const a=owner(session);
   if(!a)return deny('cp-owner-unverified');
   const g=await readGlobal(t);
   const bounty=g&&bountyState(await t.get(bountyKey(id)),id,g);
   return bounty&&bounty.issuerAccountId===a&&owner(session)===a?{ok:true,bounty}:deny('cp-bounty-unavailable');
  });
 }
 async function historyReceipt(session,i){if(!idOk(session)||!idOk(i))return deny('invalid-cp-intent');return tx(async t=>{const a=owner(session);if(!a)return deny('cp-owner-unverified');const r=await t.get(receiptKey(i));return owner(session)===a&&r?.accountId===a?{ok:true,receipt:r}:deny('cp-receipt-unavailable');});}
 return Object.freeze({initialize,inspect,supply,earn:(s,i)=>apply(s,i,'earn'),spend:(s,i)=>apply(s,i,'spend'),historyReceipt,
  fundBounty:(s,b)=>applyBounty(s,b,b,'bounty-fund'),
  claimBounty:(s,b,i)=>applyBounty(s,b,i,'bounty-claim'),
  cancelBounty:(s,b,i)=>applyBounty(s,b,i,'bounty-cancel'),
  inspectBounty,reviewedForProduction:false});
}
