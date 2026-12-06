import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPrivateFishingCharacter} from './private-fishing-client-controls-character.mjs';
function fixture(){
 const calls=[],character={visible:true,position:{set(...p){calls.push(['position',...p])}}};
 const action={reset(){return this},setLoop(){return this},play(){calls.push(['play']);return this},stop(){calls.push(['stop'])}};
 const mixer={clipAction(c){calls.push(['clip',c.name]);return action},update(dt){calls.push(['update',dt])},stopAllAction(){calls.push(['stopAll'])}};
 const options={character,position:{x:2,y:5,z:3},site:{x:0,y:5,z:3},footOffset:.2,mixer,
  clip:{name:'NPC_Fish',duration:3.2,tracks:[{}]},loopRepeat:2201,dispose:()=>calls.push(['dispose'])};
 return {calls,character,options,make:()=>bindPrivateFishingCharacter(options)};
}
test('fixed admitted position and confirmed waiting/bite drive existing fishing clip, not queued input',()=>{
 const f=fixture(),a=f.make();
 a.frame({phase:'idle',queued:'begin'},0);assert.equal(a.audit().clipName,null);
 assert.deepEqual(f.calls[0],['position',2,5.2,3]);
 a.frame({phase:'waiting'},100);assert.equal(a.audit().clipName,'NPC_Fish');
 a.frame({phase:'bite'},150);assert.equal(a.audit().seconds,.05);
 a.frame({phase:'bite'},1000);assert.ok(Math.abs(a.audit().seconds-.15)<1e-9);
 assert.equal(f.calls.filter(c=>c[0]==='play').length,1);
 a.frame({phase:'idle',catchResult:{pending:false}},1100);
 assert.equal(a.audit().clipName,null);assert.equal(f.character.visible,true);
 a.frame({closed:true},1200);a.close();
 assert.equal(f.character.visible,false);assert.equal(f.calls.filter(c=>c[0]==='dispose').length,1);
});
test('invalid spawn, clip and frame clock fail closed',()=>{
 const f=fixture();
 assert.throws(()=>bindPrivateFishingCharacter({...f.options,position:{x:100,y:5,z:3}}));
 assert.throws(()=>bindPrivateFishingCharacter({...f.options,clip:{name:'NPC_Farm',duration:1,tracks:[{}]}}));
 const a=f.make();a.frame({phase:'waiting'},100);
 assert.equal(a.frame({phase:'waiting'},99),false);assert.equal(a.audit().closed,true);
 assert.equal(f.character.visible,false);
});

import {buildPrivateFishingBank,createPrivateFishingBank} from './private-fishing-bank-scene.mjs';
import {authoredJarrellFreshwaterFishingSites,sampleJarrellTerrain} from './jarrell-terrain-reference.mjs';
test('bounded bank mesh uses the exact authored terrain vertices and diagonal',()=>{
 for(const site of authoredJarrellFreshwaterFishingSites()){
  const patch=buildPrivateFishingBank(site);
  assert.equal(patch.vertices.length,81*3);assert.equal(patch.indices.length,128*3);
  assert.deepEqual(patch.indices.slice(0,6),[0,9,1,1,9,10]);
  for(let i=0;i<patch.vertices.length;i+=3){const [x,y,z]=patch.vertices.slice(i,i+3);assert.equal(y,sampleJarrellTerrain(x,z));}
  assert.ok(patch.vertices.some((y,i)=>i%3===1&&y<0));
  assert.throws(()=>buildPrivateFishingBank({...site,x:site.x+1}));
 }
});

