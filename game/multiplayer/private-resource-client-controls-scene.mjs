import {mountPrivateResourcePanel} from './private-resource-client-controls-panel.mjs';
import {createPrivateResourceCharacterProjection} from './private-resource-client-controls-projection.mjs';
import {createPrivateResourceScenery} from './private-resource-client-controls-scenery.mjs';
import {createPrivateResourceActivityAnimation} from './private-resource-client-controls-animation.mjs';

// A dedicated private scene host, using an already admitted transport.
// The host supplies an unattached character root and its own scene, renderer
// and rig. Never pass the live public player or share production inventory.
const activeRoots=new WeakSet();
const activeScenes=new WeakSet();
const activePanels=new WeakSet();
export function mountPrivateResourceScene({T,root,scene,character,rig,footOffset,transport,draw,clock=()=>performance.now()}={}){
 if(!root||typeof root!=='object'||typeof scene?.add!=='function'||typeof scene.remove!=='function'||character?.parent!==null||
    typeof character.traverse!=='function'||!rig||typeof draw!=='function'||typeof clock!=='function'||
    activeRoots.has(character)||activeScenes.has(scene)||activePanels.has(root))
  throw Error('Dedicated unattached resource character and scene required');
 let containsRig=false;
 character.traverse(node=>{if(node===rig)containsRig=true});
 if(!containsRig)throw Error('Resource animation rig must belong to the dedicated character');
 activeRoots.add(character);activeScenes.add(scene);activePanels.add(root);
 let projection,scenery,animation,panel,closed=false,attached=false;
 function cleanup(){
  if(closed)return;
  closed=true;
  try{projection?.close()}finally{
   try{animation?.close()}finally{
    try{scenery?.close()}finally{
     try{if(attached)scene.remove(character)}finally{
      activeRoots.delete(character);activeScenes.delete(scene);activePanels.delete(root);attached=false;
     }
    }
   }
  }
 }
 function render(view){
  try{
   if(view.closed)cleanup();
   else{
    projection.render(view);scenery.render(view);animation.frame(view,clock());
   }
   draw(Object.freeze({view,scenery:scenery.audit(),animation:animation.audit()}));
  }catch(error){
   try{cleanup()}finally{transport.close()}
   throw error;
  }
 }
 try{
  projection=createPrivateResourceCharacterProjection({root:character,footOffset});
  scenery=createPrivateResourceScenery({T,scene});
  animation=createPrivateResourceActivityAnimation({T,root:rig});
  scene.add(character);attached=true;
  panel=mountPrivateResourcePanel({root,transport,renderView:render});
 }catch(error){
  try{cleanup()}finally{transport?.close?.()}
  throw error;
 }
 function close(){
  try{panel.close()}finally{cleanup()}
 }
 return Object.freeze({close,read:panel.read,scenery:scenery.audit,animation:animation.audit,
  audit:()=>Object.freeze({closed,attached:character.parent===scene})});
}
