import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPrivateFishingControls} from './private-fishing-client-controls.mjs';
import {attachPrivateFishingClientTransport} from './private-fishing-client-transport.mjs';
const id='s_'+'a'.repeat(32),completionId='fixture_completion_0001';
const joined={type:'fishing-joined',id,site:{id:'moonpool',x:434.5,y:5,z:-260},
 snapshot:{serverId:id,roomId:'jarrell-peak',position:{x:434.5,y:5,z:-260}},expiresInMs:60000};
function fixture(movement=false){
 let now=0,serial=0;const listeners=new Map(),sent=[],timers=new Map(),views=[];
 const socket={readyState:1,send:raw=>sent.push(JSON.parse(raw)),close(){this.readyState=3},
  addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:(k,v)=>{if(listeners.get(k)===v)listeners.delete(k)}};
 const transport=attachPrivateFishingClientTransport(socket,joined,{clock:()=>now,
  setTimer:(fn,ms)=>{const k=++serial;timers.set(k,{fn,at:now+ms});return k},clearTimer:k=>timers.delete(k)});
 const ui=bindPrivateFishingControls({transport,movement,render:v=>views.push(v)});
 return {ui,sent,views,frame(t){now=t;return ui.frame(t)},reply(p){listeners.get('message')?.({data:JSON.stringify({type:'result',...p})})},socket};
}
const bag=(quantity=0)=>({ok:true,revision:quantity,backpack:{slots:20,occupied:quantity?1:0,grams:500*quantity,capacityGrams:30000,
 stacks:quantity?[{id:'fixture_stack_0001',item:'reed-carp',quantity}]:[]}});
function ready(f){
 f.frame(0);f.reply({ok:true,phase:'idle'});
 f.frame(100);f.reply(bag());f.frame(200);
 assert.deepEqual(f.ui.read().actions,['begin','recover']);
}
test('explicit cast, observed bite and reel settle without locally crediting a fish',()=>{
 const f=fixture();ready(f);
 assert.equal(f.ui.act('reel').ok,false);
 assert.equal(f.ui.act('begin').queued,true);assert.equal(f.ui.act('begin').ok,false);
 f.frame(300);assert.deepEqual(f.sent.at(-1),{type:'begin'});
 f.reply({ok:true,reason:'cast-started'});f.frame(400);
 assert.equal(f.ui.read().phase,'waiting');assert.equal(f.ui.act('reel').ok,false);
 assert.deepEqual(f.sent.at(-1),{type:'status'});
 f.reply({ok:true,phase:'bite'});f.frame(500);
 assert.deepEqual(f.ui.read().actions,['reel']);
 f.ui.act('reel');assert.equal(f.ui.read().reelPresentation,0);
 f.frame(600);assert.deepEqual(f.sent.at(-1),{type:'reel'});assert.equal(f.ui.read().reelPresentation,0);
 f.reply({ok:true,completionId,itemId:'reed-carp',quantity:1,revision:1});f.frame(700);
 assert.equal(f.ui.read().reelPresentation,1);
 assert.equal(f.ui.read().inventory,null);assert.deepEqual(f.sent.at(-1),{type:'inspect'});
 f.reply(bag(1));f.frame(800);
 assert.equal(f.ui.read().inventory.fish[0].quantity,1);
 assert.equal(f.ui.read().catchResult.quantity,1);
 assert.equal(f.ui.read().reelPresentation,1);
 assert.equal(f.sent.filter(p=>p.type==='reel').length,1);
});
test('queued action is revalidated after status, and a real blur clears explicit intent',()=>{
 const f=fixture();ready(f);
 f.frame(500);assert.deepEqual(f.sent.at(-1),{type:'status'});
 f.ui.act('begin');f.reply({ok:true,phase:'waiting'});f.frame(600);
 assert.equal(f.ui.read().error,'fishing-action-no-longer-available');
 assert.equal(f.sent.some(p=>p.type==='begin'),false);
 const g=fixture();ready(g);g.ui.act('begin');g.ui.blur();g.frame(300);
 assert.equal(g.ui.read().error,'fishing-action-cancelled');
 assert.equal(g.sent.some(p=>p.type==='begin'),false);
});
test('pending durable catch requires explicit recovery and owner inspection',()=>{
 const f=fixture();ready(f);f.ui.act('begin');f.frame(300);
 f.reply({ok:false,reason:'fishing-completion-pending'});f.frame(400);
 assert.equal(f.ui.read().recoveryRequired,true);assert.deepEqual(f.ui.read().actions,['recover']);
 f.ui.act('recover');f.frame(500);
 assert.deepEqual(f.sent.at(-1),{type:'recover'});
 f.reply({ok:true,completionId,itemId:'reed-carp',quantity:1,revision:1});f.frame(600);
 assert.equal(f.ui.read().inventory,null);assert.equal(f.ui.read().recoveryRequired,false);
 f.reply(bag(1));f.frame(700);assert.equal(f.ui.read().inventory.fish[0].quantity,1);
 assert.equal(f.ui.read().reelPresentation,0,'recovery must not trigger a new reel animation');
});
test('invalid frame clock closes admitted transport and prevents further actions',()=>{
 const f=fixture();ready(f);assert.equal(f.frame(199),false);
 assert.equal(f.socket.readyState,3);assert.deepEqual(f.ui.read().actions,[]);
 assert.equal(f.ui.act('begin').ok,false);
});

