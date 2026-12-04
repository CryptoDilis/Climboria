import test from 'node:test';
import assert from 'node:assert/strict';
import {mountPrivateResourceScene} from './private-resource-client-controls-scene.mjs';

test('resource host rejects a shared character before touching scene or transport',()=>{
 const scene={add(){throw Error('must not attach')},remove(){throw Error('must not remove')}};
 const rig={};
 const character={parent:scene,traverse(fn){fn(rig)}};
 let closed=0;
 assert.throws(()=>mountPrivateResourceScene({root:{},scene,character,rig,draw(){},transport:{close(){closed++}}}),/unattached/);
 assert.equal(closed,0);
});
test('resource host rejects an unrelated animation rig before touching scene or transport',()=>{
 const scene={add(){throw Error('must not attach')},remove(){throw Error('must not remove')}};
 const character={parent:null,traverse(fn){fn(this)}};
 let closed=0;
 assert.throws(()=>mountPrivateResourceScene({root:{},scene,character,rig:{},draw(){},transport:{close(){closed++}}}),/must belong/);
 assert.equal(closed,0);
});
