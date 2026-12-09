import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {Miniflare} from 'miniflare';
import {authoredJarrellFreshwaterFishingSites} from '../../game/multiplayer/jarrell-terrain-reference.mjs';
import {selectPrivateFishingFloat} from '../../game/multiplayer/private-fishing-line-visual.mjs';
import {createJarrellFreshwaterFishingContact} from '../../game/multiplayer/jarrell-freshwater-fishing-contact.mjs';

const HOST='https://game-fishing-preview.climboria.fun',LOCAL='https://127.0.0.1:4179';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const limits=Object.fromEntries(['reed-carp','golden-trout','moonpool-koi','woodland-perch','silverfin','bluefin-tuna','mahi-mahi'].map(id=>[id,{weightGrams:500,stackLimit:3}]));
let config,stepDirection;
for(const {id} of authoredJarrellFreshwaterFishingSites()){
 const contact=createJarrellFreshwaterFishingContact({siteId:id}),[site]=contact.sites;
 if(!selectPrivateFishingFloat(site))continue;
 for(let dx=-4;dx<=4&&!config;dx++)for(let dz=-4;dz<=4&&!config;dz++){
  const x=site.x+dx,z=site.z+dz,y=contact.sampleWalkableGround(x,z,'jarrell-peak');
  if(!Number.isFinite(y)||!contact.verifyContact({x,y,z},site,'jarrell-peak'))continue;
  for(const [key,axis,ux,uz] of [['ArrowUp','north',0,-1],['ArrowDown','south',0,1],['ArrowLeft','west',-1,0],['ArrowRight','east',1,0]]){
   let prior={x,y,z},clear=true;
   for(let i=1;i<=23;i++){
    const nx=x+ux*i*.2,nz=z+uz*i*.2,ny=contact.sampleWalkableGround(nx,nz,'jarrell-peak'),next={x:nx,y:ny,z:nz};
    if(!Number.isFinite(ny)||Math.abs(ny-prior.y)>.2||!contact.verifyContact(next,site,'jarrell-peak')||!contact.collision.clearMovement(prior,next,'jarrell-peak')){clear=false;break}
    prior=next;
   }
   if(clear){config={siteId:id,spawn:{x,z},limits};stepDirection={key,axis,ux,uz};break}
  }
 }
 if(config)break;
}
assert.ok(config,'authored dry bank required');
const html=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:12px;font:16px system-ui}button{min-height:44px;margin:4px;max-width:100%;white-space:normal}dl{display:grid;grid-template-columns:85px 1fr;gap:4px}dd{margin:0;overflow-wrap:anywhere}</style>
<div id="scene"></div><main id="fishing"></main>
<script src="/__ci/three.js"></script><script src="/__ci/GLTFLoader.js"></script>
<script type="module">
import {openPrivateFishingPanel} from '/game/multiplayer/private-fishing-client-controls-entry.mjs';
const root=document.querySelector('#fishing'),abort=new AbortController();
const T=window.THREE,scene=new T.Scene(),camera=new T.PerspectiveCamera(45,320/180,.1,100);
const renderer=new T.WebGLRenderer({antialias:false});renderer.setSize(160,90);renderer.domElement.style.width='320px';renderer.domElement.style.maxWidth='100%';renderer.domElement.style.height='180px';
document.querySelector('#scene').append(renderer.domElement);
scene.add(new T.HemisphereLight(0xffffff,0x777777,1.5));
const gltf=await new T.GLTFLoader().loadAsync('/assets/characters/Climboria_Jarrell.glb');
const character=new T.Group();character.add(gltf.scene);
let meshes=0;character.traverse(o=>{if(o.isMesh)meshes++});
const height=new T.Box3().setFromObject(character).getSize(new T.Vector3()).y;
if(!Number.isFinite(height)||height<=0||!meshes)throw Error('Missing Jarrell geometry');
character.scale.setScalar(1.9/height);character.updateMatrixWorld(true);
const footOffset=-new T.Box3().setFromObject(character).min.y;
const bones=[];gltf.scene.traverse(b=>{if(b.isBone)bones.push(b)});
const bindPose=bones.map(b=>b.quaternion.clone());
let perf={draws:0,maxCalls:0,maxTriangles:0,maxGeometries:0,maxTextures:0,renderCpuMs:[],idleDraws:0,closedDraws:0};
function renderMeasured(closed=false,idle=false){
 const begin=performance.now();renderer.render(scene,camera);const elapsed=performance.now()-begin;
 perf.draws++;if(closed)perf.closedDraws++;if(idle)perf.idleDraws++;
 perf.maxCalls=Math.max(perf.maxCalls,renderer.info.render.calls);perf.maxTriangles=Math.max(perf.maxTriangles,renderer.info.render.triangles);
 perf.maxGeometries=Math.max(perf.maxGeometries,renderer.info.memory.geometries);perf.maxTextures=Math.max(perf.maxTextures,renderer.info.memory.textures);
 if(perf.renderCpuMs.length<512)perf.renderCpuMs.push(elapsed);
}
let observed={minStamina:200,seconds:0,changed:false,positions:[],walk:{seconds:0,legChanged:false},reel:{seconds:0,armChanged:false,starts:0,rodVisible:false,lineHidden:false},sprint:{seconds:0,legChanged:false,starts:0}},lastKey='',lastDraw=-Infinity,lastVisible=null,lastClip=null;
function draw({view,character:visual}){
 if(view.closed){
  if(scene.getObjectByName('PrivateFishingLine')||character.getObjectByName('PrivateFishingRod')||character.parent===scene||scene.getObjectByName('PrivateFishingBank')||scene.getObjectByName('PrivateFishingWater'))throw Error('Fishing visuals still attached at closed frame');
  renderMeasured(true);return;
 }
 if(view.stamina)observed.minStamina=Math.min(observed.minStamina,view.stamina.stamina);
 if(view.position){
  const p=view.position,last=observed.positions.at(-1);
  if(!last||Math.hypot(p.x-last.x,p.z-last.z)>.01)observed.positions.push({x:p.x,y:p.y,z:p.z});
 }
 if(visual.clipName==='NPC_BankWalk'){
  observed.walk.seconds=Math.max(observed.walk.seconds,visual.seconds);
  observed.walk.legChanged=observed.walk.legChanged||bones.some((b,i)=>/upleg|leg|foot/i.test(b.name)&&1-Math.abs(b.quaternion.dot(bindPose[i]))>1e-5);
 }
 if(visual.clipName==='NPC_BankSprint'){
  if(lastClip!=='NPC_BankSprint')observed.sprint.starts++;
  observed.sprint.seconds=Math.max(observed.sprint.seconds,visual.seconds);
  observed.sprint.legChanged=observed.sprint.legChanged||bones.some((b,i)=>/upleg|leg|foot/i.test(b.name)&&1-Math.abs(b.quaternion.dot(bindPose[i]))>1e-5);
 }
 if(visual.clipName==='NPC_BankReel'){
  if(lastClip!=='NPC_BankReel')observed.reel.starts++;
  observed.reel.seconds=Math.max(observed.reel.seconds,visual.seconds);
  observed.reel.armChanged=observed.reel.armChanged||bones.some((b,i)=>/arm|hand/i.test(b.name)&&1-Math.abs(b.quaternion.dot(bindPose[i]))>1e-5);
  observed.reel.rodVisible=observed.reel.rodVisible||!!character.getObjectByName('PrivateFishingRod');
  observed.reel.lineHidden=observed.reel.lineHidden||!scene.getObjectByName('PrivateFishingLine');
 }
 if(visual.clipName==='NPC_Fish'){
  observed.seconds=Math.max(observed.seconds,visual.seconds);
  observed.changed=observed.changed||bones.some((b,i)=>1-Math.abs(b.quaternion.dot(bindPose[i]))>1e-5);
 }
 const key=[visual.visible,visual.clipName,visual.revision].join(',');
 if(key===lastKey)return;
 const now=performance.now();
 if(lastVisible===visual.visible&&lastClip===visual.clipName&&now-lastDraw<100)return;
 lastVisible=visual.visible;lastClip=visual.clipName;lastKey=key;lastDraw=now;
 if(character.visible){
  const p=character.position;camera.position.set(p.x+4,p.y+3,p.z+6);camera.lookAt(p.x,p.y-footOffset+.9,p.z);
 }
 renderMeasured(false,visual.clipName===null);
}
window.startFixture=async token=>{
 const options={root,getAccessToken:()=>token,signal:abort.signal,movement:true,visual:{T,scene,character,rig:gltf.scene,footOffset,draw}};
 const panel=await openPrivateFishingPanel(options);
 window.qa={read:panel.read,abort:()=>abort.abort(),visual:panel.audit,observed:()=>observed,performance:()=>({...perf,renderCpuMs:[...perf.renderCpuMs]}),geometry(){
  scene.updateMatrixWorld(true);const rod=character.getObjectByName('PrivateFishingRod');
  const line=scene.getObjectByName('PrivateFishingLine'),float=scene.getObjectByName('PrivateFishingFloat');
  const points=line?.children.find(o=>o.isLine)?.geometry.attributes.position;
  const lineStart=points?new T.Vector3().fromBufferAttribute(points,0):null;
  const lineEnd=points?new T.Vector3().fromBufferAttribute(points,1):null;
  const tip=rod?rod.localToWorld(new T.Vector3(0,1,0)):null;
  const floatWorld=float?float.getWorldPosition(new T.Vector3()):null;
  if(lineStart)line.localToWorld(lineStart);
  if(lineEnd)line.localToWorld(lineEnd);
  const hand=bones.find(b=>b.name.toLowerCase().replace(/[^a-z0-9]/g,'')==='mixamorigrighthand');
  return {line:!!line,float:!!float,lineStartError:lineStart&&tip?lineStart.distanceTo(tip):null,lineEndError:lineEnd&&floatWorld?lineEnd.distanceTo(floatWorld):null,floatPosition:floatWorld,rod:!!rod,rodGripError:rod?rod.getWorldPosition(new T.Vector3()).distanceTo(hand.getWorldPosition(new T.Vector3())):null,visible:character.visible,attached:character.parent===scene,meshes,triangles:renderer.info.render.triangles,bank:!!scene.getObjectByName('PrivateFishingBank'),water:!!scene.getObjectByName('PrivateFishingWater'),x:character.position.x,z:character.position.z,ground:new T.Box3().setFromObject(character).min.y};
 },async rejectDuplicate(){
  try{await openPrivateFishingPanel(options);return false}catch{return true}
 }};
 delete window.startFixture;
};
</script>`;
const assets={'/__fishing_browser_ci__':['text/html; charset=utf-8',html]};
for(const name of ['private-game-preview-admission.mjs','private-fishing-client-transport.mjs','private-fishing-client-controls.mjs',
 'private-fishing-client-controls-panel.mjs','private-fishing-client-controls-admission.mjs','private-fishing-client-controls-entry.mjs','private-fishing-client-controls-character.mjs','private-fishing-bank-scene.mjs','private-fishing-rod-visual.mjs','private-fishing-line-visual.mjs','jarrell-terrain-reference.mjs'])
 assets['/game/multiplayer/'+name]=['text/javascript',await readFile(resolve('game/multiplayer',name),'utf8')];
assets['/game/npc/npc-activity-clips.mjs']=['text/javascript',await readFile(resolve('game/npc/npc-activity-clips.mjs'),'utf8')];
let browser,mf;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function run(id,mobile){
 const context=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block',...(mobile?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:768}})});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).origin===HOST?route.continue():route.abort());
  for(const [url,path,type] of [['/__ci/three.js','node_modules/three/build/three.min.js','text/javascript'],['/__ci/GLTFLoader.js','node_modules/three/examples/js/loaders/GLTFLoader.js','text/javascript'],['/assets/characters/Climboria_Jarrell.glb','assets/characters/Climboria_Jarrell.glb','model/gltf-binary']])
   await context.route(HOST+url,route=>route.fulfill({path:resolve(path),contentType:type}));
  const page=await context.newPage(),errors=[],sockets=[];
  page.on('pageerror',e=>errors.push(String(e.message).replace(/[a-f0-9]{64}/gi,'[redacted]').slice(0,200)));
  page.on('websocket',socket=>{const record={url:socket.url(),closed:false,events:[],inputs:[],sprintObservations:[]};sockets.push(record);socket.on('close',()=>{record.closed=true});
   const note=(direction,payload)=>{try{const p=JSON.parse(payload);if(direction==='send'&&['begin','reel','recover','status','position','inspect','input'].includes(p.type))record.events.push({direction,type:p.type,...(p.type==='input'?{x:p.x,z:p.z,sequence:p.sequence}:{})});else if(direction==='receive'&&p.type==='result')record.events.push({direction,ok:p.ok,phase:p.phase,reason:p.reason,...(p.position?{position:p.position,observedAtMs:p.observedAtMs}:{})});if(record.events.length>40)record.events.shift()}catch{}};
   socket.on('framesent',({payload})=>{note('send',payload);try{const p=JSON.parse(payload);if(p.type==='input')record.inputs.push({x:p.x,z:p.z,sequence:p.sequence,sprint:p.sprint})}catch{}});socket.on('framereceived',({payload})=>{note('receive',payload);try{const p=JSON.parse(payload);if(p.type==='result'&&p.ok===true&&p.sprintObservation)record.sprintObservations.push(p.sprintObservation)}catch{}})});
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
  const field=async(name,value)=>{
   try{await page.waitForFunction(({name,value})=>document.querySelector('[data-fishing-state="'+name+'"]').textContent===value,{name,value},{timeout:8000,polling:50})}
   catch(error){
    const evidence=await page.evaluate(()=>({phase:qa.read().phase,error:qa.read().error,queued:qa.read().queued,pending:qa.read().pending,closed:qa.read().closed,recoveryRequired:qa.read().recoveryRequired,focus:document.activeElement?.dataset?.fishingControl??document.activeElement?.dataset?.fishingMove??null,status:document.querySelector('[data-fishing-state="status"]').textContent}));
    console.error('Fishing native field diagnostic',JSON.stringify({mobile,name,value,...evidence,events:sockets[0].events}));throw error;
   }
  };
  await field('inventory','No fish');await field('status','Ready to fish');
  await field('stamina','200.0 / 200');
  assert.equal(await page.evaluate(()=>qa.read().stamina.sprintExhausted),false);
  assert.equal(await page.locator('meter[aria-label="Server stamina"]').evaluate(m=>m.value),200);
  const geometry=await page.evaluate(()=>({g:qa.geometry(),v:qa.visual()}));
  assert.ok(geometry.g.visible&&geometry.g.attached&&geometry.g.meshes>0&&geometry.g.triangles>0);
  assert.equal(geometry.g.bank,true);assert.equal(geometry.g.water,true);assert.equal(geometry.g.rod,false);assert.equal(geometry.g.line,false);assert.equal(geometry.g.float,false);
  assert.equal(geometry.g.x,geometry.v.spawn.x);assert.equal(geometry.g.z,geometry.v.spawn.z);
  assert.ok(Math.abs(geometry.g.ground-geometry.v.spawn.y)<.001);assert.equal(geometry.v.clipName,null);
  assert.equal(await button('reel').getAttribute('aria-disabled'),'true');
  // Status polling and RAF continue, but an unchanged settled panel must not mutate DOM.
  const idlePerf=await page.evaluate(async()=>{
   const root=document.querySelector('#fishing');let mutations=0;
   const watch=new MutationObserver(records=>{mutations+=records.length});
   const before=qa.performance().draws;
   watch.observe(root,{subtree:true,attributes:true,characterData:true,childList:true});
   await new Promise(resolve=>setTimeout(resolve,600));
   mutations+=watch.takeRecords().length;watch.disconnect();
   return {mutations,draws:qa.performance().draws-before,ready:qa.read().canMove};
  });
  assert.equal(idlePerf.ready,true);assert.equal(idlePerf.mutations,0,'unchanged fishing panel must not mutate DOM');
  assert.equal(idlePerf.draws,0,'unchanged preview pose must not submit new draw');
  const move=page.locator('[data-fishing-move="'+stepDirection.axis+'"]');
  await page.waitForFunction(()=>qa.read().canMove===true);
  if(mobile)await move.tap({timeout:8000});else{await move.focus();await page.keyboard.press(stepDirection.key)}
  try{
   await page.waitForFunction(()=>qa.read().canMove&&qa.read().position&&Math.hypot(qa.read().position.x-qa.visual().spawn.x,qa.read().position.z-qa.visual().spawn.z)>.01,{},{timeout:8000,polling:50});
  }catch(error){
   const evidence=await page.evaluate(()=>({motion:qa.read().motion,held:qa.read().held,canMove:qa.read().canMove,error:qa.read().error,phase:qa.read().phase,closed:qa.read().closed,position:qa.read().position,spawn:qa.visual().spawn,focus:document.activeElement?.dataset?.fishingMove??null}));
   console.error('Fishing native movement diagnostic',JSON.stringify({mobile,...evidence,events:sockets[0].events}));throw error;
  }
  const moved=await page.evaluate(()=>({p:qa.read().position,v:qa.visual(),g:qa.geometry()}));
  assert.deepEqual(moved.v.position,moved.p);
  assert.equal(moved.g.x,moved.p.x);assert.equal(moved.g.z,moved.p.z);
  const dx=moved.p.x-moved.v.spawn.x,dz=moved.p.z-moved.v.spawn.z;
  assert.ok(dx*stepDirection.ux+dz*stepDirection.uz>0);
  assert.ok(Math.hypot(dx,dz)<=1.125001,'step must respect server input expiry and speed');
  // A sustained trusted input must cause at least two separately confirmed steps.
  const countBefore=await page.evaluate(()=>qa.observed().positions.length);
  const inputsBefore=sockets[0].inputs.length;
  let cdp=null,pressed=false;
  try{
   if(mobile){
    await move.scrollIntoViewIfNeeded();
    const rect=await move.boundingBox();assert.ok(rect);
    cdp=await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:rect.x+rect.width/2,y:rect.y+rect.height/2}]});
   }else{
    await move.focus();await page.keyboard.down(stepDirection.key);
   }
   pressed=true;
   await page.waitForFunction(n=>qa.observed().positions.length>=n+2,countBefore,{timeout:4500,polling:25});
  }catch(error){
   const evidence=await page.evaluate(()=>({motion:qa.read().motion,held:qa.read().held,canMove:qa.read().canMove,error:qa.read().error,phase:qa.read().phase,closed:qa.read().closed,position:qa.read().position,positions:qa.observed().positions,visual:qa.visual(),focus:document.activeElement?.dataset?.fishingMove??null}));
   console.error('Fishing sustained movement diagnostic',JSON.stringify({mobile,countBefore,inputsBefore,...evidence,inputs:sockets[0].inputs.slice(inputsBefore),events:sockets[0].events.slice(-40)}));
   throw error;
  }finally{
   if(pressed){
    if(cdp)await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    else await page.keyboard.up(stepDirection.key);
   }
   if(cdp)await cdp.detach();
  }
  await page.waitForFunction(()=>qa.read().canMove&&!qa.read().held&&!qa.read().motion,{},{timeout:8000,polling:50});
  const held=await page.evaluate(()=>({p:qa.read().position,v:qa.visual(),g:qa.geometry(),positions:qa.observed().positions,walk:qa.observed().walk}));
  assert.ok(held.positions.length>=countBefore+2);
  assert.ok(held.walk.seconds>0,'confirmed walking clip must advance');
  assert.equal(held.walk.legChanged,true,'actual Jarrell leg bone must change');
  assert.equal(held.v.clipName,null,'walking clip must stop after release');
  assert.deepEqual(held.p,held.v.position);
  await field('stamina','200.0 / 200');
  assert.equal(held.g.x,held.p.x);assert.equal(held.g.z,held.p.z);
  const sent=sockets[0].inputs.slice(inputsBefore);
  assert.ok(sent.length>=4&&sent.length%2===0,'each held step has a paired neutral input');
  for(let i=0;i<sent.length;i+=2){
   assert.equal(sent[i].x,stepDirection.ux*.5);assert.equal(sent[i].z,stepDirection.uz*.5);
   assert.equal(sent[i+1].x,0);assert.equal(sent[i+1].z,0);
   assert.equal(sent[i+1].sequence,sent[i].sequence+1);
  }
  const stoppedCount=sockets[0].inputs.length;
  await sleep(600);
  assert.equal(sockets[0].inputs.length,stoppedCount,'released hold must not send further movement');
  assert.deepEqual(await page.evaluate(()=>qa.read().position),held.p);
  // The test keeps every candidate point inside the authored dry-bank fishing region.
  assert.ok(Math.hypot(held.p.x-held.v.spawn.x,held.p.z-held.v.spawn.z)<=4.600001);
  // Exercise the focused action path on both desktop and touch contexts.
  // The action must remain focusable while its request is being acknowledged.
  await button('begin').focus();
  await action('begin');await field('status','Waiting for bite');
  assert.equal(await button('begin').evaluate(b=>b.disabled),false);
  assert.equal(await button('begin').getAttribute('aria-disabled'),'true');
  const rod=await page.evaluate(()=>qa.geometry());assert.equal(rod.rod,true);assert.ok(rod.rodGripError<.001);
  assert.equal(rod.line,true);assert.equal(rod.float,true);
  assert.ok(rod.lineStartError<.001);assert.ok(rod.lineEndError<.001);
  const floatTarget=selectPrivateFishingFloat(authoredJarrellFreshwaterFishingSites().find(s=>s.id===config.siteId));
  assert.deepEqual(rod.floatPosition,floatTarget);
  await field('status','Fish biting — reel in');
  await button('reel').focus();
  await action('reel');
  try{
   await page.waitForFunction(()=>qa.read().catchResult?.pending===false&&qa.read().inventory?.fish.length===1,{},{timeout:8000,polling:50});
  }catch(error){
   const evidence=await page.evaluate(()=>({phase:qa.read().phase,error:qa.read().error,queued:qa.read().queued,pending:qa.read().pending,closed:qa.read().closed,recoveryRequired:qa.read().recoveryRequired,catchPending:qa.read().catchResult?.pending??null,occupied:qa.read().inventory?.occupied??null}));
   console.error('Fishing native settlement diagnostic',JSON.stringify({mobile,...evidence,events:sockets[0].events}));throw error;
  }
  const settled=await page.evaluate(()=>qa.read());
  await page.waitForFunction(()=>qa.observed().reel.seconds>0&&qa.visual().clipName===null,{},{timeout:3000,polling:25});
  const animated=await page.evaluate(()=>({observed:qa.observed(),visual:qa.visual()}));
  assert.equal(animated.observed.reel.starts,1);
  assert.equal(animated.observed.reel.armChanged,true);
  assert.equal(animated.observed.reel.rodVisible,true);
  assert.equal(animated.observed.reel.lineHidden,true);
  assert.equal(settled.reelPresentation,1);
  assert.ok(animated.observed.seconds>0);assert.equal(animated.observed.changed,true);assert.equal(animated.visual.clipName,null);
  assert.equal(settled.catchResult.quantity,1);
  assert.equal(settled.inventory.occupied,1);assert.equal(settled.inventory.fish[0].quantity,1);
  assert.equal(settled.catchResult.itemId,settled.inventory.fish[0].item);
  await field('inventory',settled.catchResult.itemId+' × 1');
  await field('result','Received '+settled.catchResult.itemId);
  assert.deepEqual(await page.evaluate(()=>{const g=qa.geometry();return [g.rod,g.line,g.float]}),[false,false,false]);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  // Test exactly one explicit sprint after the successful fishing lifecycle.
  const beforeSprint=await page.evaluate(()=>qa.read().position);
  const contact=createJarrellFreshwaterFishingContact({siteId:config.siteId}),[site]=contact.sites;
  let sprintDirection;
  for(const [key,axis,ux,uz] of [['ArrowUp','north',0,-1],['ArrowDown','south',0,1],['ArrowLeft','west',-1,0],['ArrowRight','east',1,0]]){
   let prior=beforeSprint,clear=true;
   for(let i=1;i<=14;i++){
    const x=beforeSprint.x+ux*i*.2,z=beforeSprint.z+uz*i*.2,y=contact.sampleWalkableGround(x,z,'jarrell-peak'),next={x,y,z};
    if(!Number.isFinite(y)||Math.abs(y-prior.y)>.2||!contact.verifyContact(next,site,'jarrell-peak')||!contact.collision.clearMovement(prior,next,'jarrell-peak')){clear=false;break}
    prior=next;
   }
   if(clear){sprintDirection={key,axis,ux,uz};break}
  }
  assert.ok(sprintDirection,'authored dry sprint path required');
  await page.waitForFunction(()=>qa.read().canSprint===true,{},{timeout:8000});
  const sprintInputs=sockets[0].inputs.length;
  if(mobile)await page.locator('[data-fishing-sprint="'+sprintDirection.axis+'"]').tap({timeout:8000});
  else{await page.locator('[data-fishing-move="'+sprintDirection.axis+'"]').focus();await page.keyboard.press('Shift+'+sprintDirection.key)}
  try{
   await page.waitForFunction(p=>qa.read().canMove&&qa.read().position&&Math.hypot(qa.read().position.x-p.x,qa.read().position.z-p.z)>.01 ,beforeSprint,{timeout:8000,polling:50});
  }catch(error){
   const evidence=await page.evaluate(()=>({position:qa.read().position,stamina:qa.read().stamina,
    minimum:qa.observed().minStamina,canMove:qa.read().canMove,motion:qa.read().motion,
    error:qa.read().error,sprintPresentation:qa.read().sprintPresentation,visualSprint:qa.observed().sprint}));
   console.error('Fishing native sprint diagnostic',JSON.stringify({mobile,beforeSprint,...evidence,events:sockets[0].events,inputs:sockets[0].inputs.slice(sprintInputs)}));throw error;
  }
  const afterSprint=await page.evaluate(()=>({p:qa.read().position,v:qa.visual(),stamina:qa.read().stamina,minimum:qa.observed().minStamina}));
  assert.deepEqual(afterSprint.p,afterSprint.v.position);
  const sx=afterSprint.p.x-beforeSprint.x,sz=afterSprint.p.z-beforeSprint.z;
  assert.ok(sx*sprintDirection.ux+sz*sprintDirection.uz>0);
  assert.ok(Math.hypot(sx,sz)<=2.750001,'sprint must respect server input expiry and speed');
  // The live HUD may already show regenerated stamina when the post-stop
  // position arrives. The exact neutral ACK carries the actual tick minimum.
  assert.ok(Number.isFinite(afterSprint.stamina.stamina)&&afterSprint.stamina.stamina>=0&&afterSprint.stamina.stamina<=200);
  const pulses=sockets[0].inputs.slice(sprintInputs);
  assert.equal(pulses.length,2);assert.equal(pulses[0].sprint,true);
  assert.equal(pulses[0].x,sprintDirection.ux*.5);assert.equal(pulses[0].z,sprintDirection.uz*.5);
  assert.equal(pulses[1].sprint,false);assert.equal(pulses[1].x,0);assert.equal(pulses[1].z,0);
  assert.equal(pulses[1].sequence,pulses[0].sequence+1);
  assert.equal(sockets[0].sprintObservations.length,1);
  const sprintObservation=sockets[0].sprintObservations[0];
  assert.equal(sprintObservation.sequence,pulses[0].sequence);
  assert.equal(sprintObservation.stopSequence,pulses[1].sequence);
  assert.ok(sprintObservation.minimumStamina<200&&sprintObservation.minimumStamina>=197,'one sprint pulse has bounded authoritative stamina charge');
  await page.waitForFunction(()=>qa.observed().sprint.seconds>0&&qa.visual().clipName===null,{},{timeout:3000,polling:25});
  const sprintVisual=await page.evaluate(()=>({s:qa.observed().sprint,event:qa.read().sprintPresentation,position:qa.visual().position}));
  assert.equal(sprintVisual.event,1);assert.equal(sprintVisual.s.starts,1);assert.equal(sprintVisual.s.legChanged,true);
  assert.deepEqual(sprintVisual.position,afterSprint.p);
  await sleep(600);assert.equal(sockets[0].inputs.length,sprintInputs+2);
  assert.equal(await page.evaluate(()=>qa.read().inventory.fish[0].quantity),1);
  if(mobile)await page.evaluate(()=>qa.abort());else await action('leave');
  await field('status','Session closed');
  const removed=await page.evaluate(()=>({geometry:qa.geometry(),visual:qa.visual()}));
  assert.equal(removed.geometry.visible,false);assert.equal(removed.geometry.attached,false);assert.equal(removed.visual.closed,true);assert.equal(removed.geometry.rod,false);assert.equal(removed.geometry.line,false);assert.equal(removed.geometry.float,false);assert.equal(removed.geometry.bank,false);assert.equal(removed.geometry.water,false);assert.equal(removed.geometry.triangles,0,'closed-frame renderer must submit no triangles');
  const deadline=Date.now()+5000;
  while(!sockets[0].closed&&Date.now()<deadline)await sleep(25);
  assert.equal(sockets[0].closed,true);
  const perf=await page.evaluate(()=>qa.performance());
  assert.ok(perf.draws>0&&perf.closedDraws>0);
  // Explicit structural budgets for this isolated single-character low-resolution fixture.
  assert.ok(perf.maxTriangles<=60000,'preview triangle budget exceeded');
  assert.ok(perf.maxCalls<=48,'preview draw-call budget exceeded');
  assert.ok(perf.maxGeometries<=32,'preview geometry budget exceeded');
  assert.ok(perf.maxTextures<=24,'preview texture budget exceeded');
  const times=perf.renderCpuMs.slice().sort((a,b)=>a-b);
  const p95=times[Math.max(0,Math.ceil(times.length*.95)-1)]??null;
  console.log('Fishing preview performance',JSON.stringify({mobile,idlePerf,draws:perf.draws,closedDraws:perf.closedDraws,maxCalls:perf.maxCalls,maxTriangles:perf.maxTriangles,maxGeometries:perf.maxGeometries,maxTextures:perf.maxTextures,renderCpuP95Ms:p95,samples:times.length,renderResolution:'160x90',environment:'headless loopback; CPU submission only, not physical-device FPS'}));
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
 browser=await chromium.launch({headless:true,args:['--no-proxy-server','--enable-webgl','--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--host-resolver-rules=MAP game-fishing-preview.climboria.fun 127.0.0.1:4179, MAP * ~NOTFOUND']});
 await run(A,false);await run(B,true);
 console.log('PASS: native desktop and portrait-touch fishing controls, actual Jarrell GLB projection and skeletal activity through real loopback HTTPS/WSS Worker, server bite and reel, separate owned inventory, guest/unlisted denial and leave/abort cleanup');
}finally{if(browser)await browser.close();if(mf)await mf.dispose()}
