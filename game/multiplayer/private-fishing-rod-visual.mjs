// Lightweight, render-only rod and reel prop for the dedicated admitted rig.
// No item ownership, catch authority, physics, or client timer is inferred.
export function createPrivateFishingRod({T,character,rig}={}){
 const normalize=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
 let hand,forearm;
 rig.traverse(b=>{
  if(!b.isBone)return;
  if(normalize(b.name)==='mixamorig righthand'.replace(/ /g,''))hand=b;
  if(normalize(b.name)==='mixamorig rightforearm'.replace(/ /g,''))forearm=b;
 });
 if(!hand||!forearm||hand.parent!==forearm)throw Error('Fishing rod grip chain unavailable');
 const group=new T.Group(),resources=[];
 group.name='PrivateFishingRod';
 const origin=new T.Vector3(),elbow=new T.Vector3(),tip=new T.Vector3(),axis=new T.Vector3(),up=new T.Vector3(0,1,0),worldTipScratch=new T.Vector3();
 let closed=false;
 function hide(){if(group.parent)group.parent.remove(group)}
 function close(){
  if(closed)return;closed=true;hide();
  for(const child of [...group.children])group.remove(child);
  for(const resource of resources.splice(0))resource.dispose();
 }
 function mesh(geometry,material,x,y,z){
  resources.push(geometry);
  const m=new T.Mesh(geometry,material);m.position.set(x,y,z);group.add(m);return m;
 }
 try{
  const shaft=new T.MeshStandardMaterial({color:0x483321,roughness:.75});resources.push(shaft);
  const reel=new T.MeshStandardMaterial({color:0xb0a382,metalness:.5,roughness:.4});resources.push(reel);
  mesh(new T.CylinderGeometry(.004,.012,1,8),shaft,0,.5,0);
  mesh(new T.CylinderGeometry(.018,.018,.14,8),shaft,0,.07,0);
  const spool=mesh(new T.CylinderGeometry(.035,.035,.022,10),reel,.028,.15,0);spool.rotation.z=Math.PI/2;
  function frame(active){
   if(closed)return false;
   if(!active){hide();return true}
   character.updateWorldMatrix(true,true);
   hand.getWorldPosition(origin);forearm.getWorldPosition(elbow);
   axis.copy(origin).sub(elbow);
   if(!Number.isFinite(axis.lengthSq())||axis.lengthSq()<1e-8){hide();return false}
   axis.normalize();tip.copy(origin).addScaledVector(axis,1.25);
   character.worldToLocal(origin);character.worldToLocal(tip);
   axis.copy(tip).sub(origin);const length=axis.length();
   if(!Number.isFinite(length)||length<1e-8){hide();return false}
   group.position.copy(origin);group.quaternion.setFromUnitVectors(up,axis.normalize());group.scale.setScalar(length);
   if(!group.parent)character.add(group);
   return true;
  }
  function worldTip(){
   if(closed||!group.parent)return null;
   group.updateWorldMatrix(true,false);
   return group.localToWorld(worldTipScratch.set(0,1,0));
  }
  return Object.freeze({frame,close,worldTip});
 }catch(error){close();throw error}
}
