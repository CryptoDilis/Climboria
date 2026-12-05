import {authoredJarrellFreshwaterFishingSites,sampleJarrellWaterBody,sampleJarrellGround} from './jarrell-terrain-reference.mjs';

// Render-only float placement within the same bounded five-unit terrain patch.
// The target cannot authorize a cast, change the bite clock or grant inventory.
export function selectPrivateFishingFloat(site){
 const authored=authoredJarrellFreshwaterFishingSites().find(s=>s.id===site?.id);
 if(!authored||['x','y','z'].some(k=>site[k]!==authored[k]))throw Error('Authored fishing site required');
 const x0=Math.floor(site.x/5)*5-20,z0=Math.floor(site.z/5)*5-20;
 let best=null,dist=Infinity;
 for(let x=x0+.5;x<=site.x-3;x+=1)for(let z=site.z-5;z<=site.z+5;z+=1){
  if(z<=z0||z>=z0+40)continue;
  const water=sampleJarrellWaterBody(x,z),ground=sampleJarrellGround(x,z);
  if(water?.id!==site.id||water.kind!=='freshwater'||water.surfaceY!==0||!Number.isFinite(ground)||ground>-.25)continue;
  const d=(x-site.x)**2+(z-site.z)**2;
  if(d<dist){dist=d;best={x,y:.08,z}}
 }
 return best?Object.freeze(best):null;
}
export function createPrivateFishingLine({T,scene,site}={}){
 const target=selectPrivateFishingFloat(site);
 const group=new T.Group(),resources=[];
 group.name='PrivateFishingLine';
 let closed=false;
 function hide(){if(group.parent)group.parent.remove(group)}
 function close(){
  if(closed)return;closed=true;hide();
  for(const child of [...group.children])group.remove(child);
  let failure=null;
  for(const r of resources.splice(0)){try{r.dispose()}catch(e){failure??=e}}
  if(failure)throw failure;
 }
 try{
  const geometry=new T.BufferGeometry();resources.push(geometry);
  const points=new T.Float32BufferAttribute(new Float32Array(6),3);
  geometry.setAttribute('position',points);
  const material=new T.LineBasicMaterial({color:0xd8d6c9,transparent:true,opacity:.85});resources.push(material);
  const line=new T.Line(geometry,material);line.frustumCulled=false;group.add(line);
  const floatGeometry=new T.SphereGeometry(.09,8,6);resources.push(floatGeometry);
  const floatMaterial=new T.MeshStandardMaterial({color:0xe16c39,roughness:.55});resources.push(floatMaterial);
  const float=new T.Mesh(floatGeometry,floatMaterial);float.name='PrivateFishingFloat';group.add(float);
  const start=new T.Vector3(),end=new T.Vector3();
  function frame(tip){
   if(closed)return false;
   if(!target||!tip||!['x','y','z'].every(k=>Number.isFinite(tip[k])&&Math.abs(tip[k])<50000)){hide();return false}
   start.copy(tip);end.set(target.x,target.y,target.z);
   scene.worldToLocal(start);scene.worldToLocal(end);
   points.setXYZ(0,start.x,start.y,start.z);points.setXYZ(1,end.x,end.y,end.z);points.needsUpdate=true;
   float.position.copy(end);
   if(!group.parent)scene.add(group);
   return true;
  }
  return Object.freeze({frame,close});
 }catch(error){close();throw error}
}
