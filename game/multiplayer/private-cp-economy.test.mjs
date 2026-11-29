import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createPrivateCpEconomy,CP_MAX,CP_RATES} from './private-cp-economy.mjs';
const roomId='preview-cp-economy-fixture',a='account_player_alpha',b='account_player_bravo',s='session_player_alpha',t='session_player_bravo',init='initialization_once';
function fixture(){
 let data=new Map(),chain=Promise.resolve(),failAt=0,ambiguous=false,owners=new Map([[s,a],[t,b]]),proofs=new Map(),orders=new Map(),funding=new Map(),kills=new Map();
 const storage={transaction(fn){const run=chain.then(async()=>{const copy=structuredClone(data);let writes=0;const result=await fn({get:async k=>structuredClone(copy.get(k)),put:async(k,v)=>{if(++writes===failAt)throw Error('write failure');copy.set(k,structuredClone(v));}});data=copy;if(ambiguous)throw Error('ambiguous commit');return result;});chain=run.catch(()=>{});return run;}};
 const opts={roomId,storage,resolveOwner:(session)=>owners.has(session)?{roomId,sessionId:session,accountId:owners.get(session),registered:true,actorType:'player'}:null,resolveEarn:(_,i)=>proofs.get(i),resolveSpend:(_,i)=>orders.get(i),resolveInitialization:i=>i===init,resolveBountyFunding:(_,i)=>funding.get(i),resolveBountyKill:(_,__,i)=>kills.get(i)};
 const make=()=>createPrivateCpEconomy(opts);
 const earn=(i,session=s,activity='worldBoss',chanceRoll=0,amountRoll=9999,actorType='player')=>proofs.set(i,{roomId,sessionId:session,accountId:owners.get(session),completionId:i,verified:true,actorType,activity,chanceRoll,amountRoll});
 const spend=(i,session=s,cost=10,purpose='crafting')=>orders.set(i,{roomId,sessionId:session,accountId:owners.get(session),orderId:i,verified:true,cost,purpose});
 const fund=(i,reward=10,amount=30)=>funding.set(i,{roomId,sessionId:s,issuerAccountId:a,bountyId:i,verified:true,targetAccountId:'account_player_target',targetRegistered:true,reward,amount});
 const kill=(bountyId,killId,session=t,antiAbuseApproved=true)=>kills.set(killId,{roomId,sessionId:session,bountyId,killId,
  verified:true,antiAbuseApproved,actorType:'player',recipientAccountId:owners.get(session),targetAccountId:'account_player_target'});
 return {make,earn,spend,fund,kill,owners,opts,proofs,orders,data:()=>data,setFail:n=>{failAt=n;},setAmbiguous:v=>{ambiguous=v;},corrupt:()=>data.delete('game:private:cp:v1')};
}
test('immutable cap, approved chance bands and explicit single initialization',async()=>{const f=fixture(),m=f.make();assert.equal(CP_MAX,1000000000);assert.deepEqual(CP_RATES.monster,[10,1,3]);assert.deepEqual(CP_RATES.rareChest,[500,5,20]);assert.throws(()=>{CP_RATES.monster[0]=10000;});assert.throws(()=>createPrivateCpEconomy({...f.opts,roomId:'public'}));assert.equal((await m.supply()).ok,false);assert.equal((await m.initialize('unauthorized_init')).ok,false);assert.equal((await m.initialize(init)).ok,true);assert.equal((await m.initialize(init)).ok,false);assert.deepEqual(await m.supply(),{ok:true,currency:'CP',max:CP_MAX,unmined:CP_MAX,circulating:0,playerBalances:0,escrowed:0,revision:0});});
test('server proof, NPC rejection, chance boundary and one receipt across restart',async()=>{const f=fixture(),m=f.make();await m.initialize(init);const i='completion_monster1',j='completion_monster2',k='completion_npc_only';f.earn(i,s,'monster',9,9999);f.earn(j,s,'monster',10,9999);f.earn(k,s,'worldBoss',0,0,'npc');assert.equal((await m.earn(s,i)).receipt.delta,3);assert.equal((await m.earn(s,j)).receipt.delta,0);assert.equal((await m.earn(s,k)).ok,false);assert.equal((await m.earn(t,i)).ok,false);assert.equal((await f.make().earn(s,j)).reason,'cp-replay');assert.equal((await f.make().inspect(s)).balance,3);assert.equal((await m.historyReceipt(t,i)).ok,false);assert.equal((await m.historyReceipt(s,i)).receipt.delta,3);});
test('concurrent earning and spending conserve supply, no arbitrary CP purpose or new bounty issuance',async()=>{const f=fixture(),m=f.make(),n=f.make();await m.initialize(init);f.earn('completion_boss_a');f.earn('completion_boss_b',t);const both=await Promise.all([m.earn(s,'completion_boss_a'),n.earn(s,'completion_boss_a'),n.earn(t,'completion_boss_b')]);assert.equal(both.filter(x=>x.ok).length,2);f.spend('purchase_crafting',s,30);f.spend('purchase_second__',s,30);f.spend('purchase_bounty__',t,1,'bounty');const spends=await Promise.all([m.spend(s,'purchase_crafting'),n.spend(s,'purchase_second__')]);assert.equal(spends.filter(x=>x.ok).length,1);assert.equal((await m.spend(t,'purchase_bounty__')).ok,false);const g=await m.supply();assert.equal(g.circulating,70);assert.equal(g.unmined+g.circulating,CP_MAX);assert.equal((await m.inspect(s)).balance+(await m.inspect(t)).balance,g.circulating);});
test('rollback on receipt write failure and ambiguous commit cannot double grant',async()=>{const f=fixture(),m=f.make();await m.initialize(init);f.earn('completion_failure');f.setFail(3);assert.equal((await m.earn(s,'completion_failure')).ok,false);f.setFail(0);const n=f.make();assert.equal((await n.inspect(s)).balance,0);assert.equal((await n.earn(s,'completion_failure')).balance,50);f.earn('completion_unknown');f.setAmbiguous(true);assert.equal((await n.earn(s,'completion_unknown')).ok,false);f.setAmbiguous(false);const p=f.make();assert.equal((await p.earn(s,'completion_unknown')).reason,'cp-replay');assert.equal((await p.inspect(s)).balance,100);});
test('revocation and corrupted state never reset reserve',async()=>{const f=fixture(),m=f.make();await m.initialize(init);f.earn('completion_revoked');f.owners.delete(s);assert.equal((await m.earn(s,'completion_revoked')).ok,false);f.corrupt();assert.equal((await m.supply()).ok,false);assert.equal((await m.initialize(init)).ok,false);});

