import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac, webcrypto} from 'node:crypto';
import {createPrivateWeaponEnhancementRoll} from './private-weapon-enhancement-roll.mjs';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const ROOM = 'preview-weapon-enhancement-fixture';
const session = 'session-000000001', reconnect = 'session-000000002';
const attempt = 'attempt-000000001';
function fixture() {
  const serverKey = new Uint8Array(32).fill(17);
  const p = {roomId:ROOM, sessionId:session, attemptId:attempt, accountId:'account-000000001',
    stackId:'stack-00000000001', itemId:'baseball-bat', level:14, revision:7,
    registered:true, actorType:'player', verified:true, committed:true};
  const options = {roomId:ROOM, serverKey, resolveAttempt:(s,a,r) => s===p.sessionId && a===p.attemptId && r===ROOM ? p : null};
  return {p, options, make:()=>createPrivateWeaponEnhancementRoll(options)};
}
function expected(key, p) {
  const limit = Math.floor(2**32/10000)*10000;
  for (let counter=0; counter<16; counter++) {
    const domain = JSON.stringify(['climboria-weapon-enhancement-roll-v1',ROOM,p.attemptId,p.accountId,p.stackId,p.itemId,p.level,p.revision,counter]);
    const digest = createHmac('sha256', key).update(domain).digest();
    for(let i=0;i<32;i+=4) {const n=digest.readUInt32BE(i); if(n<limit) return n%10000;}
  }
  throw Error('No accepted sample');
}
test('matches independent HMAC and remains stable across reconnect and restart', async()=>{
  const f=fixture(), a=await f.make(), first=await a.derive(session,attempt);
  assert.equal(first.roll,expected(f.options.serverKey,f.p));
  assert.equal(first.stackId,f.p.stackId); assert.equal(first.revision,7);
  assert.ok(Object.isFrozen(first));
  assert.deepEqual(await a.derive(session,attempt),first);
  f.p.sessionId=reconnect;
  assert.equal(await a.derive(session,attempt),null);
  assert.deepEqual(await (await f.make()).derive(reconnect,attempt),first);
});
test('binds unique attempt, account, stack, item, level and revision to HMAC domain',async()=>{
  const f=fixture(), a=await f.make();
  for(const [field,value] of [['attemptId','attempt-000000002'],['accountId','account-000000002'],['stackId','stack-00000000002'],['itemId','ice-pick'],['level',13],['revision',8]]) {
    f.p[field]=value;
    const result=await a.derive(session,f.p.attemptId);
    assert.equal(result.roll,expected(f.options.serverKey,f.p));
    assert.equal(result[field],value);
  }
});
test('rejects invalid, unregistered, NPC, uncommitted and unverified intents',async()=>{
  const f=fixture(), a=await f.make();
  for(const [field,value] of [['registered',false],['actorType','npc'],['committed',false],['verified',false],['level',15],['revision',-1],['itemId','!'],['stackId','short'],['accountId','short']]) {
    const original=f.p[field]; f.p[field]=value;
    assert.equal(await a.derive(session,attempt),null); f.p[field]=original;
  }
  assert.equal(await a.derive('short',attempt),null);
  assert.equal(await a.derive(session,'short'),null);
  assert.equal(await a.derive(reconnect,attempt),null);
});
test('rechecks committed authority after asynchronous crypto',async()=>{
  const f=fixture(), a=await f.make();
  const pending=a.derive(session,attempt); f.p.revision++;
  assert.equal(await pending,null);
  const revoked=a.derive(session,attempt); f.p.verified=false;
  assert.equal(await revoked,null);
});
test('rejects absent or invalid authority configuration',async()=>{
  const f=fixture();
  await assert.rejects(createPrivateWeaponEnhancementRoll({...f.options,roomId:'public'}));
  await assert.rejects(createPrivateWeaponEnhancementRoll({...f.options,serverKey:new Uint8Array(31)}));
  await assert.rejects(createPrivateWeaponEnhancementRoll({...f.options,resolveAttempt:null}));
});
