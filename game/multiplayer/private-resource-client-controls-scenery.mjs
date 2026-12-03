import {sampleJarrellGround,authoredJarrellForestColliderCandidates} from './jarrell-terrain-reference.mjs';

// Private visual-only resource region. Reuse the authored five-unit terrain
// triangles and existing log location. No collision, reward or world writes.
const SITES=Object.freeze({'forest-log':{x:0,z:697},'farm-plot':{x:552,z:322}});
const STEP=5;
export function createPrivateResourceScenery({T,scene}={}){
 if(!T||typeof scene?.add!=='function'||typeof scene.remove!=='function')
  throw Error('Dedicated resource scene required');
 const group=new T.Group();group.name='Private resource scenery';group.visible=false;scene.add(group);
 const geometries=new Set(),materials=new Set();
 let site=null,ground=null,log=null,soil=null,plants=[],plantMaterial=null,closed=false,resourceState=null;
 function mesh(geometry,material,parent=group){
  geometries.add(geometry);materials.add(material);
  const object=new T.Mesh(geometry,material);parent.add(object);return object;
 }
 function terrain(center){
  const x0=Math.floor((center.x-30)/STEP)*STEP,z0=Math.floor((center.z-30)/STEP)*STEP;
  const x1=Math.ceil((center.x+30)/STEP)*STEP,z1=Math.ceil((center.z+30)/STEP)*STEP;
  const vertices=[],indices=[],cols=(x1-x0)/STEP+1,rows=(z1-z0)/STEP+1;
  for(let iz=0;iz<rows;iz++)for(let ix=0;ix<cols;ix++){
   const x=x0+ix*STEP,z=z0+iz*STEP,y=sampleJarrellGround(x,z);
   if(!Number.isFinite(y))throw Error('Missing authored resource terrain sample');
   vertices.push(x,y,z);
  }
  for(let iz=0;iz<rows-1;iz++)for(let ix=0;ix<cols-1;ix++){
   const a=iz*cols+ix,b=a+1,c=a+cols,d=c+1;
   // The same diagonal and upward winding as the authored ground sampler.
   indices.push(a,c,b,b,c,d);
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  return mesh(geo,new T.MeshLambertMaterial({color:site==='forest-log'?0x435b36:0x697b44}));
 }
 function initialize(next){
  site=next;const center=SITES[site];ground=terrain(center);
  if(site==='forest-log'){
   const node=authoredJarrellForestColliderCandidates().find(c=>c.kind==='fallenLog'&&c.x===center.x&&c.z===center.z);
   if(!node)throw Error('Missing authored fallen log');
   log=mesh(new T.CylinderGeometry(.32,.38,node.r*1.8,10),new T.MeshLambertMaterial({color:0x795438}));
   log.rotation.z=Math.PI/2;log.position.set(node.x,sampleJarrellGround(node.x,node.z)+.36,node.z);
   log.visible=true;
  }else{
   soil=mesh(new T.BoxGeometry(1.7,.08,1.7),new T.MeshLambertMaterial({color:0x66503a}));
   soil.position.set(center.x,sampleJarrellGround(center.x,center.z)+.04,center.z);
   const geo=new T.CylinderGeometry(.055,.075,.65,5);
   plantMaterial=new T.MeshLambertMaterial({color:0x81ad45});
   for(const dx of [-.52,0,.52])for(const dz of [-.52,0,.52]){
    const p=mesh(geo,plantMaterial);p.position.set(center.x+dx,0,center.z+dz);p.visible=false;plants.push(p);
   }
  }
 }
 function hideResource(){
  if(log)log.material.color.setHex(0x68635a);for(const p of plants)p.visible=false;
  resourceState=null;
 }
 function render(view){
  if(closed)return false;
  if(view?.closed===true){close();return false}
  const s=view?.state,b=view?.inventory;
  if(!s||!Object.hasOwn(SITES,s.site)||(site!==null&&site!==s.site)){
   group.visible=false;hideResource();return false;
  }
  if(!site){try{initialize(s.site)}catch(error){close();throw error}}
  group.visible=true;
  // Keep fixed physical scenery present even when depleted or reconciling.
  // Do not imply resource availability or crop stage without a server read.
  if(!b||typeof b.woodReady!=='boolean'||!['empty','growing','ripe'].includes(b.plot)){
   hideResource();return true;
  }
  const next=log?(b.woodReady?'ready':'depleted'):b.plot;
  if(next===resourceState)return true;
  resourceState=next;
  if(log){log.material.color.setHex(b.woodReady?0x795438:0x49443e)}
  else{
   const scale=b.plot==='ripe'?1:b.plot==='growing'?.4:0;
   plantMaterial.color.setHex(b.plot==='ripe'?0xe1bc5e:0x81ad45);
   for(const p of plants){
    p.visible=scale>0;p.scale.y=Math.max(.01,scale);
    p.position.y=sampleJarrellGround(p.position.x,p.position.z)+.08+.325*scale;
   }
  }
  return true;
 }
 function close(){
  if(closed)return;closed=true;group.visible=false;hideResource();scene.remove(group);
  for(const geo of geometries)geo.dispose();for(const mat of materials)mat.dispose();
  geometries.clear();materials.clear();
 }
 function audit(){
  return Object.freeze({closed,site,attached:group.parent===scene,visible:group.visible,
   terrainVertices:ground?.geometry?.attributes?.position?.count??0,
   logVisible:!!log?.visible&&group.visible,plotVisible:!!soil?.visible&&group.visible,
   visiblePlants:group.visible?plants.filter(p=>p.visible).length:0,resourceState});
 }
 return Object.freeze({render,close,audit});
}
