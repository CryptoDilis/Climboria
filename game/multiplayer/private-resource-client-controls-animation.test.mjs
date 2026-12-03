import test from 'node:test';
import assert from 'node:assert/strict';
import {bindPrivateResourceActivityAnimation} from './private-resource-client-controls-animation.mjs';

function fixture(){
 const calls=[];
 const mixer={
  clipAction(clip){calls.push(['clip',clip.name]);return {
   reset(){calls.push(['reset']);return this},
   setLoop(...args){calls.push(['loop',...args]);return this},
   play(){calls.push(['play']);return this},
   stop(){calls.push(['stop']);return this}
  }},
  update(dt){calls.push(['update',dt])},stopAllAction(){calls.push(['stopAll'])}
 };
 const clips=['NPC_Gather','NPC_Farm'].map(name=>({name,duration:1.8,tracks:[{}]}));
 const animation=bindPrivateResourceActivityAnimation({mixer,clips,loopRepeat:2201,dispose:()=>calls.push(['dispose'])});
 return {animation,calls,mixer,clips};
}
const view=(site,pendingAction=null,queuedAction=null)=>({state:{site,pendingAction},queuedAction});
test('queued input never plays a clip; confirmed gather advances a bounded animation clock',()=>{
 const {animation:a,calls}=fixture();
 assert.equal(a.frame(view('forest-log',null,'gather'),0),true);
 assert.equal(a.audit().action,null);assert.deepEqual(calls,[]);
 assert.equal(a.frame(view('forest-log','gather'),20),true);
 assert.equal(a.audit().clipName,'NPC_Gather');
 a.frame(view('forest-log','gather'),30);
 assert.equal(a.audit().seconds,0);
 a.frame(view('forest-log','gather'),70);
 assert.equal(a.audit().seconds,.05);
 a.frame(view('forest-log','gather'),1000);
 assert.ok(Math.abs(a.audit().seconds-.15)<1e-9);
 assert.equal(calls.filter(c=>c[0]==='play').length,1);
 a.frame(view('forest-log'),1050);
 assert.equal(a.audit().action,null);assert.equal(calls.filter(c=>c[0]==='stop').length,1);
});
test('farm uses existing clip and stops on invalid site, completion or close',()=>{
 const {animation:a,calls}=fixture();
 a.frame(view('farm-plot','plant'),0);assert.equal(a.audit().clipName,'NPC_Farm');
 a.frame(view('farm-plot'),100);assert.equal(a.audit().action,null);
 a.frame(view('farm-plot','harvest'),200);assert.equal(a.audit().action,'harvest');
 assert.equal(a.frame(view('forest-log','gather'),300),false);
 assert.equal(a.audit().clipName,null);
 a.frame(view('farm-plot','clear'),400);assert.equal(a.audit().action,'clear');
 assert.equal(a.frame({closed:true},500),false);
 a.close();assert.equal(a.frame(view('farm-plot','plant'),600),false);
 assert.equal(calls.filter(c=>c[0]==='dispose').length,1);
 assert.equal(calls.filter(c=>c[0]==='stopAll').length,1);
});
test('clock regression closes mixer and missing or ambiguous clips fail construction',()=>{
 const {animation:a,mixer,clips}=fixture();
 a.frame(view('forest-log','gather'),50);
 assert.equal(a.frame(view('forest-log','gather'),49),false);
 assert.equal(a.audit().closed,true);
 assert.throws(()=>bindPrivateResourceActivityAnimation({mixer,clips:[clips[0]],loopRepeat:2201}));
 assert.throws(()=>bindPrivateResourceActivityAnimation({mixer,clips:[...clips,clips[0]],loopRepeat:2201}));
});