function movementReady(f){
 f.frame(0);f.reply({ok:true,phase:'idle'});
 f.frame(100);f.reply(bag());
 f.frame(200);assert.deepEqual(f.sent.at(-1),{type:'position'});
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1000});
 f.frame(300);assert.equal(f.ui.read().canMove,true);
}
test('bounded movement serializes explicit direction, stop and confirmed position before cast',()=>{
 const f=fixture(true);movementReady(f);
 assert.equal(f.ui.step(1,1).ok,false);
 assert.equal(f.ui.step(1,0).ok,true);assert.equal(f.ui.step(1,0).ok,false);
 assert.equal(f.ui.act('begin').ok,false);
 f.frame(400);assert.deepEqual(f.sent.at(-1),{type:'input',x:.5,z:0,sprint:false,sequence:0});
 f.reply({ok:true});f.frame(500);
 assert.equal(f.sent.at(-1).x,.5);assert.equal(f.ui.read().canMove,false);
 f.frame(550);assert.deepEqual(f.sent.at(-1),{type:'input',x:0,z:0,sprint:false,sequence:1});
 f.reply({ok:true});f.frame(650);assert.deepEqual(f.sent.at(-1),{type:'position'});
 const p={...joined.snapshot.position,x:435};
 assert.deepEqual(f.ui.read().position,joined.snapshot.position);
 f.reply({ok:true,position:p,observedAtMs:1400});f.frame(750);
 assert.deepEqual(f.ui.read().position,p);assert.equal(f.ui.read().canMove,true);
 assert.equal(f.ui.act('begin').ok,true);
});
test('blur cancels queued movement and rejected stop closes the session',()=>{
 const f=fixture(true);movementReady(f);
 f.ui.step(0,1);f.ui.blur();f.frame(400);
 assert.equal(f.sent.some(p=>p.type==='input'),false);
 f.ui.step(0,1);f.frame(500);f.reply({ok:true});f.frame(600);f.frame(650);
 assert.equal(f.sent.at(-1).z,0);f.reply({ok:false,reason:'invalid-or-replayed-input'});
 assert.equal(f.frame(750),false);assert.equal(f.socket.readyState,3);
});