test('fishing bank detaches and disposes once using legacy scene graph methods',()=>{
 const disposed=[];
 class Group{
  constructor(){this.children=[];this.parent=null;}
  add(child){this.children.push(child);child.parent=this;}
  remove(child){this.children=this.children.filter(x=>x!==child);child.parent=null;}
 }
 class Resource{dispose(){disposed.push(this)}}
 class Geometry extends Resource{setAttribute(){}setIndex(){}computeVertexNormals(){}}
 class Mesh{constructor(){this.parent=null;this.rotation={};this.position={set(){}}}}
 const T={Group,BufferGeometry:Geometry,PlaneGeometry:Geometry,Float32BufferAttribute:class{},
  MeshStandardMaterial:Resource,Mesh};
 const scene=new Group(),bank=createPrivateFishingBank({T,site:authoredJarrellFreshwaterFishingSites()[0]});
 scene.add(bank.group);assert.equal(bank.group.children.length,2);
 bank.close();bank.close();
 assert.equal(bank.group.parent,null);assert.equal(bank.group.children.length,0);
 assert.equal(scene.children.length,0);assert.equal(disposed.length,4);
});

test('moving character follows only a confirmed coordinate and hides unavailable or out-of-region projection',()=>{
 const f=fixture(),a=f.make();
 a.frame({phase:'idle',movement:true,position:null},0);
 assert.equal(a.audit().visible,false);
 a.frame({phase:'idle',movement:true,position:{x:2.5,y:5.1,z:3}},50);
 assert.deepEqual(a.audit().position,{x:2.5,y:5.1,z:3});
 assert.equal(a.audit().visible,true);
 assert.deepEqual(f.calls.at(-1),['position',2.5,5.1+.2,3]);
 a.frame({phase:'idle',movement:true,position:{x:9,y:5,z:3}},100);
 assert.equal(a.audit().visible,false);
 assert.deepEqual(a.audit().position,{x:2.5,y:5.1,z:3});
});

test('walk clip requires newly confirmed displacement during a held movement transaction',()=>{
 const f=fixture(),a=bindPrivateFishingCharacter({...f.options,walkClip:{name:'NPC_BankWalk',duration:.8,tracks:[{}]}});
 const p={x:2,y:5,z:3},v={phase:'idle',movement:true,held:{x:1,z:0},motion:'walking'};
 a.frame({...v,position:p},0);assert.equal(a.audit().clipName,null);
 const next={...p,x:2.4};
 a.frame({...v,position:next},100);assert.equal(a.audit().clipName,'NPC_BankWalk');
 a.frame({...v,position:next},150);assert.equal(a.audit().seconds,.05);
 assert.deepEqual(a.audit().position,next);
 a.frame({...v,position:next},551);assert.equal(a.audit().clipName,null);
 const advanced={...next,x:2.8};
 a.frame({...v,position:advanced},600);assert.equal(a.audit().clipName,'NPC_BankWalk');
 a.frame({...v,position:advanced,held:null},610);assert.equal(a.audit().clipName,null);
 a.frame({...v,position:advanced},620);assert.equal(a.audit().clipName,null);
 a.frame({...v,position:advanced,phase:'waiting'},650);assert.equal(a.audit().clipName,'NPC_Fish');
 a.frame({...v,position:null,phase:'idle'},700);assert.equal(a.audit().clipName,null);
 assert.equal(a.audit().visible,false);
 a.close();assert.equal(f.calls.filter(c=>c[0]==='dispose').length,1);
});

import {selectPrivateFishingFloat} from './private-fishing-line-visual.mjs';
import {sampleJarrellWaterBody,sampleJarrellGround} from './jarrell-terrain-reference.mjs';
test('float targets are deterministic, authored submerged freshwater and inside the rendered patch',()=>{
 let count=0;
 for(const site of authoredJarrellFreshwaterFishingSites()){
  const target=selectPrivateFishingFloat(site);
  assert.deepEqual(target,selectPrivateFishingFloat(site));
  assert.throws(()=>selectPrivateFishingFloat({...site,x:site.x+1}));
  if(!target)continue;
  count++;assert.equal(Object.isFrozen(target),true);
  assert.equal(sampleJarrellWaterBody(target.x,target.z).id,site.id);
  assert.ok(sampleJarrellGround(target.x,target.z)<=-.25);
  assert.equal(target.y,.08);
  const patch=buildPrivateFishingBank(site);
  assert.ok(target.x>patch.x0&&target.x<patch.x0+patch.size&&target.z>patch.z0&&target.z<patch.z0+patch.size);
 }
 assert.ok(count>0,'at least one authored bank must contain a visible freshwater target');
});