test('bounties move existing CP between issuer balance, escrow, and verified recipient',async()=>{
 const f=fixture(),m=f.make(),n=f.make(),fundId='bounty_funding_one',killId='verified_kill_one_',cancelId='bounty_cancel_one';
 await m.initialize(init);
 f.earn('completion_bounty_fund');
 await m.earn(s,'completion_bounty_fund');
 f.fund(fundId);
 const funding=await m.fundBounty(s,fundId);
 assert.equal(funding.balance,20);
 assert.equal(funding.escrowed,30);
 assert.equal(funding.bounty.remaining,30);
 assert.equal((await n.fundBounty(s,fundId)).reason,'cp-replay');
 assert.equal((await n.inspectBounty(t,fundId)).ok,false);
 f.kill(fundId,killId,t,false);
 assert.equal((await m.claimBounty(t,fundId,killId)).reason,'cp-bounty-kill-denied');
 f.kill(fundId,killId,s);
 assert.equal((await m.claimBounty(s,fundId,killId)).reason,'cp-bounty-kill-denied');
 f.kill(fundId,killId);
 const attempts=await Promise.all([m.claimBounty(t,fundId,killId),n.claimBounty(t,fundId,killId)]);
 assert.equal(attempts.filter(r=>r.ok).length,1);
 assert.equal((await n.inspect(t)).balance,10);
 assert.equal((await n.inspectBounty(s,fundId)).bounty.remaining,20);
 assert.equal((await n.cancelBounty(t,fundId,cancelId)).reason,'cp-bounty-cancel-denied');
 const refund=await n.cancelBounty(s,fundId,cancelId);
 assert.equal(refund.balance,40);
 assert.equal(refund.bounty.status,'cancelled');
 assert.equal(refund.escrowed,0);
 assert.equal((await f.make().cancelBounty(s,fundId,cancelId)).reason,'cp-replay');
 assert.equal((await n.supply()).unmined,CP_MAX-50);
 assert.equal((await n.supply()).playerBalances,50);
 assert.equal((await n.historyReceipt(t,killId)).receipt.delta,10);
});

