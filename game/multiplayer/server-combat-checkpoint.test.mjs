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


test('trusted fenced checkpoint read validator fails closed without changing durable state',async()=>{
 const storage=fakeStorage(),store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const {epoch}=await store.acquireFence(0);
 assert.ok((await store.saveBatch([{accountId:A,expectedRevision:0,checkpoint:checkpoint()}],{epoch})).ok);
 let calls=0;
 const verify=async(tx,saved,revision)=>{calls++;assert.equal(typeof tx.get,'function');assert.deepEqual(saved,checkpoint());assert.equal(revision,1);return true};
 assert.equal((await store.load(A,epoch,{verify})).checkpoint.hp,495);
 assert.equal(calls,1);
 assert.equal((await store.load(A,epoch,{verify:async()=>false})).reason,'checkpoint-authorization-changed');
 assert.equal((await store.load(A,epoch,{verify:async()=>{throw Error('unavailable')}})).reason,'checkpoint-storage-unavailable');
 assert.equal((await store.load(A,epoch,{verify:true})).reason,'invalid-checkpoint-request');
 await store.acquireFence(epoch);
 assert.equal((await store.load(A,epoch,{verify})).reason,'room-fence-lost');
 assert.equal(calls,1);
 assert.equal((await store.load(A,epoch+1)).revision,1);
});


test('bound death identity survives codec and cannot be replaced while downed',async()=>{
 const dead={...checkpoint(),hp:0,downedAt:39000,deathId:'death_bound_fixture_001',
  movement:{...checkpoint().movement,downed:true}};
 assert.deepEqual(decode(dead),dead);
 assert.equal(decode({...checkpoint(),deathId:dead.deathId}),null);
 assert.equal(decode({...dead,deathId:'short'}),null);
 const store=createCombatCheckpointStore({storage:fakeStorage(),roomId,clock:()=>nowMs});
 const save=(expectedRevision,raw)=>store.saveBatch([{accountId:A,expectedRevision,checkpoint:raw}]);
 assert.ok((await save(0,dead)).ok);
 const {deathId,...unbound}=dead;
 for(const candidate of [unbound,{...dead,deathId:'death_bound_fixture_002'},{...dead,downedAt:39001}]){
  assert.equal((await save(1,candidate)).reason,'checkpoint-death-identity-conflict');
 }
 assert.deepEqual((await store.load(A)).checkpoint,dead);
 assert.ok((await save(1,checkpoint())).ok);
 assert.equal((await store.load(A)).checkpoint.deathId,undefined);
});


test('read-only final guard validates unchanged rows and rolls back changed rows on denial',async()=>{
 let puts=0,validations=0;
 const storage=fakeStorage({failPut:()=>{puts++;return false}});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs});
 const {epoch}=await store.acquireFence(0);
 const initial=[A,B].map(accountId=>({accountId,expectedRevision:0,checkpoint:checkpoint(accountId)}));
 assert.ok((await store.saveBatch(initial,{epoch})).ok);
 const rows=initial.map(row=>({...row,expectedRevision:1}));
 const before=puts;
 const result=await store.saveBatch(rows,{epoch,skipUnchanged:true,validateFinal:async tx=>{
  validations++;
  assert.equal(typeof tx.get,'function');return true;
 }});
 assert.deepEqual(result.revisions,{[A]:1,[B]:1});
 assert.equal(puts,before);assert.equal(validations,1);
 const mixed=[rows[0],{...rows[1],checkpoint:{...rows[1].checkpoint,hp:490}}];
 assert.equal((await store.saveBatch(mixed,{epoch,skipUnchanged:true,validateFinal:async()=>false})).reason,'checkpoint-storage-unavailable');
 assert.equal((await store.load(B,epoch)).checkpoint.hp,495);
 assert.equal((await store.load(B,epoch)).revision,1);
 assert.equal((await store.saveBatch(rows,{epoch,skipUnchanged:true,validateFinal:async()=>false})).reason,'checkpoint-storage-unavailable');
 assert.equal((await store.saveBatch(rows,{epoch,skipUnchanged:true,validateFinal:true})).reason,'invalid-checkpoint-batch');
 assert.equal((await store.saveBatch(rows,{epoch,skipUnchanged:true,effect:async()=>true,validateFinal:async()=>true})).reason,'invalid-checkpoint-batch');
});

