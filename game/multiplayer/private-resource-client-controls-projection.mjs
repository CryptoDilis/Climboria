// Render-only projection for the two bounded private resource sites.
// Never bind the public player, inventory, save, or combat state.
const SITES=Object.freeze({'forest-log':{x:0,z:697},'farm-plot':{x:552,z:322}});
export function createPrivateResourceCharacterProjection({root,footOffset=0}={}){
 if(typeof root?.position?.set!=='function'||!Number.isFinite(footOffset)||Math.abs(footOffset)>10)
  throw Error('Dedicated resource character root required');
 let closed=false,site=null;
 root.visible=false;
 function render(view){
  if(closed)return false;
  if(view?.closed===true){close();return false}
  const s=view?.state,p=s?.position;
  if(!s||!Object.hasOwn(SITES,s.site)||!p||![p.x,p.y,p.z].every(Number.isFinite)||
   Math.abs(p.y)>=50000||(site!==null&&site!==s.site)){
   root.visible=false;return false;
  }
  const center=SITES[s.site];
  if(Math.abs(p.x-center.x)>30||Math.abs(p.z-center.z)>30){
   root.visible=false;return false;
  }
  site=s.site;
  root.position.set(p.x,p.y+footOffset,p.z);
  root.visible=true;
  return true;
 }
 function close(){closed=true;root.visible=false}
 return Object.freeze({render,close});
}
