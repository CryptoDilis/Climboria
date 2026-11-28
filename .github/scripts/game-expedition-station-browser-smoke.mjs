import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { Miniflare } from 'miniflare';

const origin = 'http://127.0.0.1:4176';
const A = 'f3ead054-abb4-47ba-b311-5aa7fe483f10';
const B = '2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<button id="approach">Walk to hearth</button><button id="place">Place campfire</button>
<button id="ignite">Ignite campfire</button><section id="craft"></section>
<script type="module">
import { createPrivateCraftingPanel } from '/crafting-panel.mjs';
const ticket = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
let joined = false, pending = null, sequence = 0;
const socket = new WebSocket('ws://' + location.host + '/ws', ['climboria-expedition-qa-v1', 't-' + ticket]);
function send(command) {
 if (pending || !joined || socket.readyState !== WebSocket.OPEN) throw Error('Station unavailable');
 return new Promise((resolve, reject) => {
  pending = {resolve,reject};
  socket.send(JSON.stringify(command));
 });
}
const panel = createPrivateCraftingPanel({
 container:document.querySelector('#craft'),
 getScope:()=>joined?'socket-session':null,
 readSnapshot:()=>send({type:'stock'}),
 submitCraft:({item,revision})=>item==='cooked-fish'?send({type:'cook',revision}):{ok:false},
});
socket.addEventListener('message', async event => {
 const value = JSON.parse(event.data);
 if (value.type === 'joined') {
  joined = true;
  await panel.refresh();
  window.stationQA = {send,close:()=>socket.close(),last:null};
 } else if (pending) {
  const reply = pending;
  pending = null;
  reply.resolve(value);
 }
});
socket.addEventListener('close', () => {
 joined = false;
 pending?.reject(Error('Station closed'));
 pending = null;
 panel.clear();
});
document.querySelector('#approach').onclick=async()=>window.stationQA.last=await send({type:'input',x:1,z:0,sequence:sequence++,sprint:false});
document.querySelector('#place').onclick=async()=>window.stationQA.last=await send({type:'place',revision:0});
document.querySelector('#ignite').onclick=async()=>window.stationQA.last=await send({type:'ignite',revision:1});
</script>`;
const panel = await readFile(resolve('game/multiplayer/private-crafting-panel.mjs'), 'utf8');
const mf = new Miniflare({
  host: '127.0.0.1', port: 4176, modules: true, modulesRoot: resolve('.'),
  scriptPath: resolve('.github/scripts/game-expedition-station-browser-worker.mjs'),
  compatibilityDate: '2026-08-06',
  durableObjects: { ROOM: { className: 'ExpeditionBrowserRoom', useSQLite: true } },
  bindings: { FIXTURE_ENABLED: 'true', FIXTURE_ORIGIN: origin,
    FIXTURE_ACCOUNT_A: A, FIXTURE_ACCOUNT_B: B, FIXTURE_PAGE: html, FIXTURE_PANEL: panel },
});
let browser;
try {
  await mf.ready;
  const space = await mf.getDurableObjectNamespace('ROOM');
  const room = space.get(space.idFromName('expedition-browser-qa'));
  async function internal(path, body) {
    const response = await room.fetch('https://private.internal/internal-' + path, { method: 'POST', body });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.ok, true, path);
    return result;
  }
  const headers = { Origin: origin, Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'climboria-expedition-qa-v1,t-' + '0'.repeat(64) };
  assert.equal((await mf.dispatchFetch(origin + '/ws', { headers })).status, 401);
  assert.equal((await mf.dispatchFetch(origin + '/ws', { headers: { ...headers, Origin: 'https://wrong.invalid' } })).status, 404);
  assert.equal((await mf.dispatchFetch(origin + '/internal-ticket', { method: 'POST' })).status, 404);
  const stock = { fiber: 0, wood: 4, 'raw-fish': 3, 'repair-kit': 0, 'cooked-fish': 0 };
  for (const account of [A, B]) await internal('stock', JSON.stringify({ account, stock }));
  browser = await chromium.launch({
    headless: true, executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--no-proxy-server'],
  });
  async function player(account, mobile = false) {
    const { ticket } = await internal('ticket', account);
    const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/station-qa#' + ticket);
    await page.waitForFunction(() => !!window.stationQA, null, { timeout: 10000 });
    return {
      page, context, errors,
      press: locator => mobile ? locator.tap() : locator.click(),
      send: value => page.evaluate(value => window.stationQA.send(value), value),
      read: item => page.locator('.crafting-stock-row').filter({ hasText: item }).locator('dd').textContent(),
    };
  }
  const a = await player(A), b = await player(B, true);
  assert.equal((await a.send({ type: 'stock', accountId: B })).reason, 'invalid-station-packet');
  await a.press(a.page.locator('#place'));
  await a.page.waitForFunction(() => stationQA.last?.reason === 'campsite-placement-denied');
  for (let step = 0; step < 4; step++) {
    await a.page.evaluate(() => stationQA.last = null);
    await a.press(a.page.locator('#approach'));
    await a.page.waitForFunction(() => stationQA.last?.ok === true);
    await internal('tick');
  }
  await a.page.evaluate(() => stationQA.last = null);
  await a.press(a.page.locator('#place'));
  await a.page.waitForFunction(() => stationQA.last?.ok === true);
  await a.press(a.page.getByRole('button', { name: 'Craft Cooked fish' }));
  await a.page.getByText('Action denied. Inventory refreshed.').waitFor();
  assert.equal(await a.read('Wood'), '4');
  await a.page.evaluate(() => stationQA.last = null);
  await a.press(a.page.locator('#ignite'));
  await a.page.waitForFunction(() => stationQA.last?.ok === true);
  await a.press(a.page.getByRole('button', { name: 'Craft Cooked fish' }));
  await a.page.getByText('Action recorded.').waitFor();
  assert.equal(await a.read('Cooked fish'), '1');
  assert.equal(await a.read('Wood'), '3');
  await b.press(b.page.getByRole('button', { name: 'Craft Cooked fish' }));
  await b.page.getByText('Action denied. Inventory refreshed.').waitFor();
  assert.equal(await b.read('Cooked fish'), '0');
  assert.equal(await b.read('Wood'), '4');
  assert.equal((await a.send({ type: 'cook', revision: 0 })).reason, 'crafting-revision-changed');
  await a.page.evaluate(() => stationQA.close());
  await a.page.getByText('Crafting unavailable.').waitFor();
  assert.deepEqual([...a.errors, ...b.errors], []);
  console.log('PASS: native desktop and touch station sockets, grounded camp actions, actual crafting panel, SQLite stock isolation and stale intent denial');
} finally {
  await browser?.close();
  await mf.dispose();
}
