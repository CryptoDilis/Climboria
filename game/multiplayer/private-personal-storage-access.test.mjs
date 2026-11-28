import assert from 'node:assert/strict';
import test from 'node:test';
import { createPrivatePersonalStorageAccess } from './private-personal-storage-access.mjs';

const roomId = 'preview-personal-storage-fixture';
const sessionId = 'session_storage_owner';
const accountId = 'account_storage_owner';
const intent = { id: 'vault_deposit_intent', stackId: 'stack_storage_sample',
  entry: 'player-profile', from: 'backpack', revision: 3 };

function fixture() {
  let timestamp = 70_000;
  const actor = { roomId, sessionId, accountId, registered: true, actorType: 'player',
    alive: true, outOfCombat: true, safeMovement: true, insideSanctuary: false,
    activityRevision: 1, lastCombatAtMs: 10_001, observedAtMs: timestamp };
  const make = () => createPrivatePersonalStorageAccess({
    roomId, clock: () => timestamp, resolveActor: () => actor,
  });
  const advance = delta => { timestamp += delta; actor.observedAtMs = timestamp; };
  return { access: make(), make, actor, advance };
}

test('remote proof waits through both quiet time and the entire stationary channel', () => {
  const { access, advance } = fixture();
  assert.equal(access.begin(sessionId, intent).reason, 'storage-channel-denied');
  advance(1);
  assert.equal(access.begin(sessionId, intent).availableAtMs, 80_001);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
  advance(9_999);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
  advance(1);
  const proof = access.resolveTransfer(sessionId, intent.id, roomId);
  assert.deepEqual([proof.accountId, proof.revision, proof.remoteChannelComplete], [accountId, 3, true]);
  assert.equal(access.resolveTransfer(sessionId, 'wrong_storage_intent', roomId), null);
  advance(2_000);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
});

test('movement, attack or damage revision invalidates the channel even after returning to a location', () => {
  const { access, actor, advance } = fixture();
  advance(1);
  assert.equal(access.begin(sessionId, intent).ok, true);
  advance(5_000);
  actor.activityRevision++;
  advance(5_000);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
  assert.equal(access.begin(sessionId, intent).ok, true);
  actor.outOfCombat = false;
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
  actor.outOfCombat = true;
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
});

test('Sanctuary needs confirmed location, and disconnect or clock rollback revokes outstanding proofs', () => {
  const { access, actor, make, advance } = fixture();
  const sanctuary = { ...intent, entry: 'sanctuary' };
  assert.equal(access.begin(sessionId, sanctuary).reason, 'storage-channel-denied');
  actor.insideSanctuary = true;
  assert.equal(access.begin(sessionId, sanctuary).ok, true);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId).insideSanctuary, true);
  assert.equal(make().resolveTransfer(sessionId, intent.id, roomId), null);
  assert.equal(access.invalidate(sessionId), true);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
  advance(1);
  assert.equal(access.begin(sessionId, sanctuary).ok, true);
  advance(-1);
  assert.equal(access.resolveTransfer(sessionId, intent.id, roomId), null);
  assert.equal(access.begin(sessionId, sanctuary).reason, 'storage-channel-clock-unavailable');
});
