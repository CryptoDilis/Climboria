import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {Miniflare} from 'miniflare';

const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const ORIGIN='http://127.0.0.1:4178',INTERNAL='https://resource-preview.internal';
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px system-ui;margin:16px}button{min-width:90px;min-height:44px;margin:4px}dl{display:grid;grid-template-columns:100px 1fr;gap:4px}dd{margin:0}button:disabled{opacity:.5}</style>
<main id="resource"></main>
<script type="module">
import {attachPrivateResourceClientTransport} from '/game/multiplayer/private-resource-client-transport.mjs';
import {mountPrivateResourcePanel} from '/game/multiplayer/private-resource-client-controls-panel.mjs';
const ticket=location.hash.slice(1);history.replaceState(null,'',location.pathname);
if(!/^[a-f0-9]{64}$/.test(ticket))throw Error('Missing private CI ticket');
const socket=new WebSocket('ws://'+location.host+'/ws',['climboria-resource-preview-v1','t-'+ticket]);
socket.addEventListener('message',function join(e){
 socket.removeEventListener('message',join);
 const packet=JSON.parse(e.data);
 const panel=mountPrivateResourcePanel({root:document.querySelector('#resource'),transport:attachPrivateResourceClientTransport(socket,packet)});
 window.qa={read:panel.read,socketState:()=>socket.readyState};
});
</script>`;
const [CI_TRANSPORT,CI_CONTROLS,CI_PANEL]=await Promise.all(
 ['private-resource-client-transport.mjs','private-resource-client-controls.mjs','private-resource-client-controls-panel.mjs']
 .map(name=>readFile(resolve('game/multiplayer',name),'utf8')));
let browser,mf;
async function start(site){
 const config={site,spawn:{x:2,z:697},terraceSpawn:{x:552,z:322},gatherMs:200,
  regrowthTickMs:site==='forest-log'?60000:1000,
  items:{wood:{weightGrams:500,stackLimit:3},fiber:{weightGrams:500,stackLimit:3}}};
 mf=new Miniflare({host:'127.0.0.1',port:4178,modules:true,modulesRoot:resolve('.'),
  scriptPath:resolve('.github/scripts/game-resource-preview-browser-worker.mjs'),compatibilityDate:'2026-08-06',
  bindings:{RESOURCE_BROWSER_CI:'true',RESOURCE_PREVIEW_ENABLED:'true',RESOURCE_PREVIEW_ACCOUNT_ALLOWLIST:A+','+B,
   RESOURCE_PREVIEW_CONFIGURATION:JSON.stringify(config),CI_PAGE:html,CI_TRANSPORT,CI_CONTROLS,CI_PANEL},
  durableObjects:{RESOURCE_PREVIEW_ROOMS:{className:'ResourcePreviewRoom',useSQLite:true}}});
 assert.equal((await mf.ready).origin,ORIGIN);
 assert.equal((await mf.dispatchFetch(ORIGIN+'/_ticket',{method:'POST'})).status,404);
 const ns=await mf.getDurableObjectNamespace('RESOURCE_PREVIEW_ROOMS');
 return ns.get(ns.idFromName('resource-preview-v1'));
}
async function player(stub,id,mobile){
 assert.equal((await stub.fetch(INTERNAL+'/_auth',{method:'POST'})).status,204);
 const r=await stub.fetch(INTERNAL+'/_ticket',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId:id})});
 assert.equal(r.status,200);const {ticket}=await r.json();assert.match(ticket,/^[a-f0-9]{64}$/);
 const context=await browser.newContext(mobile?{viewport:{width:844,height:390},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:768}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e.message).replace(/[a-f0-9]{64}/gi,'[redacted]').slice(0,250)));
 assert.equal((await page.goto(ORIGIN+'/__resource_browser_ci__#'+ticket)).status(),200);
 try{await page.waitForFunction(()=>!!window.qa&&!!qa.read().inventory,{},{timeout:8000})}
 catch(e){console.error('resource page errors',errors);throw e}
 const control=id=>page.locator('[data-resource-control="'+id+'"]');
 const field=id=>page.locator('[data-resource-state="'+id+'"]');
 const action=async id=>{
  // Playwright waits until the rendered, rate-ready native button is enabled.
  const b=control(id);
  if(mobile)await b.tap({timeout:8000});else await b.click({timeout:8000});
 };
 const expectText=async(id,value)=>{
  try{await page.waitForFunction(({id,value})=>document.querySelector('[data-resource-state="'+id+'"]').textContent===value,{id,value},{timeout:10000})}
  catch(error){
   const evidence=await page.evaluate(()=>({view:window.qa?.read(),fields:Object.fromEntries([...document.querySelectorAll('[data-resource-state]')].map(e=>[e.dataset.resourceState,e.textContent]))})).catch(()=>null);
   console.error('Resource browser assertion failed',JSON.stringify({field:id,expected:value,evidence,errors}));
   throw error;
  }
 };
 const finish=async()=>{
  await action('leave');await expectText('status','Session closed');
  await page.waitForFunction(()=>qa.socketState()===WebSocket.CLOSED,{},{timeout:5000});
  assert.ok(await control('gather').isDisabled());assert.ok(await control('harvest').isDisabled());
  assert.deepEqual(errors,[]);await context.close();
 };
 return {page,action,control,field,expectText,finish};
}
try{
 browser=await chromium.launch({headless:true,args:['--no-proxy-server']});
 let stub=await start('forest-log');
 const desktop=await player(stub,A,false);
 await desktop.expectText('inventory','Wood: 0 · Fiber: 0');
 await desktop.action('gather');
 await desktop.expectText('inventory','Wood: 1 · Fiber: 0');
 await desktop.expectText('world','Wood depleted');
 await desktop.expectText('result','Received wood');
 assert.ok(await desktop.control('gather').isDisabled());
 // Native keyboard movement, rendered only from server-confirmed position.
 await desktop.control('east').focus();
 await desktop.page.keyboard.down('ArrowRight');
 try{await desktop.page.waitForFunction(()=>qa.read().state?.position.x>2.1,{},{timeout:5000})}
 finally{await desktop.page.keyboard.up('ArrowRight')}
 await desktop.finish();
 await mf.dispose();mf=null;

 stub=await start('farm-plot');
 const touch=await player(stub,B,true);
 await touch.expectText('inventory','Wood: 0 · Fiber: 0');
 await touch.expectText('world','Crop empty');
 assert.ok(await touch.control('harvest').isDisabled());
 await touch.action('plant');
 await touch.expectText('world','Crop growing');
 assert.ok(await touch.control('harvest').isDisabled());
 await touch.expectText('world','Crop ripe');
 await touch.action('harvest');
 await touch.expectText('inventory','Wood: 0 · Fiber: 1');
 await touch.expectText('world','Crop empty');
 await touch.expectText('result','Received fiber');
 assert.ok(await touch.control('harvest').isDisabled());
 assert.equal(await touch.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await touch.finish();
 console.log('PASS: native desktop keyboard and landscape touch resource panel, actual private DO WebSockets, server gathering, timed farming and authoritative backpack reconciliation');
}finally{if(browser)await browser.close();if(mf)await mf.dispose()}
