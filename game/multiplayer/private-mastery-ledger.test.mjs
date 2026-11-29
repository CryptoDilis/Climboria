import assert from 'node:assert/strict';
import test from 'node:test';
import { createPrivateMasteryLedger } from './private-mastery-ledger.mjs';

const roomId = 'preview-mastery-fixture';
const a = 'mastery_session_a', b = 'mastery_session_b';
const activityId = 'mastery_activity_1';

function fixture() {
 const records = new Map(), proofs = new Map();
 let tail = Promise.resolve(), beforeRead, ambiguous = false;
 const storage = {
  transaction(operation) {
   const queued = tail.then(async () => {
    const draft = new Map(structuredClone([...records]));
    const result = await operation({
     get: async key => { beforeRead?.(); return draft.get(key); },
     put: async (key, value) => draft.set(key, structuredClone(value)),
    });
    for (const [key, value] of draft) records.set(key, value);
    if (ambiguous) throw new Error('unknown commit outcome');
    return result;
   });
   tail = queued.catch(() => {});
   return queued;
  },
 };
 const options = { roomId, storage, thresholds: [2, 3, 4, 5], resolveActivity: (session, id) => proofs.get(session + ':' + id) };
 return {
  records, options, make: () => createPrivateMasteryLedger(options),
  setProof(sessionId, skill, sequence, id = activityId) {
   proofs.set(sessionId + ':' + id, { roomId, sessionId, activityId: id, skill, sequence, accountId: 'verified_account_' + sessionId.at(-1) });
  },
  revoke: (session, id = activityId) => proofs.delete(session + ':' + id),
  onRead: fn => { beforeRead = fn; },
  setAmbiguous: value => { ambiguous = value; },
 };
}

test('ranks progress by verified activity and remain independent across skills and accounts', async () => {
 const f = fixture();
 for (const [index, rank] of ['Novice', 'Apprentice', 'Skilled', 'Expert', 'Master'].entries()) {
  const sequence = index + 1, event = 'mastery_activity_' + sequence;
  f.setProof(a, 'climbing', sequence, event);
  assert.deepEqual(await f.make().record(a, event), { ok: true, skill: 'climbing', validatedActivities: sequence, rank });
 }
 for (const [session, skill] of [[a, 'swimming'], [b, 'climbing']]) {
  f.setProof(session, skill, 1);
  assert.equal((await f.make().record(session, activityId)).rank, 'Novice');
 }
 assert.equal(f.records.size, 3);
});

test('duplicate delivery across instances records one result; gaps and invalid skill grants fail closed', async () => {
 const f = fixture();
 f.setProof(a, 'fishing', 2);
 assert.equal((await f.make().record(a, activityId)).reason, 'activity-out-of-order');
 f.setProof(a, 'character-level', 1);
 assert.equal((await f.make().record(a, activityId)).reason, 'unverified-activity');
 f.setProof(a, 'fishing', 1);
 assert.equal((await f.make().record(b, activityId)).reason, 'unverified-activity');
 const results = await Promise.all([f.make().record(a, activityId), f.make().record(a, activityId)]);
 assert.equal(results.filter(result => result.ok).length, 1);
 assert.equal(results.filter(result => result.reason === 'activity-already-recorded').length, 1);
 assert.equal(f.records.size, 1);
});

test('revocation during the read prevents recording; an ambiguous write cannot award twice', async () => {
 const f = fixture(), ledger = f.make();
 f.setProof(a, 'farming', 1);
 f.onRead(() => f.revoke(a));
 assert.equal((await ledger.record(a, activityId)).reason, 'unverified-activity');
 assert.equal(f.records.size, 0);
 f.onRead(null);
 f.setProof(a, 'farming', 1);
 f.setAmbiguous(true);
 assert.equal((await ledger.record(a, activityId)).reason, 'mastery-storage-unavailable');
 f.setAmbiguous(false);
 assert.equal((await ledger.record(a, activityId)).reason, 'mastery-storage-unavailable');
 assert.equal((await f.make().record(a, activityId)).reason, 'activity-already-recorded');
});