test('account-fenced checkpoint batches and effects reject missing, wrong and transferred grants',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs,requireAccountFence:true});
 const {epoch}=await store.acquireFence(0);
 const owner={roomId,roomEpoch:epoch,sessionId:'session_1111111111111111'};
 const a=(await fence.acquire(A,owner)).grant;
 const b=(await fence.acquire(B,{...owner,sessionId:'session_2222222222222222'})).grant;
 const initial=[A,B].map(accountId=>({accountId,expectedRevision:0,checkpoint:checkpoint(accountId)}));
 assert.equal((await store.load(A,epoch)).reason,'account-fence-lost');
 for(const accountGrants of [null,[a],[a,a],[a,{...b,roomEpoch:epoch+1}],[a,{...b,roomId:'wrong'}]]){
  assert.equal((await store.saveBatch(initial,{epoch,accountGrants})).reason,'account-fence-lost');
 }
 assert.equal((await store.load(A,epoch,{accountGrant:a})).revision,0);
 assert.ok((await store.saveBatch(initial,{epoch,accountGrants:[a,b]})).ok);
 const next=initial.map(row=>({...row,expectedRevision:1}));
 assert.deepEqual((await store.saveBatch(next,{epoch,accountGrants:[a,b],skipUnchanged:true})).revisions,{[A]:1,[B]:1});
 assert.ok((await fence.transfer(b,{roomId:'other-arena',roomEpoch:1,sessionId:b.sessionId})).ok);
 const mixed=[{...next[0],checkpoint:{...next[0].checkpoint,hp:490}},next[1]];
 assert.equal((await store.saveBatch(mixed,{epoch,accountGrants:[a,b],skipUnchanged:true})).reason,'account-fence-lost');
 assert.equal((await store.load(A,epoch,{accountGrant:a})).checkpoint.hp,495);
 assert.equal((await store.load(B,epoch,{accountGrant:b})).reason,'account-fence-lost');
 let effects=0;
 const effect=async()=>{effects++;return {ok:true}};
 assert.equal((await store.runAccountEffect(B,epoch,1,effect,{accountGrant:b})).reason,'account-fence-lost');
 assert.equal((await store.runAccountEffect(A,epoch,1,effect)).reason,'account-fence-lost');
 assert.equal(effects,0);
 assert.ok((await store.runAccountEffect(A,epoch,1,effect,{accountGrant:a})).ok);
 assert.equal(effects,1);
 await store.acquireFence(epoch);
 assert.equal((await store.load(A,epoch+1,{accountGrant:a})).reason,'account-fence-lost');
});
test('account fence final check rolls back effects and checkpoints if ownership changes within transaction',async()=>{
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage(),fence=createCrossRoomAccountFence({storage});
 const store=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs,requireAccountFence:true});
 const {epoch}=await store.acquireFence(0);
 const a=(await fence.acquire(A,{roomId,roomEpoch:epoch,sessionId:'session_1111111111111111'})).grant;
 const initial={accountId:A,expectedRevision:0,checkpoint:checkpoint()};
 assert.ok((await store.saveBatch([initial],{epoch,accountGrants:[a]})).ok);
 const corrupt=async tx=>{
  await tx.put('game:account-fence:v1:'+A,{version:1,accountId:A,generation:a.generation+1,owner:null});
  return true;
 };
 assert.equal((await store.saveBatch([{...initial,expectedRevision:1,checkpoint:{...checkpoint(),hp:490}}],{epoch,accountGrants:[a],effect:corrupt})).reason,'checkpoint-storage-unavailable');
 assert.equal((await store.load(A,epoch,{accountGrant:a})).checkpoint.hp,495);
 assert.equal((await store.runAccountEffect(A,epoch,1,async tx=>{await corrupt(tx);return {ok:true}},{accountGrant:a})).reason,'checkpoint-storage-unavailable');
 assert.equal((await store.load(A,epoch,{accountGrant:a})).revision,1);
});

