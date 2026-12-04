import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {Miniflare} from 'miniflare';
import {authoredJarrellFreshwaterFishingSites} from '../../game/multiplayer/jarrell-terrain-reference.mjs';
import {createJarrellFreshwaterFishingContact} from '../../game/multiplayer/jarrell-freshwater-fishing-contact.mjs';

const HOST='https://game-fishing-preview.climboria.fun',LOCAL='https://127.0.0.1:4179';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const limits=Object.fromEntries(['reed-carp','golden-trout','moonpool-koi','woodland-perch','silverfin','bluefin-tuna','mahi-mahi'].map(id=>[id,{weightGrams:500,stackLimit:3}]));
let config;
for(const {id} of authoredJarrellFreshwaterFishingSites()){
 const contact=createJarrellFreshwaterFishingContact({siteId:id}),[site]=contact.sites;
 for(let dx=-4;dx<=4&&!config;dx++)for(let dz=-4;dz<=4&&!config;dz++){
  const x=site.x+dx,z=site.z+dz,y=contact.sampleWalkableGround(x,z,'jarrell-peak');
  if(Number.isFinite(y)&&contact.verifyContact({x,y,z},site,'jarrell-peak'))config={siteId:id,spawn:{x,z},limits};
 }
 if(config)break;
}
assert.ok(config,'authored dry bank required');
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:12px;font:16px system-ui}button{min-height:44px;margin:4px;max-width:100%;white-space:normal}dl{display:grid;grid-template-columns:85px 1fr;gap:4px}dd{margin:0;overflow-wrap:anywhere}</style>
<main id="fishing"></main>
<script type="module">
import {openPrivateFishingPanel} from '/game/multiplayer/private-fishing-client-controls-entry.mjs';
const root=document.querySelector('#fishing'),abort=new AbortController();
window.startFixture=async token=>{
 const options={root,getAccessToken:()=>token,signal:abort.signal};
 const panel=await openPrivateFishingPanel(options);
 window.qa={read:panel.read,abort:()=>abort.abort(),async rejectDuplicate(){
  try{await openPrivateFishingPanel(options);return false}catch{return true}
 }};
 delete window.startFixture;
};
</script>`;
const assets={'/__fishing_browser_ci__':['text/html; charset=utf-8',html]};
for(const name of ['private-game-preview-admission.mjs','private-fishing-client-transport.mjs','private-fishing-client-controls.mjs',
 'private-fishing-client-controls-panel.mjs','private-fishing-client-controls-admission.mjs','private-fishing-client-controls-entry.mjs'])
 assets['/game/multiplayer/'+name]=['text/javascript',await readFile(resolve('game/multiplayer',name),'utf8')];
let browser,mf;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(id,mobile){
 const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',...(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:768}})});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===HOST?route.continue():route.abort());
  const page=await context.newPage(),errors=[],sockets=[];
  page.on('pageerror',e=>errors.push(String(e.message).replace(/[a-f0-9]{64}/gi,'[redacted]').slice(0,200)));
  page.on('websocket',socket=>{const record={url:socket.url(),closed:false};sockets.push(record);socket.on('close',()=>{record.closed=true})});
  const nav=await page.goto(HOST+'/__fishing_browser_ci__');assert.equal(nav.status(),200);
  const peer=await nav.serverAddr();assert.equal(peer?.ipAddress,'127.0.0.1');assert.equal(peer?.port,4179);
  await page.waitForFunction(()=>typeof window.startFixture==='function');
  assert.equal(await page.evaluate(()=>isSecureContext&&location.hash===''&&location.search===''),true);
  for(const token of ['fixture.guest','fixture.unlisted']){
   assert.equal(await page.evaluate(async token=>(await fetch('/ticket',{method:'POST',headers:{Authorization:'Bearer '+token}})).status,token),403);
  }
  const [admission]=await Promise.all([page.waitForResponse(r=>r.url()===HOST+'/ticket'&&r.request().method()==='POST'),
   page.evaluate(token=>window.startFixture(token),id===A?'fixture.registered.a':'fixture.registered.b')]);
  assert.equal(admission.status(),200);
  const addr=await admission.serverAddr();assert.equal(addr?.ipAddress,'127.0.0.1');assert.equal(addr?.port,4179);
  assert.equal(sockets.length,1);assert.equal(sockets[0].url,'wss://game-fishing-preview.climboria.fun/ws');
  assert.equal(await page.evaluate(()=>qa.rejectDuplicate()),true);
  const button=id=>page.locator('[data-fishing-control="'+id+'"]');
  const action=async id=>mobile?button(id).tap({timeout:8000}):button(id).click({timeout:8000});
  const field=(name,value)=>page.waitForFunction(({name,value})=>document.querySelector('[data-fishing-state="'+name+'"]').textContent===value,{name,value},{timeout:8000,polling:50});
  await field('inventory','No fish');await field('status','Ready to fish');
  assert.equal(await button('reel').isDisabled(),true);
  await action('begin');await field('status','Waiting for bite');
  assert.equal(await button('begin').isDisabled(),true);
  await field('status','Fish biting — reel in');
  await action('reel');
  await page.waitForFunction(()=>qa.read().catchResult?.pending===false&&qa.read().inventory?.fish.length===1,{},{timeout:8000,polling:50});
  const settled=await page.evaluate(()=>qa.read());
  assert.equal(settled.catchResult.quantity,1);
  assert.equal(settled.inventory.occupied,1);assert.equal(settled.inventory.fish[0].quantity,1);
  assert.equal(settled.catchResult.itemId,settled.inventory.fish[0].item);
  await field('inventory',settled.catchResult.itemId+' × 1');
  await field('result','Received '+settled.catchResult.itemId);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(mobile)await page.evaluate(()=>qa.abort());else await action('leave');
  await field('status','Session closed');
  const deadline=Date.now()+5000;
  while(!sockets[0].closed&&Date.now()<deadline)await sleep(25);
  assert.equal(sockets[0].closed,true);
  for(const name of ['begin','reel','recover','leave'])assert.equal(await button(name).isDisabled(),true);
  assert.deepEqual(errors,[]);
 }finally{await context.close()}
}
try{
 mf=new Miniflare({host:'127.0.0.1',port:4179,https:true,modules:true,modulesRoot:resolve('.'),
  scriptPath:resolve('.github/scripts/game-fishing-preview-browser-worker.mjs'),compatibilityDate:'2026-08-06',
  bindings:{FISHING_BROWSER_CI:'true',FISHING_PREVIEW_ENABLED:'true',FISHING_PREVIEW_ACCOUNT_ALLOWLIST:A+','+B,
   FISHING_PREVIEW_CONFIGURATION:JSON.stringify(config),SUPABASE_PUBLISHABLE_KEY:'fixture-key-1234567890',CI_ASSETS:JSON.stringify(assets)},
  durableObjects:{FISHING_PREVIEW_ROOMS:{className:'FishingPreviewRoom',useSQLite:true}}});
 assert.equal((await mf.ready).origin,LOCAL);
 assert.equal((await mf.dispatchFetch(HOST+'/_ticket',{method:'POST'})).status,404);
 browser=await chromium.launch({headless:true,args:['--no-proxy-server','--host-resolver-rules=MAP game-fishing-preview.climboria.fun 127.0.0.1:4179, MAP * ~NOTFOUND']});
 await run(A,false);await run(B,true);
 console.log('PASS: native desktop and portrait-touch fishing controls through real loopback HTTPS/WSS Worker, server bite and reel, separate owned inventory, guest/unlisted denial and leave/abort cleanup');
}finally{if(browser)await browser.close();if(mf)await mf.dispose()}
