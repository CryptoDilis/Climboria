import {authoredJarrellFreshwaterFishingSites,sampleJarrellTerrain} from './jarrell-terrain-reference.mjs';

// Bounded render-only patch. Identical five-unit grid and diagonal to authored
// exterior terrain. Water is a visual plane, not a swimming or collision proof.
export function buildPrivateFishingBank(site){
 const known=authoredJarrellFreshwaterFishingSites().find(s=>s.id===site?.id);
 if(!known||['x','y','z'].some(k=>known[k]!==site[k]))throw Error('Authored freshwater bank required');
 const step=5,n=8,x0=Math.floor(site.x/step)*step-20,z0=Math.floor(site.z/step)*step-20;
 const vertices=[],indices=[];
 for(let j=0;j<=n;j++)for(let i=0;i<=n;i++){
  const x=x0+i*step,z=z0+j*step,y=sampleJarrellTerrain(x,z);
  if(!Number.isFinite(y))throw Error('Invalid bank terrain');
  vertices.push(x,y,z);
 }
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;
  indices.push(a,c,b,b,c,d);
 }
 return Object.freeze({vertices:Object.freeze(vertices),indices:Object.freeze(indices),x0,z0,size:n*step});
}

export function createPrivateFishingBank({T,site}={}){
 const patch=buildPrivateFishingBank(site);
 const group=new T.Group(),resources=[];
 let closed=false;
 function close(){
  if(closed)return;closed=true;
  // Use the scene graph API supported by the shipped Three.js version.
  // Detach before disposing; release children even if one disposal fails.
  if(group.parent)group.parent.remove(group);
  let failure=null;
  for(const child of [...group.children])group.remove(child);
  for(const resource of resources.splice(0)){
   try{resource.dispose()}catch(error){failure??=error}
  }
  if(failure)throw failure;
 }
 try{
  const ground=new T.BufferGeometry();resources.push(ground);
  ground.setAttribute('position',new T.Float32BufferAttribute(patch.vertices,3));
  ground.setIndex(patch.indices.slice());ground.computeVertexNormals();
  const soil=new T.MeshStandardMaterial({color:0x817b48,roughness:1});resources.push(soil);
  const earth=new T.Mesh(ground,soil);earth.name='PrivateFishingBank';group.add(earth);
  const water=new T.PlaneGeometry(patch.size,patch.size);resources.push(water);
  const blue=new T.MeshStandardMaterial({color:0x28788d,roughness:.38});resources.push(blue);
  const surface=new T.Mesh(water,blue);surface.name='PrivateFishingWater';surface.rotation.x=-Math.PI/2;
  surface.position.set(patch.x0+patch.size/2,0,patch.z0+patch.size/2);group.add(surface);
  return Object.freeze({group,close});
 }catch(error){close();throw error}
}
