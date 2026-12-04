import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPrivateResourceControls} from './private-resource-client-controls.mjs';

function fixture(site='forest-log'){
 let status={ok:true,site,position:{x:2,y:14,z:697},inRange:true,pendingAction:null,completion:null};
 let bag={ok:true,world:{ok:true,woodReady:true,plot:'empty',ownedByYou:false},backpack:{occupied:0,stacks:[]}};
 const frames=[],calls=[];
 const transport={
  async status(){calls.push(['status']);return structuredClone(status)},
  async inspect(){calls.push(['inspect']);return structuredClone(bag)},
  async move(...args){calls.push(['move',...args]);return {ok:true}},
  async begin(action){calls.push(['begin',action]);return {ok:true}},
  close(){calls.push(['close'])}
 };
 const ui=bindPrivateResourceControls({transport,render:v=>frames.push(v)});
 return {ui,frames,calls,transport,setStatus:p=>{status={...status,...p}},setBag:p=>{bag=p}};
}
test('resource controls use only authoritative position, material inventory and completion',async()=>{
 const f=fixture(),u=f.ui;
 assert.deepEqual(u.read().actions,[]);
 await u.frame(0);await u.frame(75);
 assert.deepEqual(u.read().actions,['gather'],'read polling must not flicker available native buttons');
 await u.frame(150);
 assert.deepEqual(u.read().actions,['gather']);
 assert.equal((await u.begin('plant')).ok,false);
 assert.equal((await u.begin('gather')).ok,true);
 assert.equal(u.read().inventory,null);assert.deepEqual(u.read().actions,[]);
 f.setStatus({pendingAction:'gather'});
 await u.frame(225);
 assert.equal(u.read().state.pendingAction,'gather');
 f.setStatus({pendingAction:null,completion:{ok:true,material:'wood'}});
 f.setBag({ok:true,world:{ok:true,woodReady:false,plot:'empty',ownedByYou:false},backpack:{occupied:1,stacks:[{item:'wood',quantity:1}]}});
 await u.frame(425);await u.frame(500);
 assert.equal(u.read().inventory.materials.wood,1);
 assert.deepEqual(u.read().actions,[]);
 assert.equal(u.read().state.position.x,2);
 assert.equal(Object.isFrozen(u.read().inventory.materials),true);
});
test('farm actions respect crop ownership and ripeness',async()=>{
 const f=fixture('farm-plot'),u=f.ui;
 const bag=(plot,ownedByYou)=>({ok:true,world:{ok:true,woodReady:true,plot,ownedByYou},backpack:{occupied:0,stacks:[]}});
 f.setBag(bag('ripe',false));
 await u.frame(0);await u.frame(75);
 assert.deepEqual(u.read().actions,[]);
 f.setBag(bag('growing',true));
 await u.frame(600);await u.frame(675);await u.frame(750);
 assert.deepEqual(u.read().actions,['clear']);
 f.setBag(bag('ripe',true));
 await u.frame(1200);await u.frame(1275);await u.frame(1350);
 assert.deepEqual(u.read().actions,['harvest','clear']);
 f.setStatus({inRange:false});
 await u.frame(1500);
 assert.deepEqual(u.read().actions,[]);
});
test('motion sends bounded intent, blur releases it, and stale frame time closes',async()=>{
 const f=fixture(),u=f.ui;
 await u.frame(0);await u.frame(75);
 assert.equal(u.move(2,0),false);
 assert.equal(u.move(1,0),true);
 await u.frame(150);
 assert.deepEqual(f.calls.at(-1),['move',1,0,false]);
 assert.deepEqual(u.read().actions,[]);
 u.blur();await u.frame(225);
 assert.deepEqual(f.calls.at(-1),['move',0,0,false]);
 assert.equal(await u.frame(224),false);
 assert.equal(u.read().state,null);assert.equal(u.read().inventory,null);
 assert.equal(f.calls.filter(c=>c[0]==='close').length,1);
});
test('invalid status and inventory fail closed; late replies cannot restore closed UI',async()=>{
 const f=fixture();f.setStatus({position:{x:Infinity,y:0,z:0}});
 assert.equal(await f.ui.frame(0),false);
 assert.equal(f.ui.read().closed,true);
 const g=fixture();await g.ui.frame(0);
 g.setBag({ok:true,world:{ok:true,woodReady:true,plot:'empty',ownedByYou:false},backpack:{occupied:1,stacks:[{item:'wood',quantity:-1}]}});
 assert.equal(await g.ui.frame(75),false);
 const h=fixture();let release;
 h.transport.status=()=>new Promise(resolve=>{release=resolve});
 const pending=h.ui.frame(0);h.ui.close();
 release({ok:true,site:'forest-log',position:{x:2,y:14,z:697},inRange:true,pendingAction:null,completion:null});
 assert.equal(await pending,false);assert.equal(h.ui.read().state,null);
});

