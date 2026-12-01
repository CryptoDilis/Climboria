/**
 * Private bounded freshwater fishing contact candidate, derived from
 * authored Jarrell's Peak geometry. No public Worker import or approval.
 * Coastal docks, cave floors and raised pier decks are deliberately excluded.
 */
import {authoredJarrellFreshwaterFishingSites,sampleJarrellWaterBody} from './jarrell-terrain-reference.mjs';
import {createJarrellDryRegionPrototype} from './jarrell-dry-region-prototype.mjs';

const ROOM='jarrell-peak',RANGE=5,BOUNDS=8;
export function createJarrellFreshwaterFishingContact({siteId}={}){
 const site=authoredJarrellFreshwaterFishingSites().find(s=>s.id===siteId);
 if(!site)throw Error('Authored freshwater site required');
 const map=createJarrellDryRegionPrototype({roomId:ROOM,bounds:{
  minX:site.x-BOUNDS,maxX:site.x+BOUNDS,minZ:site.z-BOUNDS,maxZ:site.z+BOUNDS}});
 function verifyContact(point,requested,roomId){
  if(roomId!==ROOM||requested?.id!==site.id||requested.x!==site.x||requested.y!==site.y||requested.z!==site.z||
   !point||!['x','y','z'].every(k=>typeof point[k]==='number'&&Number.isFinite(point[k]))||
   Math.hypot(point.x-site.x,point.z-site.z)>RANGE)return false;
  if(sampleJarrellWaterBody(point.x,point.z)!==null)return false;
  const y=map.sampleWalkableGround(point.x,point.z,ROOM);
  return Number.isFinite(y)&&Math.abs(point.y-y)<=1e-6&&map.collision.clearMovement(point,point,ROOM)===true;
 }
 return Object.freeze({roomId:ROOM,sites:Object.freeze([site]),verifyContact,
  sampleWalkableGround:map.sampleWalkableGround,collision:map.collision,bounds:map.bounds,reviewedForProduction:false});
}
