import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';
import {createPrivateCpEconomy,CP_MAX} from './private-cp-economy.mjs';
import {createPrivateWeaponEnhancementSettlement} from './private-weapon-enhancement-settlement.mjs';
const roomId='preview-weapon-enhancement-fixture', cpRoom='preview-cp-economy-fixture';
const accountId='account_player_alpha',sessionId='session_player_alpha',orderId='enhancement_order_01';
const stackId='weapon_stack_0001',materialId='material_stack_001',keyId='test_key_version_01';
const store='game:private:personal-storage:v1:', prefix='game:private:weapon-enhancement:v1:';
const accountKey=store+'account:'+accountId, indexKey=store+'stack:'+materialId;
const attemptKey=prefix+'attempt:'+orderId;
function fixture(t,level=0,serverKey=new Uint8Array(32).fill(17)) {
 const dir=mkdtempSync(join(tmpdir(),'climboria-enhancement-'));
 let db,chain=Promise.resolve(),failKey=null,revoked=false,recipeEnabled=true;
 const record={version:2,accountId,revision:7,bagTier:0,vaultTier:0,
  backpack:[{id:stackId,item:'baseball-bat',quantity:1,enhancementLevel:level,durability:70},
    {id:materialId,item:'scrap-metal',quantity:2}],vault:[],equipment:{'main-hand':stackId}};
 function open(){db=new DatabaseSync(join(dir,'state.sqlite'));
  db.exec('CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY,value TEXT NOT NULL)');}
 open();
 t.after(()=>{db?.close();rmSync(dir,{recursive:true,force:true});});
 const storage={transaction(fn){const run=chain.then(async()=>{
  db.exec('BEGIN IMMEDIATE');
  const read=db.prepare('SELECT value FROM records WHERE key=?');
  try{const result=await fn({
    get(k){const row=read.get(k);return row?JSON.parse(row.value):undefined;},
    put(k,v){if(k===failKey)throw Error('injected write failure');
      db.prepare('INSERT OR REPLACE INTO records VALUES (?,?)').run(k,JSON.stringify(v));},
    delete(k){if(k===failKey)throw Error('injected delete failure');
      db.prepare('DELETE FROM records WHERE key=?').run(k);}
  });db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
 });chain=run.catch(()=>{});return run;}};
 const read=k=>storage.transaction(tx=>tx.get(k));
 const seed=()=>storage.transaction(tx=>{tx.put(accountKey,record);
  tx.put(store+'stack:'+stackId,accountId);tx.put(indexKey,accountId);});
 const orders=new Map();
 function make(overrides={}){
  const settlement=createPrivateWeaponEnhancementSettlement({roomId,storage,serverKey,keyId,
   resolveIntent:(s,o)=>s===sessionId&&!revoked?{roomId,sessionId:s,orderId:o,accountId,stackId,revision:7,
     registered:true,actorType:'player',verified:true,atStation:true,alive:true}:null,
   // Synthetic recipe and schema test adapter only; not production policy.
   resolveRecipe:(id,targetLevel)=>recipeEnabled?{approved:true,itemId:id,targetLevel,version:'test_recipe_v0001',
     materials:[{itemId:'scrap-metal',quantity:2}]}:null,
   validateRecord:(r,a)=>r.accountId===a&&Array.isArray(r.backpack)&&Array.isArray(r.vault),
   ...overrides});
  const cp=createPrivateCpEconomy({roomId:cpRoom,storage,
   resolveOwner:s=>s===sessionId&&!revoked?{roomId:cpRoom,sessionId:s,accountId,registered:true,actorType:'player'}:null,
   resolveEarn:(s,i)=>({roomId:cpRoom,sessionId:s,accountId,completionId:i,verified:true,
     actorType:'player',activity:'worldBoss',chanceRoll:0,amountRoll:9999}),
   resolveSpend:(s,i)=>orders.get(i),resolveInitialization:i=>i==='initialization_once',
   applyWeaponEnhancement:settlement.applyWeaponEnhancement});
  return {cp,settlement};
 }
 function order(id,cost){orders.set(id,{roomId:cpRoom,sessionId,accountId,orderId:id,verified:true,purpose:'enhancement',cost});}
 async function start(){await seed();const m=make();assert.equal((await m.cp.initialize('initialization_once')).ok,true);
  assert.equal((await m.cp.earn(sessionId,'completion_boss_01')).balance,50);return m;}
 return {make,order,start,read,storage,restart:()=>{db.close();open();},
  fail:k=>{failKey=k;},revoke:()=>{revoked=true;},disableRecipe:()=>{recipeEnabled=false;}};
}
test('durable reservation, actual CP spend and depleted material index persist across SQLite reopen',async t=>{
 const f=fixture(t),m=await f.start();const reserved=await m.settlement.reserve(sessionId,orderId);
 assert.deepEqual(reserved,{ok:true,orderId,cost:10});
 assert.equal((await f.read(attemptKey)).status,'reserved');
 assert.equal((await m.settlement.reserve(sessionId,'another_order_0001')).reason,'enhancement-attempt-exists');
 f.restart();const n=f.make();f.order(orderId,10);
 const results=await Promise.all([n.cp.spend(sessionId,orderId),f.make().cp.spend(sessionId,orderId)]);
 const success=results.find(r=>r.ok);assert.equal(results.filter(r=>r.ok).length,1);
 assert.equal(success.balance,40);assert.equal(success.receipt.service.level,1);
 assert.equal(results.find(r=>!r.ok).reason,'cp-replay');
 f.restart();const p=f.make(),record=await f.read(accountKey);
 assert.equal(record.revision,8);assert.equal(record.backpack.length,1);
 assert.equal(record.backpack[0].enhancementLevel,1);assert.equal(record.backpack[0].durability,70);
 assert.equal(record.equipment['main-hand'],stackId);assert.equal(await f.read(indexKey),undefined);
 assert.equal((await f.read(attemptKey)).status,'settled');
 assert.equal((await p.cp.inspect(sessionId)).balance,40);
 assert.equal((await p.cp.supply()).unmined,CP_MAX-40);
 assert.equal((await p.cp.historyReceipt(sessionId,orderId)).receipt.service.level,1);
});
test('receipt failure rolls back inventory, material index, attempt and CP together',async t=>{
 const f=fixture(t),m=await f.start();await m.settlement.reserve(sessionId,orderId);f.order(orderId,10);
 f.fail('game:private:cp:v1:receipt:'+orderId);
 assert.equal((await m.cp.spend(sessionId,orderId)).reason,'cp-storage-unavailable');
 f.fail(null);f.restart();const p=f.make();
 assert.equal((await f.read(accountKey)).revision,7);
 assert.equal(await f.read(indexKey),accountId);
 assert.equal((await f.read(attemptKey)).status,'reserved');
 assert.equal((await p.cp.inspect(sessionId)).balance,50);
 assert.equal((await p.cp.spend(sessionId,orderId)).balance,40);
});
test('rejects unapproved recipe, mismatched ownership, stale revision and wrong key version',async t=>{
 const f=fixture(t),m=await f.start();
 assert.equal((await m.settlement.reserve('session_player_bravo',orderId)).ok,false);
 await f.storage.transaction(tx=>tx.put(indexKey,'account_player_bravo'));
 assert.equal((await m.settlement.reserve(sessionId,orderId)).reason,'enhancement-ownership-denied');
 await f.storage.transaction(tx=>tx.put(indexKey,accountId));
 assert.equal((await m.settlement.reserve(sessionId,orderId)).ok,true);
 f.order(orderId,10);
 const wrong=f.make({keyId:'test_key_version_02'});
 assert.equal((await wrong.cp.spend(sessionId,orderId)).ok,false);
 const replaced=f.make({serverKey:new Uint8Array(32).fill(18)});
 assert.equal((await replaced.cp.spend(sessionId,orderId)).ok,false);
 await f.storage.transaction(async tx=>{const record=await tx.get(accountKey);await tx.put(accountKey,{...record,revision:8});});
 assert.equal((await f.make().cp.spend(sessionId,orderId)).ok,false);
 await f.storage.transaction(async tx=>{const record=await tx.get(accountKey);await tx.put(accountKey,{...record,revision:7});});
 f.disableRecipe();assert.equal((await f.make().cp.spend(sessionId,orderId)).ok,false);
 assert.equal((await f.make().cp.inspect(sessionId)).balance,50);
 assert.equal((await f.read(accountKey)).revision,7);
});
test('normal failed roll charges approved test recipe and CP without reducing level or durability',async t=>{
 let key;
 const limit=Math.floor(2**32/10000)*10000;
 for(let i=0;i<256;i++){
  const candidate=new Uint8Array(32).fill(i);
  const domain=JSON.stringify(['climboria-weapon-enhancement-roll-v1',roomId,orderId,accountId,stackId,'baseball-bat',3,7,0]);
  const d=createHmac('sha256',candidate).update(domain).digest();
  let roll=null;
  for(let j=0;j<32;j+=4){const n=d.readUInt32BE(j);if(n<limit){roll=n%10000;break;}}
  if(roll!==null&&roll>=9000){key=candidate;break;}
 }
 assert.ok(key);
 const f=fixture(t,3,key),m=await f.start();
 assert.equal((await m.settlement.reserve(sessionId,orderId)).cost,25);f.order(orderId,25);
 const result=await m.cp.spend(sessionId,orderId);
 assert.equal(result.ok,true);assert.equal(result.balance,25);assert.equal(result.receipt.service.success,false);
 const record=await f.read(accountKey);assert.equal(record.backpack[0].enhancementLevel,3);
 assert.equal(record.backpack[0].durability,70);assert.equal(record.backpack.length,1);
 assert.equal((await m.cp.supply()).unmined,CP_MAX-25);
});
