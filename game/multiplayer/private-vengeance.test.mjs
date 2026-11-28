import assert from 'node:assert/strict';
import test from 'node:test';
import { createPrivateVengeance } from './private-vengeance.mjs';

const roomId = 'preview-vengeance-fixture';
const A = 'account_player_alpha', B = 'account_player_bravo', targetId = 'account_player_enemy';
const session = 'session_player_alpha', other = 'session_player_bravo';

function fixture() {
  let rows = new Map([['solo stones', 2], ['pact stones', 1]]), queue = Promise.resolve();
  let party = false, consenting = true, failEffect = false;
  const target = { accountId: targetId, roomId, online: true, alive: true, registered: true,
    revision: 1, position: {x:100,y:0,z:0} };
  const defeated = new Map();
  const storage = { transaction(callback) {
    const run = queue.then(async () => {
      const staged = structuredClone(rows);
      const result = await callback({
        get: key => structuredClone(staged.get(key)),
        put: (key, value) => staged.set(key, structuredClone(value)),
      });
      rows = staged;
      return result;
    });
    queue = run.catch(() => {});
    return run;
  } };
  function member(accountId, consented) {
    return { roomId, accountId, alive:true, online:true, registered:true, consented, revision:3 };
  }
  const make = () => createPrivateVengeance({
    roomId, storage,
    resolveViewer: sessionId => ({ roomId, sessionId, registered:true, actorType:'player',
      accountId: sessionId === session ? A : sessionId === other ? B : null }),
    resolveDefeat: id => defeated.get(id),
    resolveActivation: (sessionId, orderId) => ({ roomId, sessionId, orderId, initiatorAccountId:A,
      stone: party ? 'vengeance-pact-stone' : 'vengeance-stone', target,
      members: party ? [member(A,true),member(B,consenting)] : [member(A,true)] }),
    landingCandidates: point => [4,.2,2,1].map(offset => ({x:point.x+offset,y:point.y,z:point.z})),
    landingClear: (_, point, at) => point.x-at.x > .5,
    async applyActivation(tx, effect) {
      const key = effect.stone === 'vengeance-stone' ? 'solo stones' : 'pact stones';
      const stock = await tx.get(key);
      if (!stock) return false;
      await tx.put(key, stock - 1);
      for (const assignee of effect.plan) {
        await tx.put(assignee.accountId + ':position', assignee.position);
        if (failEffect) return false;
      }
      return true;
    },
  });
  function defeat(id, victimAccountId) {
    defeated.set(id, {roomId,eventId:id,victimAccountId,killerAccountId:targetId,
      verified:true,victimRegistered:true,killerRegistered:true});
  }
  return { make, defeat, target, read:key => rows.get(key),
    party: enabled => { party = enabled; }, consent: value => { consenting = value; },
    fail: value => { failEffect = value; } };
}

test('revenge history is durable, owner-scoped and survives repeated solo use', async () => {
  const f = fixture(), service = f.make();
  const event = 'verified_combat_defeat', first = 'authorized_vengeance_1', second = 'authorized_vengeance_2';
  assert.equal((await service.activate(session,first,targetId)).reason,'vengeance-ineligible');
  f.defeat(event,A);
  assert.equal((await service.recordDefeat(event)).ok,true);
  assert.equal((await f.make().recordDefeat(event)).reason,'vengeance-defeat-replay');
  assert.deepEqual(await f.make().hasHistory(other,targetId),{ok:true,eligible:false});
  assert.deepEqual(await f.make().activate(session,first,targetId),{ok:true,moved:1});
  assert.deepEqual(f.read(A+':position'),{x:101,y:0,z:0});
  assert.equal((await f.make().activate(session,first,targetId)).reason,'vengeance-replay');
  f.target.revision++;
  f.target.position.x = 110;
  assert.equal((await service.activate(session,second,targetId)).ok,true);
  assert.deepEqual(f.read(A+':position'),{x:111,y:0,z:0});
  assert.deepEqual(await service.hasHistory(session,targetId),{ok:true,eligible:true});
  assert.equal(f.read('solo stones'),0);
});

test('Sanctuary, offline and dead targets cost nothing', async () => {
  const f = fixture(), service = f.make(), order = 'unavailable_target_order';
  f.defeat('verified_combat_defeat',A);
  await service.recordDefeat('verified_combat_defeat');
  f.target.position = {x:0,y:0,z:-30};
  assert.equal((await service.activate(session,order,targetId)).ok,false);
  f.target.position.x = 100;
  f.target.online = false;
  assert.equal((await service.activate(session,order,targetId)).ok,false);
  f.target.online = true;
  f.target.alive = false;
  assert.equal((await service.activate(session,order,targetId)).ok,false);
  assert.equal(f.read('solo stones'),2);
});

test('party consent and atomic effects prevent partial execution and stone loss', async () => {
  const f = fixture(), service = f.make(), order = 'authorized_pact_order';
  f.party(true);
  f.defeat('verified_party_alpha',A);
  f.defeat('verified_party_bravo',B);
  await service.recordDefeat('verified_party_alpha');
  await service.recordDefeat('verified_party_bravo');
  f.consent(false);
  assert.equal((await service.activate(session,order,targetId)).reason,'vengeance-target-or-party-unavailable');
  f.consent(true);
  f.fail(true);
  assert.equal((await service.activate(session,order,targetId)).reason,'vengeance-effect-denied');
  assert.equal(f.read('pact stones'),1);
  assert.equal(f.read(A+':position'),undefined);
  assert.equal(f.read(B+':position'),undefined);
  f.fail(false);
  assert.deepEqual(await service.activate(session,order,targetId),{ok:true,moved:2});
  assert.equal(f.read('pact stones'),0);
  assert.deepEqual(f.read(A+':position'),{x:101,y:0,z:0});
  assert.deepEqual(f.read(B+':position'),{x:102,y:0,z:0});
});