async function handoffFixture(failPut=()=>false){
 const {createCrossRoomAccountFence}=await import('./cross-room-account-fence.mjs');
 const storage=fakeStorage({failPut}),fence=createCrossRoomAccountFence({storage});
 const source=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs,requireAccountFence:true});
 const targetRoom='other-arena';
 const target=createCombatCheckpointStore({storage,roomId:targetRoom,clock:()=>nowMs,requireAccountFence:true});
 const {epoch}=await source.acquireFence(0);
 const targetEpoch=(await target.acquireFence(0)).epoch;
 const grant=(await fence.acquire(A,{roomId,roomEpoch:epoch,sessionId:'session_1111111111111111'})).grant;
 const initial={accountId:A,expectedRevision:0,checkpoint:checkpoint()};
 assert.ok((await source.saveBatch([initial],{epoch,accountGrants:[grant]})).ok);
 const request={accountGrant:grant,expectedRevision:1,
  destination:{roomId:targetRoom,roomEpoch:targetEpoch,sessionId:'session_2222222222222222'},
  position:{x:210,y:0,z:30},verifyHandoff:async()=>true};
 return {storage,fence,source,target,grant,initial,epoch,targetEpoch,request};
}
test('atomic first-arrival handoff preserves durable combat state and revokes source grants',async()=>{
 const {source,target,grant,initial,epoch,targetEpoch,request}=await handoffFixture();
 const results=await Promise.all([source.handoff(request),source.handoff(request)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 const moved=results.find(r=>r.ok);
 assert.equal(moved.grant.generation,grant.generation+1);
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).reason,'account-fence-lost');
 assert.equal((await source.saveBatch([{...initial,expectedRevision:1}],{epoch,accountGrants:[grant]})).reason,'account-fence-lost');
 const loaded=await target.load(A,targetEpoch,{accountGrant:moved.grant});
 assert.equal(loaded.revision,1);
 assert.equal(loaded.checkpoint.hp,initial.checkpoint.hp);
 assert.equal(loaded.checkpoint.lastAttempt,initial.checkpoint.lastAttempt);
 assert.equal(loaded.checkpoint.movement.stamina,initial.checkpoint.movement.stamina);
 assert.deepEqual(loaded.checkpoint.movement.position,request.position);
 const back=await target.handoff({...request,accountGrant:moved.grant,destination:{roomId,roomEpoch:epoch,sessionId:grant.sessionId}});
 assert.equal(back.reason,'destination-checkpoint-exists');
});
test('atomic handoff rejects stale revisions, epochs, denied eligibility and invalid positions',async()=>{
 const {source,grant,epoch,request}=await handoffFixture();
 assert.equal((await source.handoff({...request,expectedRevision:2})).reason,'checkpoint-revision-conflict');
 assert.equal((await source.handoff({...request,destination:{...request.destination,roomEpoch:2}})).reason,'room-fence-lost');
 assert.equal((await source.handoff({...request,position:{x:NaN,y:0,z:0}})).reason,'invalid-handoff');
 assert.equal((await source.handoff({...request,verifyHandoff:async()=>false})).reason,'handoff-unavailable');
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).revision,1);
});
test('handoff source tombstone failure rolls back destination and ownership atomically',async()=>{
 let fail=false;
 const {source,target,grant,epoch,targetEpoch,request,storage,fence}=await handoffFixture((key,value)=>fail&&key==='game:combat:v1:'+encodeURIComponent(roomId)+':'+A&&!!value.transferredTo);
 fail=true;
 assert.equal((await source.handoff(request)).reason,'handoff-unavailable');
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).revision,1);
 assert.equal(await storage.transaction(tx=>fence.checkInTransaction(tx,grant)),true);
 assert.equal(await storage.transaction(tx=>tx.get('game:combat:v1:'+encodeURIComponent(request.destination.roomId)+':'+A)),undefined);
 fail=false;
 const moved=await source.handoff(request);
 assert.ok(moved.ok);
 assert.equal((await target.load(A,targetEpoch,{accountGrant:moved.grant})).revision,1);
});
test('downed checkpoint cannot migrate through first-arrival handoff',async()=>{
 const {source,grant,initial,epoch,request}=await handoffFixture();
 const dead={...initial.checkpoint,hp:0,downedAt:nowMs,movement:{...initial.checkpoint.movement,downed:true}};
 assert.ok((await source.saveBatch([{accountId:A,expectedRevision:1,checkpoint:dead}],{epoch,accountGrants:[grant]})).ok);
 assert.equal((await source.handoff({...request,expectedRevision:2})).reason,'downed-handoff-disabled');
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).checkpoint.hp,0);
});

