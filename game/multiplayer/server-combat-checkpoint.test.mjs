import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeCombatCheckpoint,createCombatCheckpointStore} from './server-combat-checkpoint.mjs';
const A='account_1111111111111111',B='account_2222222222222222',roomId='test-arena';
const nowMs=40000;
function checkpoint(accountId=A){
 return {version:1,accountId,roomId,savedAtMs:nowMs,hp:495,downedAt:null,lastAttack:39000,lastAttempt:39000,
  movement:{roomId,position:{x:200,y:0,z:20},stamina:198800,exhausted:false,downed:false}};
}
const decode=raw=>decodeCombatCheckpoint(raw,{accountId:A,roomId,nowMs});
function fakeStorage({failPut=()=>false}={}){
 let rows=new Map(),queue=Promise.resolve();
 return {transaction(fn){
  const result=queue.then(async()=>{
   const draft=new Map(structuredClone([...rows]));
   const value=await fn({get:async key=>draft.get(key),put:async(key,value)=>{if(failPut(key,value))throw Error('injected write failure');draft.set(key,structuredClone(value))}});
   rows=draft;return value;
  });
  queue=result.catch(()=>{});return result;
 }};
}
test('checkpoint round-trip copies allowlisted fields and binds account and room',()=>{
 const raw=checkpoint();raw.wallet='ignored';raw.movement.position.extra=9;
 const decoded=decode(JSON.parse(JSON.stringify(raw)));
 assert.deepEqual(decoded,checkpoint());
 raw.movement.position.x=219;assert.equal(decoded.movement.position.x,200);
 assert.equal(decode(checkpoint(B)),null);
 assert.equal(decodeCombatCheckpoint(checkpoint(),{accountId:A,roomId:'other',nowMs}),null);
});
test('checkpoint rejects inconsistent death, stamina, coordinates and future timestamps',()=>{
 for(const patch of [{hp:-5},{hp:499},{hp:0},{downedAt:100},{savedAtMs:40001},{lastAttack:39001},{lastAttempt:null}]){
  assert.equal(decode({...checkpoint(),...patch}),null);
 }
 for(const patch of [{downed:true},{stamina:200001},{stamina:0},{exhausted:true},{position:{x:NaN,y:0,z:20}},{roomId:'other'}]){
  const raw=checkpoint();Object.assign(raw.movement,patch);assert.equal(decode(raw),null);
 }
 const dead=checkpoint();dead.hp=0;dead.downedAt=39000;dead.movement.downed=true;
 assert.equal(decode(dead).hp,0);
});
test('transactional store atomically compares both revisions before writing hit checkpoints',async()=>{
 const store=createCombatCheckpointStore({storage:fakeStorage(),roomId,clock:()=>nowMs});
 const save=(accountId,expectedRevision,raw=checkpoint(accountId))=>({accountId,expectedRevision,checkpoint:raw});
 assert.deepEqual(await store.load(A),{ok:true,revision:0,checkpoint:null});
 assert.equal((await store.saveBatch([save(A,0),save(B,0)])).ok,true);
 const changed=checkpoint();changed.hp=490;
 assert.equal((await store.saveBatch([save(A,1,changed),save(B,0)])).reason,'checkpoint-revision-conflict');
 assert.equal((await store.load(A)).checkpoint.hp,495);
 assert.equal((await store.load(B)).revision,1);
 assert.equal((await store.saveBatch([save(A,1,changed),save(B,1)])).ok,true);
 assert.equal((await store.load(A)).checkpoint.hp,490);
 assert.equal((await store.load(B)).revision,2);
});
test('concurrent compare-and-swap accepts only one same-revision update',async()=>{
 const store=createCombatCheckpointStore({storage:fakeStorage(),roomId,clock:()=>nowMs});
 const payload=[{accountId:A,expectedRevision:0,checkpoint:checkpoint()}];
 const results=await Promise.all([store.saveBatch(payload),store.saveBatch(payload)]);
 assert.equal(results.filter(x=>x.ok).length,1);
 assert.equal(results.filter(x=>x.reason==='checkpoint-revision-conflict').length,1);
 assert.equal((await store.load(A)).revision,1);
});
test('store fails closed for malformed, duplicate, rollback and unavailable storage',async()=>{
 const storage=fakeStorage(),store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const entry={accountId:A,expectedRevision:0,checkpoint:checkpoint()};
 assert.equal((await store.saveBatch([entry,entry])).ok,false);
 assert.equal((await store.saveBatch([entry])).ok,true);
 const stale=checkpoint();stale.savedAtMs=39999;
 assert.equal((await store.saveBatch([{...entry,expectedRevision:1,checkpoint:stale}])).reason,'checkpoint-time-rollback');
 const broken=createCombatCheckpointStore({storage:{transaction:async()=>{throw Error('offline')}},roomId,clock:()=>nowMs});
 assert.equal((await broken.load(A)).reason,'checkpoint-storage-unavailable');
 assert.equal((await broken.saveBatch([entry])).ok,false);
});