test('rejects non-private rooms and invalid rank thresholds', () => {
 const f = fixture();
 assert.throws(() => createPrivateMasteryLedger({ ...f.options, roomId: 'jarrell-peak' }));
 assert.throws(() => createPrivateMasteryLedger({ ...f.options, thresholds: [2, 2, 4, 5] }));
 assert.throws(() => createPrivateMasteryLedger({ ...f.options, thresholds: Array(4) }));
});


test('owner-only mastery inspection restores every independent skill without writing or exposing another account', async () => {
 const f = fixture();
 const owner = sessionId => ({ sessionId, roomId, accountId: 'verified_account_' + sessionId.at(-1) });
 const make = () => createPrivateMasteryLedger({ ...f.options, resolveOwner: owner });
 for (let sequence = 1; sequence <= 3; sequence++) {
  const id = 'mastery_activity_' + sequence;
  f.setProof(a, 'climbing', sequence, id);
  assert.equal((await make().record(a, id)).ok, true);
 }
 const initial = await make().inspect(a);
 assert.equal(initial.ok, true);
 assert.equal(initial.skills.length, 10);
 assert.deepEqual(initial.skills.find(s => s.skill === 'climbing'), { skill: 'climbing', validatedActivities: 3, rank: 'Skilled' });
 assert.equal(initial.skills.filter(s => s.validatedActivities === 0 && s.rank === 'Novice').length, 9);
 assert.equal((await make().inspect(b)).skills.every(s => s.validatedActivities === 0), true);
 assert.equal(f.records.size, 1);
 assert.equal((await f.make().inspect(a)).reason, 'unverified-mastery-owner');
 assert.equal((await make().inspect('invalid')).reason, 'invalid-mastery-intent');
});

test('inspection fails closed on revocation, reassignment, corrupt state and ambiguous storage', async () => {
 const f = fixture();
 let accountId = 'verified_account_a';
 const make = () => createPrivateMasteryLedger({ ...f.options, resolveOwner: sessionId => accountId ? { sessionId, roomId, accountId } : null });
 f.setProof(a, 'climbing', 1);
 await make().record(a, activityId);
 f.onRead(() => { accountId = null; });
 assert.equal((await make().inspect(a)).reason, 'unverified-mastery-owner');
 accountId = 'verified_account_a';
 f.onRead(() => { accountId = 'verified_account_b'; });
 assert.equal((await make().inspect(a)).reason, 'unverified-mastery-owner');
 f.onRead(null);
 accountId = 'verified_account_a';
 const key = [...f.records.keys()][0];
 const prior = f.records.get(key);
 f.records.set(key, { ...prior, accountId: 'verified_account_b' });
 assert.equal((await make().inspect(a)).reason, 'invalid-stored-mastery');
 f.records.set(key, prior);
 const ledger = make();
 f.setAmbiguous(true);
 assert.equal((await ledger.inspect(a)).reason, 'mastery-storage-unavailable');
 f.setAmbiguous(false);
 assert.equal((await ledger.inspect(a)).reason, 'mastery-storage-unavailable');
 assert.equal((await make().inspect(a)).ok, true);
});