test('held walking repeats only after a confirmed displacement and releases without further steps',()=>{
 const f=fixture(true);movementReady(f);
 assert.equal(f.ui.hold(1,0).ok,true);
 f.frame(400);f.reply({ok:true});f.frame(500);f.frame(550);f.reply({ok:true});f.frame(650);
 f.reply({ok:true,position:{...joined.snapshot.position,x:435},observedAtMs:1400});
 f.frame(750);assert.deepEqual(f.sent.at(-1),{type:'input',x:.5,z:0,sprint:false,sequence:2});
 f.ui.release();f.reply({ok:true});f.frame(850);f.frame(900);f.reply({ok:true});f.frame(1000);
 f.reply({ok:true,position:{...joined.snapshot.position,x:435.5},observedAtMs:1750});
 f.frame(1100);assert.equal(f.ui.read().held,null);assert.equal(f.ui.read().canMove,true);
 assert.equal(f.sent.filter(p=>p.type==='input'&&p.x!==0).length,2);
});
test('blocked held step terminates without automatic retries',()=>{
 const f=fixture(true);movementReady(f);
 f.ui.hold(0,1);f.frame(400);f.reply({ok:true});f.frame(500);f.frame(550);f.reply({ok:true});f.frame(650);
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1400});f.frame(750);
 assert.equal(f.ui.read().held,null);assert.equal(f.ui.read().canMove,true);
 assert.equal(f.ui.read().error,'fishing-step-not-moved');
 assert.equal(f.sent.filter(p=>p.type==='input'&&p.z!==0).length,1);
});
test('blur and hold expiry stop continuation without dropping neutral input',()=>{
 const f=fixture(true);movementReady(f);
 f.ui.hold(1,0);f.frame(400);f.reply({ok:true});f.ui.blur();f.frame(500);f.frame(550);
 assert.equal(f.sent.at(-1).x,0);f.reply({ok:true});f.frame(650);
 f.reply({ok:true,position:{...joined.snapshot.position,x:435},observedAtMs:1400});f.frame(750);
 assert.equal(f.ui.read().held,null);
 const g=fixture(true);movementReady(g);g.ui.hold(1,0);g.frame(400);g.reply({ok:true});
 g.frame(5300);assert.equal(g.sent.at(-1).x,.5);g.frame(5350);assert.equal(g.sent.at(-1).x,0);assert.equal(g.ui.read().held,null);
});

test('quick release retains initial tap and publishes hold atomically',()=>{
 const f=fixture(true);movementReady(f);
 assert.equal(f.ui.hold(1,0).ok,true);
 assert.deepEqual(f.ui.read().held,{x:1,z:0});
 f.ui.release();assert.equal(f.ui.read().motion,'queued');
 f.frame(400);assert.equal(f.sent.at(-1).x,.5);
 f.reply({ok:true});f.frame(500);f.frame(550);assert.equal(f.sent.at(-1).x,0);
 f.reply({ok:true});f.frame(650);
 f.reply({ok:true,position:{...joined.snapshot.position,x:435},observedAtMs:1400});
 f.frame(750);assert.equal(f.ui.read().canMove,true);
 assert.equal(f.sent.filter(p=>p.type==='input'&&p.x!==0).length,1);
});

test('late movement acknowledgement preserves neutral stop opportunity and never repeats direction',()=>{
 const f=fixture(true);movementReady(f);
 f.ui.step(1,0);f.frame(400);
 f.frame(800);assert.equal(f.sent.at(-1).x,.5);
 f.reply({ok:true});f.frame(810);assert.equal(f.sent.at(-1).x,.5);
 f.frame(859);assert.equal(f.sent.at(-1).x,.5);
 f.frame(860);assert.deepEqual(f.sent.at(-1),{type:'input',x:0,z:0,sprint:false,sequence:1});
 f.reply({ok:true});f.frame(960);
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1600});
 f.frame(1060);assert.equal(f.ui.read().error,'fishing-step-not-moved');
 assert.equal(f.ui.read().canMove,true);
 assert.equal(f.sent.filter(p=>p.type==='input'&&p.x!==0).length,1);
});

test('denied reel never emits a successful presentation event',()=>{
 const f=fixture();ready(f);f.ui.act('begin');f.frame(300);
 f.reply({ok:true,reason:'cast-started'});f.frame(400);
 f.reply({ok:true,phase:'bite'});f.frame(500);
 f.ui.act('reel');f.frame(600);
 f.reply({ok:false,reason:'fishing-bite-unavailable'});f.frame(700);
 assert.equal(f.ui.read().reelPresentation,0);
 assert.equal(f.ui.read().catchResult,null);
});

