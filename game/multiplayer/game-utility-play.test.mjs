import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('reading an active cloud failure clears unread until a new failure transition', () => {
  const source = readFileSync(new URL('../play.html', import.meta.url), 'utf8');
  const start = source.indexOf('const notificationState=');
  const end = source.indexOf('const saveObserver=', start);
  assert.ok(start >= 0 && end > start);
  const status = { dataset: { state: 'error' }, textContent: 'Cloud save failed' };
  const badge = { hidden: true };
  const button = { textContent: 'Notifications' };
  const nodes = {
    'climboria-cloud-save-status': status,
    'game-utility-unread': badge,
    'game-notifications-button': button,
  };
  const { readSaveNotice, notificationState } = runInNewContext(
    source.slice(start, end) + '\n({readSaveNotice,notificationState})',
    { document: { getElementById: id => nodes[id] } },
  );
  readSaveNotice();
  assert.equal(badge.hidden, false);
  assert.equal(button.textContent, 'Notifications •');
  badge.hidden = true;
  readSaveNotice();
  assert.equal(badge.hidden, true);
  status.dataset.state = 'synced';
  readSaveNotice();
  assert.equal(badge.hidden, true);
  assert.equal(notificationState.text, 'Cloud save failed');
  status.dataset.state = 'error';
  readSaveNotice();
  assert.equal(badge.hidden, false);
});