test('second write failure aborts the entire hit checkpoint transaction',async()=>{
 let fail=false;
 const storage=fakeStorage({failPut:key=>fail&&key.endsWith(':'+B)});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const initial=[A,B].map(accountId=>({accountId,expectedRevision:0,checkpoint:checkpoint(accountId)}));
 assert.equal((await store.saveBatch(initial)).ok,true);
 const changed=initial.map(row=>({...row,expectedRevision:1,checkpoint:{...row.checkpoint,hp:490}}));
 fail=true;
 assert.equal((await store.saveBatch(changed)).reason,'checkpoint-storage-unavailable');
 for(const accountId of [A,B]){
  const row=await store.load(accountId);assert.equal(row.revision,1);assert.equal(row.checkpoint.hp,495);
 }
 fail=false;
 assert.equal((await store.saveBatch(changed)).ok,true);
 for(const accountId of [A,B])assert.equal((await store.load(accountId)).checkpoint.hp,490);
});

test('concurrent room epoch allocation is monotonic and stale writes are rejected atomically',async()=>{
 const storage=fakeStorage(),first=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs}),second=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const [a,b]=await Promise.all([first.acquireFence(),second.acquireFence()]);
 assert.deepEqual([a,b],[{ok:true,epoch:1},{ok:true,epoch:2}]);
 const rows=[A,B].map(accountId=>({accountId,expectedRevision:0,checkpoint:checkpoint(accountId)}));
 assert.equal((await first.saveBatch(rows,{epoch:a.epoch})).reason,'room-fence-lost');
 assert.equal((await second.saveBatch(rows,{epoch:b.epoch})).ok,true);
 assert.equal((await first.load(A,a.epoch)).reason,'room-fence-lost');
 assert.equal((await second.load(A,b.epoch)).revision,1);
});
test('failed epoch allocation leaves existing owner and checkpoint intact',async()=>{
 let fail=false;
 const storage=fakeStorage({failPut:key=>fail&&key.startsWith('game:combat:fence:')});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const {epoch}=await store.acquireFence();
 assert.equal((await store.saveBatch([{accountId:A,expectedRevision:0,checkpoint:checkpoint()}],{epoch})).ok,true);
 fail=true;
 assert.equal((await store.acquireFence()).reason,'room-fence-unavailable');
 assert.equal(await store.checkFence(epoch),true);
 assert.equal((await store.load(A,epoch)).checkpoint.hp,495);
});
test('room epochs are isolated by room and reject malformed epoch values',async()=>{
 const storage=fakeStorage(),one=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const other=createCombatCheckpointStore({storage,roomId:'other-arena',clock:()=>nowMs});
 assert.equal((await one.acquireFence()).epoch,1);
 assert.equal((await one.acquireFence()).epoch,2);
 assert.equal((await other.acquireFence()).epoch,1);
 assert.equal(await one.checkFence(2),true);
 assert.equal(await other.checkFence(1),true);
 for(const invalid of [0,-1,1.5,'2',NaN,Infinity,null])assert.equal(await one.checkFence(invalid),false);
});

test('compare-and-swap takeover permits exactly one contender per expected epoch',async()=>{
 const storage=fakeStorage(),one=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs}),two=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 assert.deepEqual(await one.acquireFence(0),{ok:true,epoch:1});
 const contenders=await Promise.all([one.acquireFence(1),two.acquireFence(1)]);
 assert.equal(contenders.filter(x=>x.ok&&x.epoch===2).length,1);
 assert.equal(contenders.filter(x=>x.reason==='room-fence-conflict').length,1);
 assert.equal(await one.checkFence(2),true);
 assert.equal((await two.acquireFence(0)).reason,'room-fence-conflict');
 for(const invalid of [null,-1,1.5,'2',NaN,Infinity])assert.equal((await one.acquireFence(invalid)).reason,'invalid-expected-epoch');
 assert.equal(await one.checkFence(2),true);
});

test('unchanged fenced tick rows retain revision while changed rows advance atomically',async()=>{
 let puts=0;
 const storage=fakeStorage({failPut:()=>{puts++;return false}});
 let now=nowMs;
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>now});
 const {epoch}=await store.acquireFence(0);
 const initial=[A,B].map(accountId=>({accountId,expectedRevision:0,checkpoint:checkpoint(accountId)}));
 assert.ok((await store.saveBatch(initial,{epoch})).ok);
 const before=puts;now++;
 const next=initial.map(row=>({...row,expectedRevision:1,checkpoint:{...row.checkpoint,savedAtMs:now}}));
 next[1].checkpoint.hp=490;
 const saved=await store.saveBatch(next,{epoch,skipUnchanged:true});
 assert.deepEqual(saved.revisions,{[A]:1,[B]:2});
 assert.equal(puts,before+1);
 assert.equal((await store.load(B,epoch)).checkpoint.hp,490);
 assert.equal((await store.saveBatch(next,{epoch,skipUnchanged:true})).reason,'checkpoint-revision-conflict');
 assert.equal((await store.saveBatch([next[0]],{epoch,skipUnchanged:true,effect:async()=>true})).reason,'invalid-checkpoint-batch');
});