test('opt-in reciprocal room return preserves latest state and advances retired destination revision',async()=>{
 const {source,target,grant,initial,epoch,targetEpoch,request}=await handoffFixture();
 const moved=await source.handoff(request);
 assert.ok(moved.ok);
 const loaded=await target.load(A,targetEpoch,{accountGrant:moved.grant});
 const updated={...loaded.checkpoint,hp:475,movement:{...loaded.checkpoint.movement,stamina:150000}};
 assert.ok((await target.saveBatch([{accountId:A,expectedRevision:1,checkpoint:updated}],{epoch:targetEpoch,accountGrants:[moved.grant]})).ok);
 const back={accountGrant:moved.grant,expectedRevision:2,destination:{roomId,roomEpoch:epoch,sessionId:grant.sessionId},
  position:initial.checkpoint.movement.position,verifyHandoff:async()=>true,allowReciprocalReturn:true};
 const results=await Promise.all([target.handoff(back),target.handoff(back)]);
 assert.equal(results.filter(r=>r.ok).length,1);
 const returned=results.find(r=>r.ok);
 assert.equal(returned.revision,3);
 assert.equal(returned.grant.generation,moved.grant.generation+1);
 const restored=await source.load(A,epoch,{accountGrant:returned.grant});
 assert.equal(restored.revision,3);
 assert.equal(restored.checkpoint.hp,475);
 assert.equal(restored.checkpoint.movement.stamina,150000);
 assert.equal(restored.checkpoint.lastAttempt,updated.lastAttempt);
 assert.deepEqual(restored.checkpoint.movement.position,back.position);
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).reason,'account-fence-lost');
 assert.equal((await target.load(A,targetEpoch,{accountGrant:moved.grant})).reason,'account-fence-lost');
 assert.equal((await source.saveBatch([{accountId:A,expectedRevision:1,checkpoint:initial.checkpoint}],{epoch,accountGrants:[returned.grant]})).reason,'checkpoint-revision-conflict');
});
test('reciprocal return refuses incorrect retirement generation and malformed destination rows',async()=>{
 const {source,target,grant,epoch,request,storage}=await handoffFixture();
 const moved=await source.handoff(request);
 assert.ok(moved.ok);
 const back={accountGrant:moved.grant,expectedRevision:1,destination:{roomId,roomEpoch:epoch,sessionId:grant.sessionId},
  position:request.position,verifyHandoff:async()=>true,allowReciprocalReturn:true};
 const key='game:combat:v1:'+encodeURIComponent(roomId)+':'+A;
 const retired=await storage.transaction(tx=>tx.get(key));
 for(const invalid of [{...retired,generation:retired.generation-1},{...retired,transferredTo:'unrelated'},
  {...retired,revision:Number.MAX_SAFE_INTEGER},{...retired,checkpoint:checkpoint()}]){
  await storage.transaction(tx=>tx.put(key,invalid));
  assert.equal((await target.handoff(back)).reason,'destination-retirement-conflict');
 }
 await storage.transaction(tx=>tx.put(key,retired));
 assert.ok((await target.handoff(back)).ok);
});
test('reciprocal return rollback preserves original tombstone and current authority on source retirement failure',async()=>{
 let fail=false;
 const {source,target,grant,epoch,targetEpoch,request,storage}=await handoffFixture((key,value)=>fail&&key==='game:combat:v1:'+encodeURIComponent(request.destination.roomId)+':'+A&&!!value.transferredTo);
 const moved=await source.handoff(request);
 assert.ok(moved.ok);
 const key='game:combat:v1:'+encodeURIComponent(roomId)+':'+A;
 const retired=await storage.transaction(tx=>tx.get(key));
 const back={accountGrant:moved.grant,expectedRevision:1,destination:{roomId,roomEpoch:epoch,sessionId:grant.sessionId},
  position:request.position,verifyHandoff:async()=>true,allowReciprocalReturn:true};
 fail=true;
 assert.equal((await target.handoff(back)).reason,'handoff-unavailable');
 assert.deepEqual(await storage.transaction(tx=>tx.get(key)),retired);
 assert.equal((await target.load(A,targetEpoch,{accountGrant:moved.grant})).revision,1);
 fail=false;
 assert.ok((await target.handoff(back)).ok);
});