test('depleted stamina is refreshed by bounded idle server reads without local regeneration',()=>{
 const f=fixture(true);
 f.frame(0);f.reply({ok:true,phase:'idle'});
 f.frame(100);f.reply(bag());f.frame(200);
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1000,stamina:38,sprintExhausted:true});
 f.frame(300);assert.equal(f.ui.read().stamina.stamina,38);
 f.frame(500);assert.equal(f.sent.at(-1).type,'status');f.reply({ok:true,phase:'idle'});
 f.frame(600);assert.equal(f.ui.read().stamina.stamina,38);
 f.frame(700);assert.equal(f.sent.at(-1).type,'position');
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1500,stamina:42,sprintExhausted:false});
 f.frame(800);assert.equal(f.ui.read().stamina.stamina,42);assert.equal(f.ui.read().stamina.sprintExhausted,false);
});

function sprintReady(f,stamina=200,sprintExhausted=false){
 f.frame(0);f.reply({ok:true,phase:'idle'});
 f.frame(100);f.reply(bag());f.frame(200);
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1000,stamina,sprintExhausted});
 f.frame(300);
}
test('sprint requires confirmed stamina and sends exactly one directional pulse followed by neutral',()=>{
 const f=fixture(true);sprintReady(f);
 assert.equal(f.ui.read().canSprint,true);
 assert.equal(f.ui.sprintStep(1,0).ok,true);
 assert.equal(f.ui.read().sprint,true);
 assert.equal(f.ui.read().sprintPresentation,0);
 assert.equal(f.ui.read().held,null);
 assert.equal(f.ui.sprintStep(1,0).ok,false);
 assert.equal(f.ui.act('begin').ok,false);
 f.frame(400);assert.deepEqual(f.sent.at(-1),{type:'input',x:.5,z:0,sprint:true,sequence:0});
 f.reply({ok:true});f.frame(500);f.frame(550);
 assert.deepEqual(f.sent.at(-1),{type:'input',x:0,z:0,sprint:false,sequence:1});
 f.reply({ok:true});f.frame(650);assert.equal(f.sent.at(-1).type,'position');
 assert.equal(f.ui.read().stamina.stamina,200);
 f.reply({ok:true,position:{...joined.snapshot.position,x:436},observedAtMs:1400,stamina:198.8,sprintExhausted:false});
 f.frame(750);assert.equal(f.ui.read().stamina.stamina,198.8);
 assert.equal(f.ui.read().sprint,false);assert.equal(f.ui.read().canMove,true);
 assert.equal(f.sent.filter(p=>p.type==='input'&&p.sprint).length,1);
});
test('unknown, depleted or exhausted stamina denies sprint but preserves walking',()=>{
 const legacy=fixture(true);movementReady(legacy);
 assert.equal(legacy.ui.sprintStep(1,0).reason,'fishing-sprint-unavailable');
 for(const [value,exhausted] of [[39,false],[20,true],[0,true]]){
  const f=fixture(true);sprintReady(f,value,exhausted);
  assert.equal(f.ui.read().canSprint,false);
  assert.equal(f.ui.sprintStep(1,0).reason,'fishing-sprint-unavailable');
  assert.equal(f.ui.step(1,0).ok,true);
  f.frame(400);assert.equal(f.sent.at(-1).sprint,false);
 }
});
test('blur before dispatch cancels sprint without issuing input',()=>{
 const f=fixture(true);sprintReady(f);
 f.ui.sprintStep(1,0);f.ui.blur();f.frame(400);
 assert.equal(f.sent.some(p=>p.type==='input'),false);
 assert.equal(f.ui.read().sprint,false);
});