test('optimized checkpoint batches validate unchanged rows before any changed row is written',async()=>{
 let puts=0;
 const storage=fakeStorage({failPut:()=>{puts++;return false}});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const {epoch}=await store.acquireFence(0);
 const initial=[A,B].map(accountId=>({accountId,expectedRevision:0,checkpoint:checkpoint(accountId)}));
 assert.ok((await store.saveBatch(initial,{epoch})).ok);
 const before=puts;
 const next=[{...initial[0],expectedRevision:1,checkpoint:{...initial[0].checkpoint,hp:490}},initial[1]];
 assert.equal((await store.saveBatch(next,{epoch,skipUnchanged:true})).reason,'checkpoint-revision-conflict');
 assert.equal(puts,before);
 assert.equal((await store.load(A,epoch)).checkpoint.hp,495);
 const takeover=await store.acquireFence(epoch);
 assert.ok(takeover.ok);
 const after=puts;
 assert.equal((await store.saveBatch(initial.map(row=>({...row,expectedRevision:1})),{epoch,skipUnchanged:true})).reason,'room-fence-lost');
 assert.equal(puts,after);
 assert.equal((await store.load(A,takeover.epoch)).revision,1);
});

test('opt-in durable death identity survives restart, idle writes and epoch takeover, then changes on next death',async()=>{
 let now=nowMs;
 const storage=fakeStorage(),create=()=>createCombatCheckpointStore({storage,roomId,clock:()=>now,trackDeathIdentity:true});
 const first=create(),{epoch}=await first.acquireFence(0);
 const alive=checkpoint(),row=(expectedRevision,checkpoint)=>({accountId:A,expectedRevision,checkpoint});
 assert.ok((await first.saveBatch([row(0,alive)],{epoch})).ok);
 now++;
 const dead={...alive,hp:0,downedAt:now,savedAtMs:now,movement:{...alive.movement,downed:true}};
 assert.ok((await first.saveBatch([row(1,dead)],{epoch})).ok);
 const identity=(await first.load(A,epoch)).deathIdentity;
 assert.match(identity.id,/^death_[a-f0-9]{64}$/);
 assert.equal(identity.revision,2);
 const next=create(),takeover=await next.acquireFence(epoch);
 assert.deepEqual((await next.load(A,takeover.epoch)).deathIdentity,identity);
 now++;
 assert.equal((await next.saveBatch([row(2,{...dead,savedAtMs:now})],{epoch:takeover.epoch,skipUnchanged:true})).revisions[A],2);
 assert.deepEqual((await next.load(A,takeover.epoch)).deathIdentity,identity);
 assert.equal((await next.saveBatch([row(2,{...dead,savedAtMs:now,downedAt:now})],{epoch:takeover.epoch})).reason,'death-transition-conflict');
 now+=5000;
 assert.ok((await next.saveBatch([row(2,{...alive,savedAtMs:now,hp:500})],{epoch:takeover.epoch})).ok);
 assert.equal((await next.load(A,takeover.epoch)).deathIdentity,undefined);
 now++;
 assert.ok((await next.saveBatch([row(3,{...dead,savedAtMs:now,downedAt:now})],{epoch:takeover.epoch})).ok);
 const second=(await next.load(A,takeover.epoch)).deathIdentity;
 assert.equal(second.revision,4);assert.notEqual(second.id,identity.id);
});
test('tracked death identity cannot be invented on initial downed checkpoint or committed after failed effect',async()=>{
 const storage=fakeStorage(),store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs,trackDeathIdentity:true});
 const alive=checkpoint(),dead={...alive,hp:0,downedAt:nowMs,movement:{...alive.movement,downed:true}};
 const row=(expectedRevision,checkpoint)=>({accountId:A,expectedRevision,checkpoint});
 assert.equal((await store.saveBatch([row(0,dead)])).reason,'missing-prior-life-checkpoint');
 assert.ok((await store.saveBatch([row(0,alive)])).ok);
 assert.equal((await store.saveBatch([row(1,dead)],{effect:async()=>false})).reason,'checkpoint-storage-unavailable');
 assert.equal((await store.load(A)).checkpoint.hp,495);
 assert.equal((await store.load(A)).deathIdentity,undefined);
 assert.ok((await store.saveBatch([row(1,dead)])).ok);
 const legacy=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 assert.equal((await legacy.load(A)).reason,'invalid-stored-death-identity');
});