test('latest durable transfer receipt survives store recreation without claiming destination admission',async()=>{
 const {source,target,storage,grant,epoch,targetEpoch,request}=await handoffFixture();
 const transferId='transfer_fixture_0001';
 const moved=await source.handoff({...request,transferId});
 assert.ok(moved.ok);
 const restarted=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs,requireAccountFence:true});
 const result=await restarted.readHandoffReceipt(A,transferId);
 assert.ok(result.ok);assert.equal(result.ownershipCurrent,true);
 assert.equal(result.destinationAdmissionConfirmed,false);
 assert.deepEqual(result.receipt.destinationGrant,moved.grant);
 assert.equal(result.receipt.sourceRevision,1);
 assert.equal(result.receipt.destinationRevision,moved.revision);
 assert.equal((await restarted.handoff({...request,transferId})).reason,'handoff-already-recorded');
 assert.equal((await restarted.readHandoffReceipt(B,transferId)).reason,'handoff-receipt-not-found');
 assert.equal((await target.readHandoffReceipt(A,transferId)).reason,'handoff-receipt-not-found');
 const back={accountGrant:moved.grant,expectedRevision:1,destination:{roomId,roomEpoch:epoch,sessionId:grant.sessionId},
  position:request.position,verifyHandoff:async()=>true,allowReciprocalReturn:true,transferId:'transfer_fixture_0002'};
 assert.ok((await target.handoff(back)).ok);
 assert.equal((await restarted.readHandoffReceipt(A,transferId)).reason,'handoff-receipt-not-found');
 assert.ok((await target.readHandoffReceipt(A,back.transferId)).ok);
});
test('receipt write failure aborts checkpoint retirement and ownership transfer together',async()=>{
 let fail=false;
 const {source,target,storage,grant,epoch,request}=await handoffFixture(key=>fail&&key.startsWith('game:combat:handoff-receipt:'));
 const transferId='transfer_fixture_0003';
 fail=true;
 assert.equal((await source.handoff({...request,transferId})).reason,'handoff-unavailable');
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).revision,1);
 assert.equal((await source.readHandoffReceipt(A,transferId)).reason,'handoff-receipt-not-found');
 assert.equal(await storage.transaction(tx=>tx.get('game:combat:v1:'+encodeURIComponent(request.destination.roomId)+':'+A)),undefined);
 fail=false;
 assert.ok((await source.handoff({...request,transferId})).ok);
 assert.ok((await source.readHandoffReceipt(A,transferId)).ok);
 await target.acquireFence(1);
 const historical=await source.readHandoffReceipt(A,transferId);
 assert.ok(historical.ok);
 assert.equal(historical.ownershipCurrent,false);
 assert.equal(historical.destinationAdmissionConfirmed,false);
});

test('durable admission evidence commits only with exact destination checkpoint and grant',async()=>{
 let fail=false;
 const {source,target,request,targetEpoch,storage}=await handoffFixture((key,value)=>fail&&key.startsWith('game:combat:handoff-receipt:')&&Object.hasOwn(value,'admissionRevision'));
 const transferId='transfer_admission_0001';
 const moved=await source.handoff({...request,transferId});
 assert.ok(moved.ok);
 const loaded=await target.load(A,targetEpoch,{accountGrant:moved.grant});
 const change={accountId:A,expectedRevision:loaded.revision,checkpoint:loaded.checkpoint};
 const save=id=>target.saveBatch([change],{epoch:targetEpoch,accountGrants:[moved.grant],
  effect:tx=>target.recordAdmissionInTransaction(tx,moved.grant,id,loaded.revision)});
 assert.equal(await storage.transaction(tx=>target.pendingAdmissionInTransaction(tx,moved.grant,transferId,loaded.revision)),true);
 assert.equal((await save('transfer_admission_wrong')).ok,false);
 fail=true;assert.equal((await save(transferId)).ok,false);
 assert.equal((await target.load(A,targetEpoch,{accountGrant:moved.grant})).revision,loaded.revision);
 assert.equal((await source.readHandoffReceipt(A,transferId)).destinationAdmissionCheckpointCommitted,false);
 fail=false;assert.ok((await save(transferId)).ok);
 const evidence=await source.readHandoffReceipt(A,transferId);
 assert.equal(evidence.destinationAdmissionCheckpointCommitted,true);
 assert.equal(evidence.destinationAdmissionConfirmed,false);
 assert.equal(evidence.receipt.admissionRevision,loaded.revision+1);
 assert.equal(await storage.transaction(tx=>target.pendingAdmissionInTransaction(tx,moved.grant,transferId,loaded.revision)),false);
 assert.equal((await save(transferId)).ok,false);
});

