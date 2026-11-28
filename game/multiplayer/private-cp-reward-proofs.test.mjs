import assert from 'node:assert/strict';
import test from 'node:test';
import { CP_MAX, createPrivateCpEconomy } from './private-cp-economy.mjs';
import { createPrivateCpRewardProofs } from './private-cp-reward-proofs.mjs';

const roomId = 'preview-cp-economy-fixture';
const accountId = 'account_player_alpha';
const session = 'session_player_alpha';
const reconnect = 'session_alpha_reconnected';
const completionId = 'verified_boss_completion';

function fixture() {
  const fact = { roomId, accountId, sessionId: session, completionId,
    activity: 'worldBoss', actorType: 'player', registered: true, verified: true, committed: true, eligible: true };
  const options = { roomId, serverKey: new Uint8Array(32).fill(7),
    resolveCompletion: (s, id) => fact.sessionId === s && fact.completionId === id ? fact : null };
  return { fact, make: () => createPrivateCpRewardProofs(options), options };
}

test('actual HMAC rolls are stable across a restart and reconnect for one committed event', async () => {
  const f = fixture();
  const adapters = await f.make();
  assert.equal(await adapters.prepare(session, completionId), true);
  const proof = adapters.resolveEarn(session, completionId, roomId);
  for (const key of ['chanceRoll','amountRoll']) assert.ok(proof[key] >=0 && proof[key] < 10_000);
  assert.equal(adapters.resolveEarn(session, completionId, 'other-room'), null);
  f.fact.sessionId = reconnect;
  const fresh = await f.make();
  assert.equal(await fresh.prepare(reconnect, completionId), true);
  const next = fresh.resolveEarn(reconnect, completionId, roomId);
  assert.equal(next.chanceRoll, proof.chanceRoll);
  assert.equal(next.amountRoll, proof.amountRoll);
  assert.equal(adapters.resolveEarn(session, completionId, roomId), null);
});

test('only eligible committed human results become proofs and the CP ledger consumes the event once', async () => {
  const f = fixture(), proofs = await f.make();
  f.fact.actorType = 'npc';
  assert.equal(await proofs.prepare(session, completionId),false);
  f.fact.actorType = 'player';
  f.fact.committed = false;
  assert.equal(await proofs.prepare(session, completionId),false);
  f.fact.committed = true;
  assert.equal(await proofs.prepare(session, completionId),true);
  f.fact.eligible = false;
  assert.equal(proofs.resolveEarn(session, completionId,roomId),null);
  f.fact.eligible = true;
  let records = new Map();
  const storage = { async transaction(fn) {
    const staged = new Map(records);
    const result = await fn({ get: key => staged.get(key), put: (key, value) => staged.set(key, value) });
    records = staged;
    return result;
  } };
  const make = resolveEarn => createPrivateCpEconomy({ roomId, storage, resolveEarn, resolveSpend: () => null,
    resolveInitialization: () => true, resolveOwner: s => ({ roomId, sessionId: s, accountId, registered: true, actorType: 'player' }) });
  const ledger = make(proofs.resolveEarn);
  await ledger.initialize('initialize_once_only');
  const earned = await ledger.earn(session, completionId);
  assert.equal(earned.ok,true);
  assert.ok(earned.balance >= 10 && earned.balance <= 50);
  const fresh = await f.make();
  assert.equal(await fresh.prepare(session, completionId),true);
  assert.equal((await make(fresh.resolveEarn).earn(session, completionId)).reason,'cp-replay');
  assert.equal((await ledger.supply()).unmined + earned.balance,CP_MAX);
});