test('18 modern optional professions and one legacy preference reflect persisted related skills without granting mastery',async()=>{
 const f=fixture(),owner=sessionId=>({sessionId,roomId,accountId:'verified_account_'+sessionId.at(-1)});
 const make=()=>createPrivateMasteryLedger({...f.options,resolveOwner:owner});
 for(let sequence=1;sequence<=3;sequence++){
  f.setProof(a,'fishing',sequence);
  assert.equal((await make().record(a,activityId)).ok,true);
 }
 const before=await make().inspectProfessions(a);
 assert.equal(before.professions.length,19);
 assert.deepEqual(before.professions.filter(p=>!p.legacy).map(p=>p.id),['angler','farmer','miner','lumberjack','scavenger','hunter','explorer','mountaineer','tailor','fabricator','mechanic','technician','jeweler','medic','chef','tracker','bounty-hunter','merchant']);
 assert.equal(before.professions.find(p=>p.id==='treasure-hunter').legacy,true);
 for(const id of ['miner','lumberjack','scavenger','merchant'])assert.deepEqual(before.professions.find(p=>p.id===id).relatedSkills,[]);
 assert.equal(before.professions.every(p=>!p.selected&&!p.professionActivityIntegrated),true);
 assert.equal(before.professions.find(p=>p.id==='angler').relatedSkills[0].rank,'Skilled');
 assert.deepEqual(before.professions.find(p=>p.id==='merchant').relatedSkills,[]);
 assert.equal(f.records.size,1);
 let p=await make().setProfession(a,'fisherman',true,0);assert.equal(p.revision,1);
 p=await make().setProfession(a,'farmer',true,1);assert.equal(p.professions.filter(x=>x.selected).length,2);
 assert.equal((await make().inspectProfessions(b)).professions.every(x=>!x.selected),true);
 p=await make().setProfession(a,'fisherman',false,2);assert.equal(p.professions.filter(x=>x.selected).length,1);
 assert.equal((await make().inspect(a)).skills.find(x=>x.skill==='fishing').validatedActivities,3);
});
test('profession selection is idempotent, revision checked and account bound',async()=>{
 const f=fixture(),owner=sessionId=>({sessionId,roomId,accountId:'verified_account_'+sessionId.at(-1)});
 const ledger=createPrivateMasteryLedger({...f.options,resolveOwner:owner});
 const results=await Promise.all([ledger.setProfession(a,'cook',true,0),ledger.setProfession(a,'farmer',true,0)]);
 assert.equal(results.filter(x=>x.ok).length,1);
 assert.equal(results.filter(x=>x.reason==='profession-revision-conflict').length,1);
 const current=await ledger.inspectProfessions(a),chosen=current.professions.find(p=>p.selected).id;
 assert.equal((await ledger.setProfession(a,chosen,true,1)).revision,1);
 assert.equal((await ledger.setProfession(a,'__proto__',true,1)).reason,'invalid-profession-intent');
 assert.equal((await ledger.setProfession(a,'cook','true',1)).reason,'invalid-profession-intent');
 assert.equal((await f.make().inspectProfessions(a)).reason,'unverified-mastery-owner');
 assert.equal((await ledger.inspectProfessions(b)).revision,0);
});
test('profession inspection rejects revoked owners, corrupt state and ambiguous writes',async()=>{
 const f=fixture();let accountId='verified_account_a';
 const make=()=>createPrivateMasteryLedger({...f.options,resolveOwner:sessionId=>accountId?{sessionId,roomId,accountId}:null});
 f.onRead(()=>{accountId=null;});
 assert.equal((await make().inspectProfessions(a)).reason,'unverified-mastery-owner');
 f.onRead(null);accountId='verified_account_a';
 f.setAmbiguous(true);const ledger=make();
 assert.equal((await ledger.setProfession(a,'hunter',true,0)).reason,'mastery-storage-unavailable');
 f.setAmbiguous(false);assert.equal((await ledger.inspectProfessions(a)).reason,'mastery-storage-unavailable');
 assert.equal((await make().inspectProfessions(a)).revision,1);
 const key=[...f.records.keys()][0],prior=f.records.get(key);
 f.records.set(key,{...prior,selected:['hunter','hunter']});
 assert.equal((await make().inspectProfessions(a)).reason,'invalid-stored-professions');
});