test('one explicit native tap survives an outstanding read without parallel sends or duplicate actions',async()=>{
 const f=fixture('farm-plot'),u=f.ui;
 f.setBag({ok:true,world:{ok:true,woodReady:true,plot:'ripe',ownedByYou:true},backpack:{occupied:0,stacks:[]}});
 await u.frame(0);await u.frame(75);
 let release;
 f.transport.status=()=>new Promise(resolve=>{release=resolve});
 const pending=u.frame(200);
 assert.equal(u.read().busy,true);
 assert.deepEqual(u.read().actions,['harvest','clear']);
 assert.deepEqual(await u.begin('harvest'),{ok:true,queued:true});
 assert.equal((await u.begin('harvest')).ok,false);
 assert.equal(f.calls.filter(c=>c[0]==='begin').length,0);
 release({ok:true,site:'farm-plot',position:{x:552,y:14,z:322},inRange:true,pendingAction:null,completion:null});
 await pending;await u.frame(275);
 assert.deepEqual(f.calls.filter(c=>c[0]==='begin'),[['begin','harvest']]);
 assert.equal(u.read().inventory,null);
 assert.equal(u.read().queuedAction,null);
});
test('queued intent is discarded if fresh status denies range or session closes',async()=>{
 const f=fixture(),u=f.ui;
 await u.frame(0);await u.frame(75);
 assert.deepEqual(await u.begin('gather'),{ok:true,queued:true});
 f.setStatus({inRange:false});
 await u.frame(200);await u.frame(275);
 assert.equal(f.calls.filter(c=>c[0]==='begin').length,0);
 assert.equal(u.read().queuedAction,null);
 assert.equal(u.read().error,'resource-action-no-longer-available');
 const g=fixture();await g.ui.frame(0);await g.ui.frame(75);
 assert.deepEqual(await g.ui.begin('gather'),{ok:true,queued:true});
 g.ui.close();assert.equal(await g.ui.frame(150),false);
 assert.equal(g.calls.filter(c=>c[0]==='begin').length,0);
});

test('focus-driven movement release preserves queued action but real blur cancels it',async()=>{
 const f=fixture(),u=f.ui;
 await u.frame(0);await u.frame(75);
 assert.deepEqual(await u.begin('gather'),{ok:true,queued:true});
 assert.equal(u.move(0,0,false),true);
 assert.equal(u.read().queuedAction,'gather');
 await u.frame(150);
 assert.deepEqual(f.calls.filter(c=>c[0]==='begin'),[['begin','gather']]);
 const g=fixture();await g.ui.frame(0);await g.ui.frame(75);
 assert.deepEqual(await g.ui.begin('gather'),{ok:true,queued:true});
 g.ui.blur();
 assert.equal(g.ui.read().queuedAction,null);
 await g.ui.frame(200);
 assert.equal(g.ui.read().error,'resource-action-cancelled');
 assert.equal(g.calls.filter(c=>c[0]==='begin').length,0);
});
test('explicit begin denial remains visible after successful background reads',async()=>{
 const f=fixture(),u=f.ui;
 f.transport.begin=async()=>({ok:false,reason:'unverified-resource-contact'});
 await u.frame(0);await u.frame(75);await u.frame(150);
 assert.equal((await u.begin('gather')).ok,false);
 await u.frame(225);await u.frame(300);
 assert.equal(u.read().error,'unverified-resource-contact');
 assert.ok(u.read().actions.includes('gather'));
});

test('pending resource activity polls status without competing inventory reads',async()=>{
 const f=fixture(),u=f.ui;
 await u.frame(0);await u.frame(75);await u.frame(150);
 assert.equal((await u.begin('gather')).ok,true);
 f.setStatus({pendingAction:'gather'});
 for(let t=225;t<=825;t+=75)await u.frame(t);
 assert.equal(f.calls.filter(c=>c[0]==='inspect').length,1);
 assert.equal(u.read().inventory,null);
 f.setStatus({pendingAction:null,completion:{ok:false,reason:'gathering-interrupted'}});
 for(let t=900;t<=1200;t+=75)await u.frame(t);
 assert.equal(f.calls.filter(c=>c[0]==='inspect').length,2);
 assert.equal(u.read().state.completion.reason,'gathering-interrupted');
 assert.equal(u.read().inventory.materials.wood,0);
 assert.ok(u.read().actions.includes('gather'));
});