test('acknowledged reel plays once, expires, cancels on new action and never replays recovery',()=>{
 const f=fixture(),a=bindPrivateFishingCharacter({...f.options,reelClip:{name:'NPC_BankReel',duration:.65,tracks:[{}]}});
 const caught={phase:'idle',catchResult:{pending:false,completionId:'fixture_completion_0001'}};
 a.frame({phase:'bite',queued:'reel',reelPresentation:0},0);
 assert.equal(a.audit().clipName,'NPC_Fish');
 a.frame({...caught,reelPresentation:0},100);assert.equal(a.audit().clipName,null);
 a.frame({...caught,reelPresentation:1},200);assert.equal(a.audit().clipName,'NPC_BankReel');
 a.frame({...caught,reelPresentation:1},250);assert.equal(a.audit().seconds,.05);
 a.frame({...caught,reelPresentation:1},850);assert.equal(a.audit().clipName,null);
 a.frame({...caught,reelPresentation:1},900);assert.equal(a.audit().clipName,null);
 a.frame({...caught,reelPresentation:2},1000);assert.equal(a.audit().clipName,'NPC_BankReel');
 a.frame({...caught,reelPresentation:2,queued:'begin'},1010);assert.equal(a.audit().clipName,null);
 a.frame({...caught,reelPresentation:2},1020);assert.equal(a.audit().clipName,null);
 a.frame({...caught,reelPresentation:3,movement:true,position:null},1030);
 a.frame({...caught,reelPresentation:3},1040);assert.equal(a.audit().clipName,null);
 assert.equal(f.calls.filter(c=>c[0]==='clip'&&c[1]==='NPC_BankReel').length,2);
 a.close();assert.equal(f.calls.filter(c=>c[0]==='dispose').length,1);
});

test('confirmed sprint presentation plays once, expires and yields immediately to new action',()=>{
 const f=fixture(),a=bindPrivateFishingCharacter({...f.options,sprintClip:{name:'NPC_BankSprint',duration:.36,tracks:[{}]}});
 const v={phase:'idle',movement:true,position:{x:2,y:5,z:3}};
 a.frame({...v,motion:'walking',sprint:true,sprintPresentation:0},0);assert.equal(a.audit().clipName,null);
 a.frame({...v,position:{x:3,y:5,z:3},sprintPresentation:1},100);
 assert.equal(a.audit().clipName,'NPC_BankSprint');
 assert.deepEqual(a.audit().position,{x:3,y:5,z:3});
 const landed={...v,position:{x:3,y:5,z:3},sprintPresentation:1};
 a.frame(landed,150);assert.equal(a.audit().seconds,.05);
 a.frame(landed,460);assert.equal(a.audit().clipName,null);
 a.frame(landed,500);assert.equal(a.audit().clipName,null);
 a.frame({...landed,sprintPresentation:2},550);assert.equal(a.audit().clipName,'NPC_BankSprint');
 a.frame({...landed,sprintPresentation:2,queued:'begin'},560);assert.equal(a.audit().clipName,null);
 a.frame({...landed,sprintPresentation:2},580);assert.equal(a.audit().clipName,null);
 a.frame({...landed,sprintPresentation:3,position:null},600);
 a.frame({...landed,sprintPresentation:3},620);assert.equal(a.audit().clipName,null);
 assert.equal(f.calls.filter(c=>c[0]==='clip'&&c[1]==='NPC_BankSprint').length,2);
 a.close();
});