test('legacy preference records preserve selections and revision while aliases cannot duplicate canonical choices',async()=>{
 const f=fixture(),owner=sessionId=>({sessionId,roomId,accountId:'verified_account_'+sessionId.at(-1)});
 const make=()=>createPrivateMasteryLedger({...f.options,resolveOwner:owner});
 const key='game:preview:professions:v1:'+roomId+':verified_account_a';
 const prior={version:1,accountId:'verified_account_a',revision:7,selected:['blacksmith','fisherman','cook','treasure-hunter']};
 f.records.set(key,prior);
 const p=await make().inspectProfessions(a);
 assert.equal(p.revision,7);
 assert.deepEqual(p.professions.filter(x=>x.selected).map(x=>x.id),['angler','fabricator','chef','treasure-hunter']);
 assert.deepEqual(f.records.get(key),prior);
 assert.equal((await make().setProfession(a,'angler',true,7)).revision,7);
 assert.deepEqual(f.records.get(key),prior);
 const next=await make().setProfession(a,'miner',true,7);
 assert.equal(next.revision,8);
 assert.deepEqual(f.records.get(key).selected,['angler','miner','fabricator','chef','treasure-hunter']);
 assert.equal((await make().setProfession(a,'fisherman',false,7)).reason,'profession-revision-conflict');
 assert.equal((await make().setProfession(a,'fisherman',false,8)).revision,9);
 assert.ok(!(await make().inspectProfessions(a)).professions.find(x=>x.id==='angler').selected);
 assert.equal((await make().inspectProfessions(b)).revision,0);
 assert.ok((await make().inspect(a)).skills.every(x=>x.validatedActivities===0));
 f.records.set(key,{...prior,selected:['angler','fisherman']});
 assert.equal((await make().inspectProfessions(a)).reason,'invalid-stored-professions');
});
test('new modern profession preferences persist without creating rank, currency or activity grants',async()=>{
 const f=fixture(),owner=sessionId=>({sessionId,roomId,accountId:'verified_account_'+sessionId.at(-1)});
 const make=()=>createPrivateMasteryLedger({...f.options,resolveOwner:owner});
 let revision=0;
 for(const id of ['miner','lumberjack','scavenger','mountaineer','tailor','mechanic','technician','jeweler','medic','tracker','bounty-hunter']){
  const p=await make().setProfession(a,id,true,revision++);
  assert.equal(p.ok,true);
  assert.equal(p.revision,revision);
  assert.equal(p.professions.find(x=>x.id===id).selected,true);
  assert.ok(p.professions.every(x=>x.professionActivityIntegrated===false));
 }
 assert.equal(f.records.size,1);
 assert.ok((await make().inspect(a)).skills.every(x=>x.validatedActivities===0&&x.rank==='Novice'));
 assert.ok((await make().inspectProfessions(b)).professions.every(x=>!x.selected));
});


test('combined mastery profile reads coherent skills and profession affinities without mutation or cross-account data',async()=>{
 const f=fixture(),owner=sessionId=>({sessionId,roomId,accountId:'verified_account_'+sessionId.at(-1)});
 const make=()=>createPrivateMasteryLedger({...f.options,resolveOwner:owner});
 f.setProof(a,'fishing',1);
 assert.equal((await make().record(a,activityId)).ok,true);
 assert.equal((await make().setProfession(a,'angler',true,0)).ok,true);
 const before=structuredClone([...f.records]);
 const profile=await make().inspectProfile(a);
 assert.equal(profile.ok,true);
 assert.equal(profile.revision,1);
 assert.equal(profile.skills.length,10);
 assert.equal(profile.professions.length,19);
 const angler=profile.professions.find(p=>p.id==='angler');
 assert.equal(angler.selected,true);
 assert.equal(angler.professionActivityIntegrated,false);
 assert.deepEqual(angler.relatedSkills,[profile.skills.find(s=>s.skill==='fishing')]);
 assert.deepEqual([...f.records],before);
 const other=await make().inspectProfile(b);
 assert.ok(other.skills.every(s=>s.validatedActivities===0));
 assert.ok(other.professions.every(p=>!p.selected));
 assert.equal((await f.make().inspectProfile(a)).reason,'unverified-mastery-owner');
});
test('combined profile fails closed when owner changes during transaction',async()=>{
 const f=fixture();let accountId='verified_account_a';
 const ledger=createPrivateMasteryLedger({...f.options,resolveOwner:sessionId=>({sessionId,roomId,accountId})});
 f.onRead(()=>{accountId='verified_account_b';});
 assert.equal((await ledger.inspectProfile(a)).reason,'unverified-mastery-owner');
 assert.equal(f.records.size,0);
});
