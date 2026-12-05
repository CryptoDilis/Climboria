import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Miniflare} from 'miniflare';
import {attachPrivateFishingClientTransport} from '../../game/multiplayer/private-fishing-client-transport.mjs';
import {bindPrivateFishingControls} from '../../game/multiplayer/private-fishing-client-controls.mjs';
import {authoredJarrellFreshwaterFishingSites} from '../../game/multiplayer/jarrell-terrain-reference.mjs';
import {createJarrellFreshwaterFishingContact} from '../../game/multiplayer/jarrell-freshwater-fishing-contact.mjs';

// CI-only verified identity fixtures, never real credentials or production data.
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const OTHER='00000000-0000-4000-8000-000000000000';
const HOST='https://game-fishing-preview.climboria.fun',INTERNAL='https://fishing-preview.internal';
const PROTOCOL='climboria-fishing-preview-v1',ROOM='jarrell-peak';
const limits=Object.fromEntries(['reed-carp','golden-trout','moonpool-koi','woodland-perch','silverfin','bluefin-tuna','mahi-mahi'].map(id=>[id,{weightGrams:500,stackLimit:3}]));
let config;
for(const {id} of authoredJarrellFreshwaterFishingSites()){
 const p=createJarrellFreshwaterFishingContact({siteId:id}),[site]=p.sites;
 for(let dx=-4;dx<=4&&!config;dx++)for(let dz=-4;dz<=4&&!config;dz++){
  const x=site.x+dx,z=site.z+dz,y=p.sampleWalkableGround(x,z,ROOM);
  if(Number.isFinite(y)&&p.verifyContact({x,y,z},site,ROOM))config={siteId:id,spawn:{x,z},limits};
 }
 if(config)break;
}
assert.ok(config,'CI requires a supported authored dry bank');
const dir=await mkdtemp(join(tmpdir(),'climboria-fishing-preview-'));
let mf;const sockets=new Set(),clients=new Set();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function bounded(p,ms=10000){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Fishing local runtime timeout')),ms);
  Promise.resolve(p).then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)});
 });
}
async function waitFor(predicate,ms=5000){
 const end=Date.now()+ms;
 while(!predicate()){if(Date.now()>=end)throw Error('Fishing reconciliation timeout');await sleep(20)}
}
async function start(enabled='true',allowlist=A+','+B){
 mf=new Miniflare({modules:true,scriptPath:resolve('game/multiplayer/worker/fishing-preview-worker.mjs'),
  compatibilityDate:'2026-08-06',durableObjects:{FISHING_PREVIEW_ROOMS:{className:'FishingPreviewRoom',useSQLite:true}},
  durableObjectsPersist:dir,bindings:{FISHING_PREVIEW_ENABLED:enabled,FISHING_PREVIEW_ACCOUNT_ALLOWLIST:allowlist,
   FISHING_PREVIEW_CONFIGURATION:JSON.stringify(config),SUPABASE_PUBLISHABLE_KEY:'test-public-key-not-real'}});
 const ns=await mf.getDurableObjectNamespace('FISHING_PREVIEW_ROOMS');
 return ns.get(ns.idFromName('fishing-preview-v1'));
}
async function stop(){
 for(const c of clients)c.close();clients.clear();
 for(const s of sockets){try{s.close(1000,'test-end')}catch{}}
 sockets.clear();
 if(mf){await mf.dispose();mf=null}
}
const privateFetch=(stub,path,opts)=>bounded(stub.fetch(INTERNAL+path,opts));
async function ticket(stub,userId){
 // Private calls stand in for already verified identity; no upstream token.
 assert.equal((await privateFetch(stub,'/_auth',{method:'POST'})).status,204);
 const r=await privateFetch(stub,'/_ticket',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId})});
 assert.equal(r.status,200);const data=await r.json();
 assert.equal(data.protocol,PROTOCOL);assert.equal(data.ttlSeconds,30);
 assert.match(data.ticket,/^[a-f0-9]{64}$/);return data.ticket;
}
const upgrade=token=>bounded(mf.dispatchFetch(HOST+'/ws',{headers:{Origin:HOST,Upgrade:'websocket','Sec-WebSocket-Protocol':PROTOCOL+',t-'+token}}));
async function connect(token){
 const r=await upgrade(token);assert.equal(r.status,101);assert.ok(r.webSocket);
 const ws=r.webSocket;sockets.add(ws);
 let listener;
 const joinedPromise=new Promise((resolve,reject)=>{
  listener=e=>{try{const p=JSON.parse(e.data);if(p.type==='fishing-joined')resolve(p);else reject(Error('Unexpected initial fishing frame'))}catch(e){reject(e)}};
  ws.addEventListener('message',listener);
 });
 ws.accept();
 let joined;try{joined=await bounded(joinedPromise)}finally{ws.removeEventListener('message',listener)}
 assert.equal(joined.site.id,config.siteId);
 assert.equal(joined.snapshot.roomId,ROOM);
 assert.ok(joined.expiresInMs>0&&joined.expiresInMs<=60000);
 const client=attachPrivateFishingClientTransport(ws,joined);
 clients.add(client);return {ws,joined,client};
}
async function command(client,name){
 assert.equal(client[name](),true,'command rejected: '+name);
 await waitFor(()=>client.read().pending===null||client.read().closed);
 const state=client.read();
 assert.equal(state.closed,false,'client closed: '+name);
 assert.equal(state.lastError,null,'server denied: '+name+' '+state.lastError);
 return state;
}
// Read-only position may be denied while a scheduler observation is stale.
// Retry only that explicit transient denial, never a movement or catch action.
async function position(client){
 const deadline=Date.now()+1500;
 for(;;){
  assert.equal(client.position(),true);
  await waitFor(()=>client.read().pending===null||client.read().closed);
  const state=client.read();assert.equal(state.closed,false);
  if(state.lastError===null){assert.ok(client.readPosition());return client.readPosition()}
  assert.equal(state.lastError,'fishing-position-unavailable');
  assert.equal(client.readPosition(),null,'denied position must not retain a visible projection');
  assert.ok(Date.now()<deadline,'no fresh position observation within bounded read window');
  await sleep(100);
 }
}
try{
 let stub=await start();
 assert.equal((await mf.dispatchFetch(HOST+'/ticket',{method:'POST'})).status,403);
 assert.equal((await mf.dispatchFetch(HOST+'/_ticket',{method:'POST',headers:{Origin:HOST}})).status,404);
 assert.equal((await mf.dispatchFetch(HOST+'/ticket',{method:'POST',headers:{Origin:HOST}})).status,401);
 assert.equal((await privateFetch(stub,'/_ticket',{method:'POST',body:JSON.stringify({userId:OTHER})})).status,403);
 const ta=await ticket(stub,A),a=await connect(ta);
 assert.equal((await upgrade(ta)).status,403,'consumed ticket must not reopen');
 const b=await connect(await ticket(stub,B));
 assert.notEqual(a.joined.id,b.joined.id);
 assert.equal((await command(b.client,'inspect')).inventory.occupied,0);
 let observedUnreconciled=false;
 const ui=bindPrivateFishingControls({transport:a.client,render(view){
  if(view.catchResult?.pending===false&&view.inventory===null)observedUnreconciled=true;
 }});
 async function drive(predicate,ms=6000){
  const deadline=Date.now()+ms;
  for(;;){
   assert.equal(ui.frame(performance.now()),true,'fishing controls closed');
   const view=ui.read();assert.equal(view.error,null,'fishing controls denied: '+view.error);
   if(predicate(view))return view;
   assert.ok(Date.now()<deadline,'fishing controls did not reach expected state');
   await sleep(20);
  }
 }
 const ready=await drive(v=>v.actions.includes('begin'));assert.equal(ready.inventory.occupied,0);
 assert.equal(ui.act('begin').queued,true);
 await drive(v=>v.phase==='waiting');
 // Observe actual server timer ticks; never synthesize a bite or retry a cast.
 await drive(v=>{assert.notEqual(v.phase,'idle','cast lost before bite');return v.actions.includes('reel')});
 assert.equal(ui.act('reel').queued,true);
 const owned=await drive(v=>v.catchResult?.pending===false&&v.inventory?.occupied===1);
 assert.equal(owned.catchResult.quantity,1);
 assert.equal(observedUnreconciled,true,'catch does not locally mint inventory');
 const fish=owned.catchResult.itemId;
 assert.equal(owned.inventory.fish[0].item,fish);assert.equal(owned.inventory.fish[0].quantity,1);
 // Owner-scoped server position is a separate serialized read; no client coordinate claim.
 assert.deepEqual((await position(a.client)).position,a.joined.snapshot.position);
 assert.deepEqual((await position(b.client)).position,b.joined.snapshot.position);
 ui.close();
 assert.equal((await command(b.client,'inspect')).inventory.occupied,0,'other account cannot inherit catch');
 const removed=await ticket(stub,B);
 await stop();stub=await start('true',A+','+OTHER);
 assert.equal((await upgrade(removed)).status,403,'allowlist must recheck unused ticket');
 await stop();stub=await start();
 const again=await connect(await ticket(stub,A));
 const saved=await command(again.client,'inspect');
 assert.equal(saved.inventory.fish[0].item,fish);
 assert.equal(saved.inventory.fish[0].quantity,1,'durable award survives restart without duplication');
 assert.equal((await command(again.client,'recover')).catchResult,null);
 await stop();stub=await start('false');
 assert.equal((await mf.dispatchFetch(HOST+'/ws',{headers:{Origin:HOST,Upgrade:'websocket'}})).status,503);
 assert.equal((await privateFetch(stub,'/_auth',{method:'POST'})).status,503);
 console.log('PASS: actual local fishing Worker upgrade, real timer bite, protected player controls, browser transport, SQLite inventory settlement, account isolation, restart, consumed tickets, allowlist and disabled gates');
}finally{await stop();await rm(dir,{recursive:true,force:true})}