test('escrow survives rollback, ambiguous outcomes and old CP storage format',async()=>{
 const f=fixture(),m=f.make(),fundId='bounty_funding_two',killId='verified_kill_two_';
 await m.initialize(init);
 f.data().set('game:private:cp:v1',{version:1,unmined:CP_MAX-50,circulating:50,revision:1});
 f.data().set('game:private:cp:v1:account:'+a,{version:1,accountId:a,balance:50});
 f.fund(fundId,20,20);
 f.setFail(4);
 assert.equal((await m.fundBounty(s,fundId)).reason,'cp-storage-unavailable');
 f.setFail(0);
 const n=f.make();
 assert.equal((await n.inspect(s)).balance,50);
 assert.equal((await n.supply()).escrowed,0);
 assert.equal((await n.fundBounty(s,fundId)).balance,30);
 f.kill(fundId,killId);
 f.setAmbiguous(true);
 assert.equal((await n.claimBounty(t,fundId,killId)).reason,'cp-storage-unavailable');
 f.setAmbiguous(false);
 const p=f.make();
 assert.equal((await p.claimBounty(t,fundId,killId)).reason,'cp-replay');
 assert.equal((await p.inspect(t)).balance,20);
 assert.equal((await p.inspectBounty(s,fundId)).bounty.status,'exhausted');
 assert.equal((await p.supply()).escrowed,0);
 assert.equal((await p.supply()).unmined,CP_MAX-50);
 f.data().delete('game:private:cp:v1:initialized');
 assert.equal((await p.supply()).reason,'cp-invalid-state');
 assert.equal((await p.initialize(init)).reason,'cp-already-initialized');
});

test('SQLite restart preserves escrow, global kill replay and ordinary reserve recycling',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'climboria-cp-sqlite-'));
 const f=fixture();
 const first='first_funded_bounty',second='another_funded_bounty',kill='shared_verified_kill';
 let db;
 function open(){
  db=new DatabaseSync(join(dir,'cp.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const read=db.prepare('SELECT value FROM records WHERE key = ?');
  const write=db.prepare('INSERT OR REPLACE INTO records VALUES (?, ?)');
  const storage={async transaction(callback){
   db.exec('BEGIN IMMEDIATE');
   try{
    const result=await callback({
     get(key){const row=read.get(key);return row?JSON.parse(row.value):undefined;},
     put(key,value){write.run(key,JSON.stringify(value));},
    });
    db.exec('COMMIT');
    return result;
   }catch(error){db.exec('ROLLBACK');throw error;}
  }};
  return createPrivateCpEconomy({...f.opts,storage});
 }
 try{
  let cp=open();
  assert.equal((await cp.initialize(init)).ok,true);
  f.earn('sqlite_verified_boss');
  assert.equal((await cp.earn(s,'sqlite_verified_boss')).balance,50);
  f.fund(first,10,30);
  f.fund(second,10,10);
  assert.equal((await cp.fundBounty(s,first)).escrowed,30);
  assert.equal((await cp.fundBounty(s,second)).escrowed,40);
  f.kill(first,kill);
  assert.equal((await cp.claimBounty(t,first,kill)).balance,10);
  db.close();db=null;
  cp=open();
  f.kill(second,kill);
  assert.equal((await cp.claimBounty(t,second,kill)).reason,'cp-replay');
  assert.equal((await cp.inspectBounty(s,first)).bounty.remaining,20);
  assert.equal((await cp.inspectBounty(s,second)).bounty.remaining,10);
  f.spend('sqlite_crafting_order',t,5);
  assert.equal((await cp.spend(t,'sqlite_crafting_order')).balance,5);
  const supply=await cp.supply();
  assert.equal(supply.escrowed,30);
  assert.equal(supply.unmined,CP_MAX-45);
  assert.equal(supply.playerBalances,(await cp.inspect(s)).balance+(await cp.inspect(t)).balance);
  assert.equal(supply.unmined+supply.playerBalances+supply.escrowed,CP_MAX);
 }finally{
  db?.close();
  rmSync(dir,{recursive:true,force:true});
 }
});