test('sprint presentation requires acknowledged displacement and is suppressed by blur',()=>{
 for(const mode of ['blocked','denied','blur']){
  const f=fixture(true);sprintReady(f);
  f.ui.sprintStep(1,0);f.frame(400);
  if(mode==='blur')f.ui.blur();
  f.reply(mode==='denied'?{ok:false,reason:'invalid-or-replayed-input'}:{ok:true});
  f.frame(500);f.frame(550);
  assert.deepEqual(f.sent.at(-1),{type:'input',x:0,z:0,sprint:false,sequence:1});
  f.reply({ok:true});f.frame(650);
  f.reply({ok:true,position:mode==='blocked'?joined.snapshot.position:{...joined.snapshot.position,x:435},observedAtMs:1400,stamina:199,sprintExhausted:false});
  f.frame(750);assert.equal(f.ui.read().sprintPresentation,0);
 }
});

test('stale post-sprint observation retries only the read and retains acknowledged presentation',()=>{
 const f=fixture(true);sprintReady(f);
 f.ui.sprintStep(1,0);f.frame(400);f.reply({ok:true});f.frame(500);f.frame(550);
 f.reply({ok:true});f.frame(650);
 f.reply({ok:false,reason:'fishing-position-unavailable'});f.frame(750);
 assert.equal(f.ui.read().motion,'refresh');
 assert.equal(f.ui.read().position,null);
 assert.equal(f.ui.read().canMove,false);
 assert.equal(f.ui.read().sprintPresentation,0);
 f.frame(850);assert.equal(f.sent.at(-1).type,'position');
 f.reply({ok:true,position:{...joined.snapshot.position,x:435},observedAtMs:1500,stamina:199,sprintExhausted:false});f.frame(950);
 assert.equal(f.ui.read().sprintPresentation,1);
 assert.equal(f.ui.read().canMove,true);
 assert.equal(f.ui.read().error,null);
 assert.deepEqual(f.sent.filter(p=>p.type==='input').map(p=>[p.x,p.sprint]),[[.5,true],[0,false]]);
});
test('stale movement refresh has a bounded retry window and no repeated movement',()=>{
 const f=fixture(true);sprintReady(f);
 f.ui.sprintStep(1,0);f.frame(400);f.reply({ok:true});f.frame(500);f.frame(550);
 f.reply({ok:true});f.frame(650);
 f.reply({ok:false,reason:'fishing-position-unavailable'});f.frame(750);
 f.frame(2150);
 assert.equal(f.ui.read().motion,null);
 assert.equal(f.ui.read().canMove,false);
 assert.equal(f.ui.read().sprintPresentation,0);
 assert.equal(f.sent.filter(p=>p.type==='input').length,2);
 assert.equal(f.ui.read().position,null);
});

test('denied cast invalidates position and stamina until a fresh read; never repeats the cast',()=>{
 const f=fixture(true);sprintReady(f);
 assert.equal(f.ui.act('begin').ok,true);
 f.frame(400);assert.deepEqual(f.sent.at(-1),{type:'begin'});
 f.reply({ok:false,reason:'unverified-fishing-contact'});f.frame(500);
 assert.equal(f.ui.read().position,null);assert.equal(f.ui.read().stamina,null);
 assert.equal(f.ui.read().error,'unverified-fishing-contact');
 assert.equal(f.ui.read().canMove,false);assert.deepEqual(f.ui.read().actions,[]);
 assert.equal(f.ui.act('begin').ok,false);
 assert.deepEqual(f.sent.at(-1),{type:'status'});
 f.reply({ok:true,phase:'idle'});f.frame(700);
 assert.deepEqual(f.sent.at(-1),{type:'position'});
 f.reply({ok:true,position:joined.snapshot.position,observedAtMs:1500,stamina:200,sprintExhausted:false});
 f.frame(800);
 assert.deepEqual(f.ui.read().position,joined.snapshot.position);
 assert.equal(f.ui.read().stamina.stamina,200);
 assert.equal(f.ui.read().canMove,true);
 assert.equal(f.sent.filter(p=>p.type==='begin').length,1);
 assert.equal(f.ui.act('begin').ok,true);
 f.frame(900);assert.equal(f.sent.filter(p=>p.type==='begin').length,2);
});
