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
 assert.deepEqual(u.read().actions,[],'inspect reply is still inside the rate window');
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
