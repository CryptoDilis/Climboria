import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {Miniflare} from 'miniflare';

const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const ORIGIN='http://127.0.0.1:4178',INTERNAL='https://resource-preview.internal';
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px system-ui;margin:16px}button{min-width:90px;min-height:44px;margin:4px}dl{display:grid;grid-template-columns:100px 1fr;gap:4px}dd{margin:0}button:disabled{opacity:.5}</style>
<div id="scene"></div><main id="resource"></main>
<script src="/__ci/three.js"></script><script src="/__ci/GLTFLoader.js"></script>
<script type="module">
import {attachPrivateResourceClientTransport} from '/game/multiplayer/private-resource-client-transport.mjs';
import {mountPrivateResourcePanel} from '/game/multiplayer/private-resource-client-controls-panel.mjs';
import {createPrivateResourceCharacterProjection} from '/game/multiplayer/private-resource-client-controls-projection.mjs';
import {createPrivateResourceScenery} from '/game/multiplayer/private-resource-client-controls-scenery.mjs';
import {createPrivateResourceActivityAnimation} from '/game/multiplayer/private-resource-client-controls-animation.mjs';
const ticket=location.hash.slice(1);history.replaceState(null,'',location.pathname);
const T=window.THREE,scene=new T.Scene(),camera=new T.PerspectiveCamera(45,320/180,.1,100);
const renderer=new T.WebGLRenderer({antialias:false});renderer.setSize(160,90);renderer.domElement.style.width='320px';renderer.domElement.style.height='180px';
document.querySelector('#scene').append(renderer.domElement);
scene.add(new T.HemisphereLight(0xffffff,0x777777,1.5));
const gltf=await new T.GLTFLoader().loadAsync('/assets/characters/Climboria_Jarrell.glb');
const character=new T.Group();character.add(gltf.scene);
let meshes=0;character.traverse(o=>{if(o.isMesh)meshes++});
const height=new T.Box3().setFromObject(character).getSize(new T.Vector3()).y;
if(!Number.isFinite(height)||height<=0||!meshes)throw Error('Missing Jarrell geometry');
character.scale.setScalar(1.9/height);character.updateMatrixWorld(true);
const offset=-new T.Box3().setFromObject(character).min.y;scene.add(character);
const projection=createPrivateResourceCharacterProjection({root:character,footOffset:offset});
const scenery=createPrivateResourceScenery({T,scene});
const animation=createPrivateResourceActivityAnimation({T,root:gltf.scene});
const observedActivity=new Map();
const animatedBones=[];gltf.scene.traverse(b=>{if(b.isBone) animatedBones.push(b)});
const bindPose=animatedBones.map(b=>b.quaternion.clone());
let lastRendered='',lastScene='',lastDrawAt=-Infinity,lastObservedRevision=-1;
function renderView(view){
 projection.render(view);scenery.render(view);animation.frame(view,performance.now());
 const anim=animation.audit();
 if(anim.action&&anim.revision!==lastObservedRevision){
  lastObservedRevision=anim.revision;
  const changed=animatedBones.some((b,i)=>1-Math.abs(b.quaternion.dot(bindPose[i]))>1e-5);
  const previous=observedActivity.get(anim.action);
  observedActivity.set(anim.action,{clipName:anim.clipName,seconds:Math.max(previous?.seconds??0,anim.seconds),changed:changed||previous?.changed===true});
 }
 const visual=scenery.audit();
 const sceneKey=[character.visible,character.position.x,character.position.y,character.position.z,visual.visible,visual.resourceState,anim.action].join(',');
 const key=sceneKey+','+anim.revision;
 if(key===lastRendered)return;
 // Software WebGL shares the hosted runner with the authoritative DO.
 // Draw state changes immediately, but cap intermediate animated redraws.
 const at=performance.now();
 if(sceneKey===lastScene&&at-lastDrawAt<100)return;
 lastScene=sceneKey;lastDrawAt=at;lastRendered=key;
 if(character.visible){
  const p=character.position;camera.position.set(p.x+4,p.y+3,p.z+6);camera.lookAt(p.x,p.y-offset+.9,p.z);
 }
 renderer.render(scene,camera);
}
if(!/^[a-f0-9]{64}$/.test(ticket))throw Error('Missing private CI ticket');
const socket=new WebSocket('ws://'+location.host+'/ws',['climboria-resource-preview-v1','t-'+ticket]);
socket.addEventListener('message',function join(e){
 socket.removeEventListener('message',join);
 const packet=JSON.parse(e.data);
 const panel=mountPrivateResourcePanel({root:document.querySelector('#resource'),transport:attachPrivateResourceClientTransport(socket,packet),renderView});
 window.qa={read:panel.read,socketState:()=>socket.readyState,scenery:scenery.audit,animation:animation.audit,activity:()=>Object.fromEntries(observedActivity),geometry(){
  character.updateMatrixWorld(true);
  return {visible:character.visible,attached:character.parent===scene,meshes,triangles:renderer.info.render.triangles,
   x:character.position.x,z:character.position.z,ground:new T.Box3().setFromObject(character).min.y,state:panel.read().state};
 }};
});
</script>`;
const [CI_TRANSPORT,CI_CONTROLS,CI_PANEL,CI_PROJECTION,CI_SCENERY,CI_TERRAIN,CI_ANIMATION]=await Promise.all(
 ['private-resource-client-transport.mjs','private-resource-client-controls.mjs','private-resource-client-controls-panel.mjs','private-resource-client-controls-projection.mjs','private-resource-client-controls-scenery.mjs','jarrell-terrain-reference.mjs','private-resource-client-controls-animation.mjs']
 .map(name=>readFile(resolve('game/multiplayer',name),'utf8')));
const CI_ACTIVITY_CLIPS=await readFile(resolve('game/npc/npc-activity-clips.mjs'),'utf8');
let browser,mf;
async function start(site){
 const config={site,spawn:{x:2,z:697},terraceSpawn:{x:552,z:322},gatherMs:900,
  regrowthTickMs:site==='forest-log'?60000:1000,
  items:{wood:{weightGrams:500,stackLimit:3},fiber:{weightGrams:500,stackLimit:3}}};
 mf=new Miniflare({host:'127.0.0.1',port:4178,modules:true,modulesRoot:resolve('.'),
  scriptPath:resolve('.github/scripts/game-resource-preview-browser-worker.mjs'),compatibilityDate:'2026-08-06',
  bindings:{RESOURCE_BROWSER_CI:'true',RESOURCE_PREVIEW_ENABLED:'true',RESOURCE_PREVIEW_ACCOUNT_ALLOWLIST:A+','+B,
   RESOURCE_PREVIEW_CONFIGURATION:JSON.stringify(config),CI_PAGE:html,CI_TRANSPORT,CI_CONTROLS,CI_PANEL,CI_PROJECTION,CI_SCENERY,CI_TERRAIN,CI_ANIMATION,CI_ACTIVITY_CLIPS},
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
 for(const [url,path,type] of [['/__ci/three.js','node_modules/three/build/three.min.js','text/javascript'],
  ['/__ci/GLTFLoader.js','node_modules/three/examples/js/loaders/GLTFLoader.js','text/javascript'],
  ['/assets/characters/Climboria_Jarrell.glb','assets/characters/Climboria_Jarrell.glb','model/gltf-binary']])
  await context.route(ORIGIN+url,route=>route.fulfill({path:resolve(path),contentType:type}));
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(String(e.message).replace(/[a-f0-9]{64}/gi,'[redacted]').slice(0,250)));
 assert.equal((await page.goto(ORIGIN+'/__resource_browser_ci__#'+ticket)).status(),200);
 try{await page.waitForFunction(()=>!!window.qa&&!!qa.read().inventory,{},{timeout:25000})}
 catch(e){console.error('resource page errors',errors);throw e}
 const geometry=async()=>{
  const g=await page.evaluate(()=>qa.geometry());
  assert.ok(g.visible&&g.attached&&g.meshes>0&&g.triangles>0);
  assert.equal(g.x,g.state.position.x);assert.equal(g.z,g.state.position.z);
  assert.ok(Math.abs(g.ground-g.state.position.y)<.001);
 };
 await geometry();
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
 const activity=async(action,clip)=>{
  const result=await page.evaluate(action=>({observed:qa.activity()[action],current:qa.animation()}),action);
  assert.equal(result.observed?.clipName,clip,action+' must play its existing skeletal clip');
  assert.ok(result.observed.seconds>0,action+' must advance animation time');
  assert.equal(result.observed.changed,true,action+' must change actual GLB bone quaternions');
  assert.equal(result.current.action,null,action+' animation must stop after settlement');
 };
 const finish=async()=>{
  await action('leave');await expectText('status','Session closed');
  await page.waitForFunction(()=>qa.socketState()===WebSocket.CLOSED,{},{timeout:5000});
  const closed=await page.evaluate(()=>qa.geometry());assert.equal(closed.visible,false);assert.equal(closed.triangles,0);
  const ended=await page.evaluate(()=>qa.animation());assert.equal(ended.closed,true);assert.equal(ended.clipName,null);
  const visual=await page.evaluate(()=>qa.scenery());assert.equal(visual.closed,true);assert.equal(visual.attached,false);
  assert.ok(await control('gather').isDisabled());assert.ok(await control('harvest').isDisabled());
  assert.deepEqual(errors,[]);await context.close();
 };
 return {page,action,control,field,expectText,finish,geometry,activity,scenery:()=>page.evaluate(()=>qa.scenery())};
}
try{
 browser=await chromium.launch({headless:true,args:['--no-proxy-server','--enable-webgl','--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
 let stub=await start('forest-log');
 const desktop=await player(stub,A,false);
 await desktop.expectText('inventory','Wood: 0 · Fiber: 0');
 const forest=await desktop.scenery();assert.ok(forest.attached&&forest.visible&&forest.logVisible&&forest.terrainVertices>=169);
 assert.equal(forest.resourceState,'ready');
 await desktop.action('gather');
 await desktop.expectText('inventory','Wood: 1 · Fiber: 0');
 await desktop.expectText('world','Wood depleted');
 const depleted=await desktop.scenery();assert.equal(depleted.resourceState,'depleted');assert.equal(depleted.logVisible,true);
 await desktop.expectText('result','Received wood');
 await desktop.activity('gather','NPC_Gather');
 assert.ok(await desktop.control('gather').isDisabled());
 // Native keyboard movement, rendered only from server-confirmed position.
 await desktop.control('east').focus();
 await desktop.page.keyboard.down('ArrowRight');
 try{await desktop.page.waitForFunction(()=>qa.read().state?.position.x>2.1,{},{timeout:5000})}
 finally{await desktop.page.keyboard.up('ArrowRight')}
 await desktop.geometry();
 await desktop.finish();
 await mf.dispose();mf=null;

 stub=await start('farm-plot');
 const touch=await player(stub,B,true);
 await touch.expectText('inventory','Wood: 0 · Fiber: 0');
 await touch.expectText('world','Crop empty');
 assert.equal((await touch.scenery()).visiblePlants,0);
 assert.ok(await touch.control('harvest').isDisabled());
 await touch.action('plant');
 await touch.expectText('world','Crop growing');
 await touch.activity('plant','NPC_Farm');
 const growing=await touch.scenery();assert.ok(growing.attached&&growing.plotVisible&&growing.terrainVertices>=169);assert.equal(growing.visiblePlants,9);assert.equal(growing.resourceState,'growing');
 assert.ok(await touch.control('harvest').isDisabled());
 await touch.expectText('world','Crop ripe');
 const ripe=await touch.scenery();assert.equal(ripe.resourceState,'ripe');assert.equal(ripe.visiblePlants,9);
 await touch.action('harvest');
 await touch.expectText('inventory','Wood: 0 · Fiber: 1');
 await touch.expectText('world','Crop empty');
 await touch.expectText('result','Received fiber');
 await touch.activity('harvest','NPC_Farm');
 const harvested=await touch.scenery();assert.equal(harvested.resourceState,'empty');assert.equal(harvested.visiblePlants,0);
 assert.ok(await touch.control('harvest').isDisabled());
 assert.equal(await touch.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await touch.geometry();
 await touch.finish();
 console.log('PASS: native desktop keyboard and landscape touch resource panel, actual Jarrell GLB projection and authored resource scenery and server-confirmed skeletal activity, private DO WebSockets, server gathering, timed farming and authoritative backpack reconciliation');
}finally{if(browser)await browser.close();if(mf)await mf.dispose()}
