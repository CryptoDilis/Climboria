import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Miniflare} from 'miniflare';
import {attachPrivateResourceClientTransport} from '../../game/multiplayer/private-resource-client-transport.mjs';
import {bindPrivateResourceControls} from '../../game/multiplayer/private-resource-client-controls.mjs';

const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const OTHER='00000000-0000-4000-8000-000000000000';
const HOST='https://game-resource-preview.climboria.fun',INTERNAL='https://resource-preview.internal';
const PROTOCOL='climboria-resource-preview-v1';
const config={site:'forest-log',spawn:{x:2,z:697},terraceSpawn:{x:552,z:322},
 gatherMs:200,regrowthTickMs:60000,items:{wood:{weightGrams:500,stackLimit:3},fiber:{weightGrams:500,stackLimit:3}}};
const dir=await mkdtemp(join(tmpdir(),'climboria-resource-preview-'));
let mf;const sockets=new Set(),clients=new Set();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function bounded(p,ms=10000){
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Resource local runtime timeout')),ms);
  Promise.resolve(p).then(v=>{clearTimeout(timer);resolve(v)},e=>{clearTimeout(timer);reject(e)});
 });
}
async function start(enabled='true',allowlist=A+','+B,fixture=config,persist=dir){
 mf=new Miniflare({modules:true,scriptPath:resolve('game/multiplayer/worker/resource-preview-worker.mjs'),
  compatibilityDate:'2026-08-06',durableObjects:{RESOURCE_PREVIEW_ROOMS:{className:'ResourcePreviewRoom',useSQLite:true}},
  durableObjectsPersist:persist,bindings:{RESOURCE_PREVIEW_ENABLED:enabled,RESOURCE_PREVIEW_ACCOUNT_ALLOWLIST:allowlist,
   RESOURCE_PREVIEW_CONFIGURATION:JSON.stringify(fixture),SUPABASE_PUBLISHABLE_KEY:'test-public-key-not-real'}});
 const ns=await mf.getDurableObjectNamespace('RESOURCE_PREVIEW_ROOMS');
 return ns.get(ns.idFromName('resource-preview-v1'));
}
async function stop(){
 for(const c of clients)c.close();clients.clear();
 for(const s of sockets){try{s.close(1000,'test-end')}catch{}}
 sockets.clear();if(mf){await mf.dispose();mf=null}
}
const privateFetch=(stub,path,opts)=>bounded(stub.fetch(INTERNAL+path,opts));
async function ticket(stub,userId){
 // Direct internal calls simulate already verified CI-only identities.
 assert.equal((await privateFetch(stub,'/_auth',{method:'POST'})).status,204);
 const r=await privateFetch(stub,'/_ticket',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({userId})});
 assert.equal(r.status,200);const data=await r.json();
 assert.equal(data.protocol,PROTOCOL);assert.equal(data.ttlSeconds,30);
 assert.match(data.ticket,/^[a-f0-9]{64}$/);return data.ticket;
}
const upgrade=token=>bounded(mf.dispatchFetch(HOST+'/ws',{headers:{Origin:HOST,Upgrade:'websocket','Sec-WebSocket-Protocol':PROTOCOL+',t-'+token}}));
async function connect(token,expectedX=2){
 const r=await upgrade(token);assert.equal(r.status,101);assert.ok(r.webSocket);
 const ws=r.webSocket;sockets.add(ws);
 let listener;
 const joinedPromise=new Promise((resolve,reject)=>{
  listener=e=>{try{const p=JSON.parse(e.data);if(p.type==='resource-joined')resolve(p);else reject(Error('Unexpected initial resource frame'))}catch(e){reject(e)}};
  ws.addEventListener('message',listener);
 });
 ws.accept();let joined;
 try{joined=await bounded(joinedPromise)}finally{ws.removeEventListener('message',listener)}
 assert.equal(joined.snapshot.position.x,expectedX);
 const client=attachPrivateResourceClientTransport(ws,joined);
 clients.add(client);return client;
}
async function command(p,label){
 const result=await bounded(p);assert.equal(result.ok,true,label+': '+result.reason);return result;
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
 assert.equal((await command(a.inspect(),'initial A')).backpack.occupied,0);
 assert.equal((await command(b.inspect(),'initial B')).backpack.occupied,0);
 assert.equal((await a.begin('plant')).reason,'invalid-site-action');
 let rendered;
 const controls=bindPrivateResourceControls({transport:a,render:view=>{rendered=view}});
 // Drive the same controller a browser host will use, through the actual
 // Workerd socket and server scheduler; never inject server ticks or awards.
 let began=false;
 const beginDeadline=Date.now()+5000;
 while(Date.now()<beginDeadline&&!began){
  assert.equal(await controls.frame(performance.now()),true);
  if(rendered.actions.includes('gather')){
   const result=await controls.begin('gather');
   began=result.ok===true;
   if(!began)assert.equal(result.reason,'resource-action-unavailable');
  }
  if(!began)await sleep(35);
 }
 assert.equal(began,true,'controller must enable and submit gather');
 assert.equal(rendered.inventory?.materials.wood??0,0,'queued or submitted intent cannot mint material');
 const end=Date.now()+5000;
 do{
  await sleep(35);
  assert.equal(await controls.frame(performance.now()),true);
 }while(Date.now()<end&&!(rendered.state?.completion?.ok&&rendered.inventory?.materials.wood===1));
 assert.equal(rendered.state.pendingAction,null);
 assert.deepEqual(rendered.state.completion,{ok:true,material:'wood'});
 assert.equal(rendered.inventory.materials.wood,1);
 assert.equal(rendered.inventory.woodReady,false);
 assert.deepEqual(rendered.actions,[]);
 const status=await command(a.status(),'status');
 assert.equal(status.pendingAction,null);
 assert.deepEqual(status.completion,{ok:true,material:'wood'});
 const owned=await command(a.inspect(),'settled A');
 assert.equal(owned.backpack.occupied,1);assert.equal(owned.backpack.stacks[0].quantity,1);
 assert.equal(owned.world.woodReady,false);
 assert.equal((await command(b.inspect(),'isolated B')).backpack.occupied,0);
 const removed=await ticket(stub,B);
 await stop();stub=await start('true',A+','+OTHER);
 assert.equal((await upgrade(removed)).status,403,'allowlist must recheck unused ticket');
 await stop();stub=await start();
 const again=await connect(await ticket(stub,A)),saved=await command(again.inspect(),'restored A');
 assert.equal(saved.backpack.occupied,1);assert.equal(saved.backpack.stacks[0].quantity,1);
 assert.equal(saved.world.woodReady,false,'node depletion persists with material');
 await stop();stub=await start('false');
 assert.equal((await mf.dispatchFetch(HOST+'/ws',{headers:{Origin:HOST,Upgrade:'websocket'}})).status,503);
 assert.equal((await privateFetch(stub,'/_auth',{method:'POST'})).status,503);
 await stop();
 // Separate SQLite fixture, so the forest's durable state and one-shot
 // operation budget cannot be reset or reused by the farm test.
 const farmDir=join(dir,'farm');await mkdir(farmDir);
 const farmConfig={...config,site:'farm-plot',regrowthTickMs:1000};
 stub=await start('true',A+','+B,farmConfig,farmDir);
 const farmer=await connect(await ticket(stub,A),552);
 const neighbor=await connect(await ticket(stub,B),552);
 async function finishAction(client,action,material){
  await command(client.begin(action),action);
  const deadline=Date.now()+6000;let observed;
  do{await sleep(120);observed=await command(client.status(),action+' status')}
  while(observed.pendingAction!==null&&Date.now()<deadline);
  assert.equal(observed.pendingAction,null);
  assert.deepEqual(observed.completion,{ok:true,material},action+' server completion');
 }
 await finishAction(farmer,'plant',null);
 let crop=await command(farmer.inspect(),'planted crop');
 assert.equal(crop.world.plot,'growing');assert.equal(crop.world.ownedByYou,true);
 const ripeDeadline=Date.now()+8000;
 while(crop.world.plot==='growing'&&Date.now()<ripeDeadline){
  await sleep(150);crop=await command(farmer.inspect(),'growth observation');
 }
 assert.equal(crop.world.plot,'ripe');
 const neighborView=await command(neighbor.inspect(),'neighbor crop');
 assert.equal(neighborView.world.ownedByYou,false);assert.equal(neighborView.backpack.occupied,0);
 await finishAction(farmer,'harvest','fiber');
 const harvest=await command(farmer.inspect(),'harvest settlement');
 assert.equal(harvest.world.plot,'empty');
 assert.equal(harvest.backpack.occupied,1);assert.equal(harvest.backpack.stacks[0].item,'fiber');
 assert.equal(harvest.backpack.stacks[0].quantity,1);
 assert.equal((await command(neighbor.inspect(),'neighbor after harvest')).backpack.occupied,0);
 await stop();stub=await start('true',A+','+B,farmConfig,farmDir);
 const restoredFarmer=await connect(await ticket(stub,A),552);
 const restoredHarvest=await command(restoredFarmer.inspect(),'restored fiber');
 assert.equal(restoredHarvest.backpack.stacks[0].item,'fiber');assert.equal(restoredHarvest.backpack.stacks[0].quantity,1);
 assert.equal(restoredHarvest.world.plot,'empty');
 console.log('PASS: actual isolated resource Worker, WebSocket admission, server gathering and timed farming, SQLite wood/fiber settlement, account isolation, restart and disabled gates');
}finally{await stop();await rm(dir,{recursive:true,force:true})}