test('prepared handoff intent survives recreation and binds exact destination, revision and transfer identity',async()=>{
 const {source,target,request,grant,epoch,storage,targetEpoch}=await handoffFixture();
 const transferId='transfer_prepared_0001';
 const sourceRevision=2;
 const saved=await source.load(A,epoch,{accountGrant:grant});
 const prepare=tx=>source.prepareHandoffInTransaction(tx,{accountGrant:grant,transferId,sourceRevision,
  destination:request.destination,position:request.position});
 assert.ok((await source.saveBatch([{accountId:A,expectedRevision:1,checkpoint:saved.checkpoint}],{epoch,accountGrants:[grant],effect:prepare})).ok);
 const restored=createCombatCheckpointStore({storage,roomId,clock:()=>nowMs,requireAccountFence:true});
 const initial=await restored.readHandoffIntent(A,transferId);
 assert.equal(initial.intent.status,'prepared');assert.equal(initial.sourceOwnershipCurrent,true);
 assert.equal((await target.readHandoffIntent(A,transferId)).reason,'handoff-intent-not-found');
 const move={...request,expectedRevision:sourceRevision,transferId,requirePreparedIntent:true};
 assert.equal((await restored.handoff({...move,transferId:'transfer_prepared_wrong'})).reason,'handoff-intent-conflict');
 assert.equal((await restored.handoff({...move,expectedRevision:1})).reason,'handoff-intent-conflict');
 assert.equal((await restored.handoff({...move,position:{...request.position,x:201}})).reason,'handoff-intent-conflict');
 assert.equal((await restored.handoff({...move,transferId:null,requirePreparedIntent:false})).reason,'handoff-intent-conflict');
 const moved=await restored.handoff(move);assert.ok(moved.ok);
 const final=await restored.readHandoffIntent(A,transferId);
 assert.equal(final.intent.status,'committed');assert.equal(final.sourceOwnershipCurrent,false);
 assert.equal((await restored.readHandoffReceipt(A,transferId)).ownershipCurrent,true);
 assert.equal((await target.load(A,targetEpoch,{accountGrant:moved.grant})).revision,moved.revision);
 assert.equal((await restored.cancelHandoffIntent(grant,transferId)).reason,'handoff-intent-conflict');
});
test('intent preparation and resolution writes roll back atomically; cancellation is explicit',async()=>{
 let failStatus=null;
 const {source,request,grant,epoch,storage}=await handoffFixture((key,value)=>key.startsWith('game:combat:handoff-intent:')&&value.status===failStatus);
 const transferId='transfer_prepared_0002';
 const saved=await source.load(A,epoch,{accountGrant:grant});
 const prepare=()=>source.saveBatch([{accountId:A,expectedRevision:1,checkpoint:saved.checkpoint}],{
  epoch,accountGrants:[grant],effect:tx=>source.prepareHandoffInTransaction(tx,{accountGrant:grant,transferId,
   sourceRevision:2,destination:request.destination,position:request.position})});
 failStatus='prepared';assert.equal((await prepare()).ok,false);
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).revision,1);
 assert.equal((await source.readHandoffIntent(A,transferId)).reason,'handoff-intent-not-found');
 failStatus=null;assert.ok((await prepare()).ok);
 const move={...request,expectedRevision:2,transferId,requirePreparedIntent:true};
 failStatus='committed';assert.equal((await source.handoff(move)).reason,'handoff-unavailable');
 assert.equal((await source.load(A,epoch,{accountGrant:grant})).revision,2);
 assert.equal((await source.readHandoffIntent(A,transferId)).intent.status,'prepared');
 assert.equal((await source.readHandoffReceipt(A,transferId)).reason,'handoff-receipt-not-found');
 assert.equal(await storage.transaction(tx=>tx.get('game:combat:v1:'+encodeURIComponent(request.destination.roomId)+':'+A)),undefined);
 failStatus=null;
 assert.ok((await source.cancelHandoffIntent(grant,transferId)).ok);
 assert.equal((await source.readHandoffIntent(A,transferId)).intent.status,'cancelled');
 assert.equal((await source.handoff(move)).reason,'handoff-intent-conflict');
 assert.equal((await source.cancelHandoffIntent(grant,transferId)).reason,'handoff-intent-conflict');
});
