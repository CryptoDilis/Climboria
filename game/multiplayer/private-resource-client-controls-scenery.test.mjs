import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleJarrellGround} from './jarrell-terrain-reference.mjs';
import {createPrivateResourceScenery} from './private-resource-client-controls-scenery.mjs';

function fixture(){
 const allocated=[];
 class Node{
  constructor(){this.children=[];this.parent=null;this.visible=true;this.rotation={};this.scale={};
   this.position={set(x,y,z){Object.assign(this,{x,y,z})}}}
  add(n){this.children.push(n);n.parent=this}
  remove(n){this.children=this.children.filter(c=>c!==n);n.parent=null}
 }
 class Geometry{
  constructor(){this.attributes={};this.disposals=0;allocated.push(this)}
  setAttribute(k,v){this.attributes[k]=v}
  setIndex(indices){this.indices=indices}
  computeVertexNormals(){}
  dispose(){this.disposals++}
 }
 class Material{
  constructor({color}){this.disposals=0;this.color={value:color,setHex(v){this.value=v}};allocated.push(this)}
  dispose(){this.disposals++}
 }
 class Mesh extends Node{constructor(geometry,material){super();this.geometry=geometry;this.material=material}}
 class Attribute{constructor(array,size){this.array=array;this.count=array.length/size}}
 const T={Group:Node,Mesh,BufferGeometry:Geometry,Float32BufferAttribute:Attribute,CylinderGeometry:Geometry,BoxGeometry:Geometry,MeshLambertMaterial:Material};
 const scene=new Node(),visual=createPrivateResourceScenery({T,scene});
 return {scene,visual,allocated};
}
const view=(site,inventory)=>({closed:false,state:{site},inventory});
const bag=(woodReady,plot='empty')=>({woodReady,plot});
test('forest patch uses exact authored grid and retains physical log while depleted or pending',()=>{
 const {scene,visual,allocated}=fixture();
 assert.equal(visual.audit().visible,false);
 assert.equal(visual.render(view('forest-log',bag(true))),true);
 const g=scene.children[0].children[0].geometry,positions=g.attributes.position.array;
 assert.ok(g.attributes.position.count>=169);
 for(let i=0;i<positions.length;i+=3)
  assert.equal(positions[i+1],sampleJarrellGround(positions[i],positions[i+2]));
 const cols=new Set(positions.filter((_,i)=>i%3===0)).size;
 assert.deepEqual(g.indices.slice(0,6),[0,cols,1,1,cols,cols+1]);
 assert.equal(visual.audit().resourceState,'ready');
 assert.equal(visual.audit().logVisible,true);
 const log=scene.children[0].children[1];
 const ready=log.material.color.value;
 visual.render(view('forest-log',bag(false)));
 assert.equal(visual.audit().resourceState,'depleted');
 assert.equal(visual.audit().logVisible,true);
 assert.notEqual(log.material.color.value,ready);
 visual.render(view('forest-log',null));
 assert.equal(visual.audit().resourceState,null);
 assert.equal(visual.audit().logVisible,true);
 visual.close();visual.close();
 assert.equal(scene.children.length,0);
 assert.ok(allocated.every(x=>x.disposals===1));
});
test('crop visuals use only inspected empty, growing and ripe stages and close on session end',()=>{
 const {scene,visual,allocated}=fixture();
 visual.render(view('farm-plot',bag(true)));
 assert.equal(visual.audit().plotVisible,true);
 assert.equal(visual.audit().visiblePlants,0);
 visual.render(view('farm-plot',bag(true,'growing')));
 assert.equal(visual.audit().visiblePlants,9);
 const plant=scene.children[0].children[2],growing=plant.scale.y;
 visual.render(view('farm-plot',bag(true,'ripe')));
 assert.equal(visual.audit().resourceState,'ripe');
 assert.ok(plant.scale.y>growing);
 visual.render(view('farm-plot',null));
 assert.equal(visual.audit().visiblePlants,0);
 assert.equal(visual.audit().plotVisible,true);
 visual.render(view('farm-plot',bag(true)));
 assert.equal(visual.audit().resourceState,'empty');
 assert.equal(visual.render(view('forest-log',bag(true))),false);
 assert.equal(visual.audit().visible,false);
 assert.equal(visual.render({closed:true}),false);
 assert.equal(visual.audit().closed,true);
 assert.equal(visual.render(view('farm-plot',bag(true))),false);
 assert.ok(allocated.every(x=>x.disposals===1));
});