test('personal storage upgrade and CP recycling commit together across retries',async()=>{
 const f=fixture();
 const storageRoom='preview-personal-storage-fixture';
 const upgradeProofs=new Map();
 const personalOptions={
  roomId:storageRoom,storage:f.opts.storage,
  resolveOwner:sessionId=>({roomId:storageRoom,accountId:f.owners.get(sessionId),sessionId,registered:true,actorType:'player'}),
  resolveTransfer:()=>null,
  resolveSeed:intent=>({roomId:storageRoom,accountId:a,intent,verified:true,backpack:[]}),
  resolveItem:()=>null,
  resolveUpgrade:(_,orderId)=>upgradeProofs.get(orderId),
 };
 const personal=createPrivatePersonalStorage(personalOptions);
 const cp=()=>createPrivateCpEconomy({...f.opts,applyStorageUpgrade:personal.applyUpgradeInTransaction});
 const c=cp();
 await c.initialize(init);
 await personal.initialize('personal_storage_seed');
 for(let index=0;index<32;index++){
  const id='upgrade_boss_completion_'+index;
  f.earn(id);
  assert.equal((await c.earn(s,id)).ok,true);
 }
 function upgrade(id,revision,cost,purpose){
  f.spend(id,s,cost,purpose);
  upgradeProofs.set(id,{roomId:storageRoom,accountId:a,sessionId:s,orderId:id,purpose,revision,eligible:true});
 }
 const bag='purchase_bag_upgrade_1',vault='purchase_vault_upgrade_1';
 upgrade(bag,0,500,'bag-expansion');
 assert.equal((await f.make().spend(s,bag)).reason,'cp-spend-service-unavailable');
 assert.equal((await c.inspect(s)).balance,1600);
 const bought=await c.spend(s,bag);
 assert.equal(bought.balance,1100);
 assert.deepEqual(bought.receipt.service,{tier:1,revision:1});
 assert.equal((await cp().spend(s,bag)).reason,'cp-replay');
 assert.equal((await personal.inspect(s)).backpack.slots,30);
 assert.equal((await personal.inspect(s)).backpack.capacityGrams,45000);
 upgrade(vault,1,999,'vault-expansion');
 assert.equal((await c.spend(s,vault)).reason,'storage-upgrade-price-changed');
 upgrade(vault,1,1000,'vault-expansion');
 f.setFail(3);
 assert.equal((await c.spend(s,vault)).reason,'cp-storage-unavailable');
 f.setFail(0);
 const restarted=cp();
 assert.equal((await restarted.inspect(s)).balance,1100);
 assert.equal((await personal.inspect(s)).vault.slots,30);
 assert.equal((await restarted.spend(s,vault)).balance,100);
 const final=await createPrivatePersonalStorage(personalOptions).inspect(s);
 assert.equal(final.revision,2);
 assert.equal(final.vault.slots,50);
 assert.equal(final.vault.tier,1);
 assert.equal((await restarted.supply()).unmined,CP_MAX-100);
});


test('enhancement CP spending is denied without an atomic equipment effect',async()=>{
 const f=fixture(),cp=f.make(),order='enhancement_order_one';
 await cp.initialize(init);
 f.earn('enhancement_funding_one');
 await cp.earn(s,'enhancement_funding_one');
 f.spend(order,s,10,'enhancement');
 assert.equal((await cp.spend(s,order)).reason,'cp-spend-service-unavailable');
 assert.equal((await cp.inspect(s)).balance,50);
 assert.equal((await cp.supply()).unmined,CP_MAX-50);
 assert.equal((await cp.historyReceipt(s,order)).ok,false);
});

test('trusted enhancement effect and CP debit commit once in the same transaction',async()=>{
 const f=fixture(),order='enhancement_order_two',key='test:enhanced-weapon';
 const applyWeaponEnhancement=async(tx,p)=>{
  assert.deepEqual(p,{sessionId:s,accountId:a,orderId:order,purpose:'enhancement',cost:10});
  await tx.put(key,{level:1});
  return {ok:true,revalidate:()=>true,service:{level:1}};
 };
 const make=()=>createPrivateCpEconomy({...f.opts,applyWeaponEnhancement});
 const cp=make();await cp.initialize(init);
 f.earn('enhancement_funding_two');await cp.earn(s,'enhancement_funding_two');
 f.spend(order,s,10,'enhancement');
 const results=await Promise.all([cp.spend(s,order),make().spend(s,order)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 assert.equal(results.filter(r=>r.reason==='cp-replay').length,1);
 assert.deepEqual(f.data().get(key),{level:1});
 assert.equal((await make().inspect(s)).balance,40);
 assert.equal((await make().supply()).unmined,CP_MAX-40);
 assert.deepEqual((await make().historyReceipt(s,order)).receipt.service,{level:1});
});

test('enhancement effect denial, revocation and receipt failure roll back CP and item writes',async()=>{
 for(const mode of ['denied','revoked','receipt-failure']){
  const f=fixture(),order='enhancement_order_three',key='test:enhanced-weapon';
  let valid=true;
  const applyWeaponEnhancement=async(tx)=>{
   await tx.put(key,{level:1});
   if(mode==='denied')return {ok:false};
   return {ok:true,revalidate:()=>valid,service:{level:1}};
  };
  const make=()=>createPrivateCpEconomy({...f.opts,applyWeaponEnhancement});
  const cp=make();await cp.initialize(init);
  f.earn('enhancement_funding_three');await cp.earn(s,'enhancement_funding_three');
  f.spend(order,s,10,'enhancement');
  if(mode==='revoked')valid=false;
  if(mode==='receipt-failure')f.setFail(4);
  assert.equal((await cp.spend(s,order)).reason,'cp-storage-unavailable');
  f.setFail(0);
  assert.equal(f.data().get(key),undefined);
  assert.equal((await make().inspect(s)).balance,50);
  assert.equal((await make().supply()).unmined,CP_MAX-50);
  assert.equal((await make().historyReceipt(s,order)).ok,false);
 }
});
