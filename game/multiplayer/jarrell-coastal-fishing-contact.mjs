/**
 * Private coastal bank contact candidate. Uses actual authored marker geometry
 * and existing conservative exterior heightfield. Raised decks, posts, signs,
 * water and cave/coastal envelope are NOT authorized surfaces.
 */
import {authoredJarrellCoastalFishingSites,sampleJarrellWaterBody} from './jarrell-terrain-reference.mjs';
import {createJarrellDryRegionPrototype} from './jarrell-dry-region-prototype.mjs';
const ROOM='jarrell-peak',RANGE=5,BOUNDS=8,PAD=.4;
const finite=p=>p&&['x','y','z'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k]));
export function createJarrellCoastalFishingContact({siteId}={}){
 const authored=authoredJarrellCoastalFishingSites().find(s=>s.id===siteId);
 if(!authored)throw Error('Authored coastal site required');
 const {id,x,y,z}=authored,site=Object.freeze({id,x,y,z});
 const map=createJarrellDryRegionPrototype({roomId:ROOM,bounds:{minX:x-BOUNDS,maxX:x+BOUNDS,minZ:z-BOUNDS,maxZ:z+BOUNDS}});
 // Deck center is markerX-3, length 18, width 3.4. Reject whole
 // horizontal envelope, including posts and capsule padding. Also exclude
 // the nearby sign; no unsupported vertical surface is accepted.
 const blocked=[{minX:x-12,maxX:x+6,minZ:z-1.7,maxZ:z+1.7},
  {minX:x+1.2,maxX:x+2.8,minZ:z+1.2,maxZ:z+2.8}];
 function clearStructures(a,b){
  if(!finite(a)||!finite(b))return false;
  return !blocked.some(r=>Math.min(a.x,b.x)-PAD<=r.maxX&&Math.max(a.x,b.x)+PAD>=r.minX&&
   Math.min(a.z,b.z)-PAD<=r.maxZ&&Math.max(a.z,b.z)+PAD>=r.minZ);
 }
 function sampleWalkableGround(px,pz,room){
  const h=map.sampleWalkableGround(px,pz,room);
  if(!Number.isFinite(h)||sampleJarrellWaterBody(px,pz)!==null)return null;
  const p={x:px,y:h,z:pz};
  return clearStructures(p,p)?h:null;
 }
 const collision=Object.freeze({roomId:ROOM,clearMovement(a,b,room){
  return room===ROOM&&clearStructures(a,b)&&sampleWalkableGround(a.x,a.z,room)===a.y&&
   sampleWalkableGround(b.x,b.z,room)===b.y&&map.collision.clearMovement(a,b,room)===true;
 }});
 function verifyContact(point,requested,room){
  return room===ROOM&&requested?.id===id&&requested.x===x&&requested.y===y&&requested.z===z&&
   finite(point)&&Math.hypot(point.x-x,point.z-z)<=RANGE&&
   sampleWalkableGround(point.x,point.z,room)===point.y&&collision.clearMovement(point,point,room);
 }
 return Object.freeze({roomId:ROOM,sites:Object.freeze([site]),sampleWalkableGround,collision,verifyContact,
  bounds:map.bounds,reviewedForProduction:false});
}
