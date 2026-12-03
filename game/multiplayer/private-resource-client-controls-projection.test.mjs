import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateResourceCharacterProjection} from './private-resource-client-controls-projection.mjs';
function fixture(){
 const root={visible:true,position:{set(x,y,z){Object.assign(this,{x,y,z})}}};
 return {root,projection:createPrivateResourceCharacterProjection({root,footOffset:.25})};
}
const view=(site,x,y,z)=>({closed:false,state:{site,position:{x,y,z}}});
test('resource character uses authoritative coordinates and measured foot offset',()=>{
 const {root,projection}=fixture();
 assert.equal(root.visible,false);
 assert.equal(projection.render(view('forest-log',2,14,697)),true);
 assert.deepEqual([root.position.x,root.position.y,root.position.z],[2,14.25,697]);
 assert.equal(projection.render(view('forest-log',3,14.5,697)),true);
 assert.deepEqual([root.position.x,root.position.y,root.position.z],[3,14.75,697]);
});
test('out of bounds and changed site cannot project onto another region',()=>{
 const {root,projection}=fixture();
 assert.equal(projection.render(view('farm-plot',552,14,322)),true);
 assert.equal(projection.render(view('farm-plot',583,14,322)),false);
 assert.equal(root.visible,false);
 assert.equal(projection.render(view('forest-log',2,14,697)),false);
 assert.equal(projection.render(view('farm-plot',552,Infinity,322)),false);
 assert.equal(projection.render(view('farm-plot',552,14,322)),true);
 assert.equal(projection.render({closed:true}),false);
 assert.equal(root.visible,false);
 assert.equal(projection.render(view('farm-plot',552,14,322)),false);
});
test('invalid root or offset is rejected and unsynchronized view is hidden',()=>{
 assert.throws(()=>createPrivateResourceCharacterProjection({root:{},footOffset:0}));
 const {root,projection}=fixture();
 assert.equal(projection.render({state:null}),false);
 projection.close();projection.close();assert.equal(root.visible,false);
});
