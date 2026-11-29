import {createJarrellDryRegionPrototype} from './jarrell-dry-region-prototype.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';

// These fixed private areas use authored terrain and server-ticked movement.
const CAMP_ROOM='preview-crafting-fixture', FORGE_ROOM='preview-weapon-enhancement-fixture', RANGE=5;
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{16,100}$/.test(v);
const deny=reason=>({ok:false,reason});

function createStationMovement({roomId,clock,resolveOwner,site,spawn,bounds,kind,requireRegistered=false}){
 const map=createJarrellDryRegionPrototype({roomId,bounds});
 const movement=new ServerGroundMovement({roomId,clock,spawn,collision:map.collision,sampleWalkableGround:map.sampleWalkableGround});
 const accounts=new Map();
 function current(s){
  if(!idOk(s))return null;
  const p=resolveOwner(s,roomId);
  if(requireRegistered&&(p?.registered!==true||p.actorType!=='player'))return null;
  return p?.sessionId===s&&p.roomId===roomId&&idOk(p.accountId)?p.accountId:null;
 }
 function verified(s){const a=accounts.get(s);return a&&a===current(s)?a:null;}
 function join(s){
  const a=current(s);if(!a||accounts.has(s))return deny('unverified-station-owner');
  const r=movement.join(s);
  if(r.ok){if(current(s)!==a){movement.disconnect(s);return deny('unverified-station-owner');}accounts.set(s,a);}
  return r;
 }
 function input(s,p){
  if(!verified(s))return deny('unverified-station-owner');
  // GroundMovement accepts direction and sequence, never world coordinates.
  return movement.input(s,p);
 }
 function tick(){
  for(const s of accounts.keys())if(!verified(s)){movement.disconnect(s);accounts.delete(s);}
  return movement.tick();
 }
 function station(s,r){
  if(r!==roomId)return null;
  const a=verified(s);if(!a)return null;
  const p=movement.trustedSnapshot(s,roomId);
  if(!p||p.serverId!==s||p.roomId!==roomId||Math.hypot(p.position.x-site.x,p.position.z-site.z)>=RANGE||verified(s)!==a)return null;
  return {sessionId:s,accountId:a,roomId,station:kind,inRange:true};
 }
 return Object.freeze({join,input,tick,disconnect:s=>{accounts.delete(s);return movement.disconnect(s);},
  suspendForDeath:s=>verified(s)?movement.suspendForDeath(s):false,
  resolveStation:station,reviewedForProduction:false});
}

export function createPrivateExpeditionStation({roomId,clock,resolveOwner,resolveLitFire}={}){
 if(roomId!==CAMP_ROOM||typeof clock!=='function'||typeof resolveOwner!=='function'||typeof resolveLitFire!=='function')
  throw Error('Explicit private station authority required');
 const station=createStationMovement({roomId,clock,resolveOwner,kind:'campfire',site:{x:-200,z:-170},
  spawn:{x:-207,z:-170},bounds:{minX:-212,maxX:-188,minZ:-182,maxZ:-158}});
 // Separate lit resolver for cooking. Proximity alone is not a burning fire.
 // Trusted fire source must be independently bound to this camp, session and account.
 function resolveLitStation(s,r){
  const proof=station.resolveStation(s,r);if(!proof)return null;
  const f=resolveLitFire(s,roomId),now=clock();
  if(!f||f.roomId!==roomId||f.sessionId!==s||f.accountId!==proof.accountId||f.siteId!=='expedition-camp'||
   f.lit!==true||!Number.isSafeInteger(now)||!Number.isSafeInteger(f.litAtMs)||!Number.isSafeInteger(f.expiresAtMs)||
   f.litAtMs<0||f.litAtMs>now||now>=f.expiresAtMs||station.resolveStation(s,r)?.accountId!==proof.accountId)return null;
  return proof;
 }
 return Object.freeze({...station,resolveLitStation});
}

export function createPrivateWeaponEnhancementStation({roomId,clock,resolveOwner}={}){
 if(roomId!==FORGE_ROOM||typeof clock!=='function'||typeof resolveOwner!=='function')
  throw Error('Explicit private forge authority required');
 return createStationMovement({roomId,clock,resolveOwner,kind:'forge',requireRegistered:true,
  site:{x:-34,z:-52},spawn:{x:-34,z:-60},bounds:{minX:-46,maxX:-22,minZ:-64,maxZ:-40}});
}

export function createPrivateRepairWorkbench({roomId,clock,resolveOwner}={}){
 if(roomId!==CAMP_ROOM||typeof clock!=='function'||typeof resolveOwner!=='function')
  throw Error('Explicit private repair workbench authority required');
 return createStationMovement({roomId,clock,resolveOwner,kind:'workbench',requireRegistered:true,
  site:{x:-28,z:-60},spawn:{x:-28,z:-68},bounds:{minX:-41,maxX:-14,minZ:-73,maxZ:-48}});
}
