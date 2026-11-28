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
function globalState(v){return v&&v.version===1&&int(v.unmined)&&int(v.circulating)&&v.unmined+v.circulating===CP_MAX&&int(v.revision,0,Number.MAX_SAFE_INTEGER)?v:null;}
function accountState(v,a){if(v===undefined)return {version:1,accountId:a,balance:0};return v&&v.version===1&&v.accountId===a&&int(v.balance)?v:null;}
function view(g,a){return {ok:true,currency:'CP',max:CP_MAX,unmined:g.unmined,circulating:g.circulating,balance:a.balance,revision:g.revision};}
// All resolvers are trusted server-side adapters, not client data. No random roll or
// amount may be supplied by a public client. Stable globally unique completion IDs
// must be issued by authoritative activity systems. No production initialization.
export function createPrivateCpEconomy({roomId,storage,resolveOwner,resolveEarn,resolveSpend,resolveInitialization}={}){
 if(roomId!==ROOM||typeof storage?.transaction!=='function'||[resolveOwner,resolveEarn,resolveSpend,resolveInitialization].some(f=>typeof f!=='function'))throw Error('Explicit private CP authority required');
 let unavailable=false;
 async function tx(fn){if(unavailable)return deny('cp-storage-unavailable');try{return await storage.transaction(fn);}catch{unavailable=true;return deny('cp-storage-unavailable');}}
 function owner(session){const p=resolveOwner(session,ROOM);return p?.sessionId===session&&p.roomId===ROOM&&p.registered===true&&p.actorType==='player'&&idOk(p.accountId)?p.accountId:null;}
 function earnProof(session,i,a){const p=resolveEarn(session,i,ROOM);if(!p||p.roomId!==ROOM||p.sessionId!==session||p.accountId!==a||p.completionId!==i||p.verified!==true||p.actorType!=='player'||!Object.hasOwn(CP_RATES,p.activity)||!int(p.chanceRoll,0,9999)||!int(p.amountRoll,0,9999))return null;return {activity:p.activity,chanceRoll:p.chanceRoll,amountRoll:p.amountRoll};}
 const purposes=new Set(['bait','enhancement','fabrication','npc-purchase','repair','crafting','bag-expansion','vault-expansion']);
 function spendProof(session,i,a){const p=resolveSpend(session,i,ROOM);return p?.roomId===ROOM&&p.sessionId===session&&p.accountId===a&&p.orderId===i&&p.verified===true&&purposes.has(p.purpose)&&int(p.cost,1)?{purpose:p.purpose,cost:p.cost}:null;}
 async function initialize(i){
  if(!idOk(i))return deny('invalid-cp-intent');
  return tx(async t=>{const permitted=()=>resolveInitialization(i,ROOM)===true;
   if(!permitted())return deny('cp-initialization-denied');
   if(await t.get(KEY)!==undefined||await t.get(KEY+':initialized')!==undefined)return deny('cp-already-initialized');
   if(!permitted())return deny('cp-initialization-denied');
   await t.put(KEY,{version:1,unmined:CP_MAX,circulating:0,revision:0});await t.put(KEY+':initialized',true);
   if(!permitted())throw Error('CP initialization authority changed');return {ok:true};});
 }
 async function inspect(session){if(!idOk(session))return deny('invalid-cp-intent');return tx(async t=>{const a=owner(session);if(!a)return deny('cp-owner-unverified');const g=globalState(await t.get(KEY)),p=accountState(await t.get(accountKey(a)),a);if(owner(session)!==a)return deny('cp-owner-unverified');return g&&p&&p.balance<=g.circulating?view(g,p):deny('cp-invalid-state');});}
 async function supply(){return tx(async t=>{const g=globalState(await t.get(KEY));return g?{ok:true,currency:'CP',max:CP_MAX,unmined:g.unmined,circulating:g.circulating,revision:g.revision}:deny('cp-invalid-state');});}
 async function apply(session,i,kind){
  if(!idOk(session)||!idOk(i))return deny('invalid-cp-intent');
  return tx(async t=>{
   const a=owner(session);if(!a)return deny('cp-owner-unverified');
   const resolve=kind==='earn'?earnProof:spendProof,q=resolve(session,i,a);if(!q)return deny('cp-action-unverified');
   const valid=()=>owner(session)===a&&same(q,resolve(session,i,a));
   const g=globalState(await t.get(KEY)),p=accountState(await t.get(accountKey(a)),a),old=await t.get(receiptKey(i));
   if(!valid())return deny('cp-action-unverified');
   if(!g||!p||p.balance>g.circulating||g.revision===Number.MAX_SAFE_INTEGER)return deny('cp-invalid-state');
   if(old!==undefined)return deny('cp-replay');
   let delta;
   if(kind==='earn'){
    const [chance,min,max]=CP_RATES[q.activity];const award=q.chanceRoll<chance?min+Math.floor(q.amountRoll*(max-min+1)/10000):0;
    // Consume an eligible completion even if the roll fails or reserve is insufficient.
    delta=award<=g.unmined?award:0;
   }else{if(p.balance<q.cost)return deny('cp-insufficient-balance');delta=-q.cost;}
   const next={...g,unmined:g.unmined-delta,circulating:g.circulating+delta,revision:g.revision+1},account={...p,balance:p.balance+delta};
   if(!globalState(next)||!int(account.balance)||account.balance>next.circulating)return deny('cp-invalid-state');
   const receipt={version:1,id:i,accountId:a,kind,activity:kind==='earn'?q.activity:q.purpose,delta,revision:next.revision};
   await t.put(KEY,next);await t.put(accountKey(a),account);await t.put(receiptKey(i),receipt);
   if(!valid())throw Error('CP authority changed during write');
   return {...view(next,account),receipt};
  });
 }
 async function historyReceipt(session,i){if(!idOk(session)||!idOk(i))return deny('invalid-cp-intent');return tx(async t=>{const a=owner(session);if(!a)return deny('cp-owner-unverified');const r=await t.get(receiptKey(i));return owner(session)===a&&r?.accountId===a?{ok:true,receipt:r}:deny('cp-receipt-unavailable');});}
 return Object.freeze({initialize,inspect,supply,earn:(s,i)=>apply(s,i,'earn'),spend:(s,i)=>apply(s,i,'spend'),historyReceipt,reviewedForProduction:false});
}
