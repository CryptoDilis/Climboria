/**
 * GAME ONLY — isolated server-owned fishing cast lifecycle.
 * No public socket binding, inventory award, mastery credit or CP transfer.
 * Movement must be the reviewed server ground simulator, never presence data.
 * The server scheduler calls tick after advancing movement.
 */
const ROOM='jarrell-peak', RANGE=5, MAX_DRIFT=2.5, MAX_GAP=250, MAX_AGE=100, BITE_WINDOW=3000;
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(v);
const validSite=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v);
const time=v=>Number.isSafeInteger(v)&&v>=0;
const coord=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<50000;
const position=p=>p&&['x','y','z'].every(k=>coord(p[k]));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const deny=reason=>({ok:false,reason});
export function createServerFishingCast({movement,sites,resolveOwner,verifyContact,clock=()=>Date.now(),chooseBiteDelay=()=>1800+Math.floor(Math.random()*1201)}={}){
 if(typeof movement?.trustedSnapshot!=='function'||!Array.isArray(sites)||!sites.length||sites.length>256||
  typeof resolveOwner!=='function'||typeof verifyContact!=='function'||typeof clock!=='function'||typeof chooseBiteDelay!=='function')
  throw Error('Explicit server movement, authored fishing sites, owner and contact authority required');
 const authored=new Map();
 for(const site of sites){
  if(!validSite(site?.id)||!position(site)||authored.has(site.id))throw Error('Invalid authored fishing site');
  authored.set(site.id,Object.freeze({id:site.id,x:site.x,y:site.y,z:site.z}));
 }
 const casts=new Map();
 function observe(sessionId,site,now,diagnostic=null){
  const fail=(reason,ageMs=null)=>{
   if(diagnostic){diagnostic.reason=reason;diagnostic.ageMs=ageMs}
   return null;
  };
  if(!validId(sessionId)||!time(now))return fail('invalid-observation-request');
  try{
   const owner=resolveOwner(sessionId,ROOM);
   if(!owner||owner.sessionId!==sessionId||owner.roomId!==ROOM||!validId(owner.accountId)||owner.registered!==true||owner.actorType!=='player')return fail('owner-unverified');
   const snap=movement.trustedSnapshot(sessionId,ROOM);
   if(!snap||snap.serverId!==sessionId||snap.roomId!==ROOM||!position(snap.position)||
    !time(snap.observedAtMs))return fail('snapshot-unverified');
   if(snap.observedAtMs>now||now-snap.observedAtMs>MAX_AGE)return fail('snapshot-age',now-snap.observedAtMs);
   const point=Object.freeze({...snap.position});
   if(distance(point,site)>RANGE)return fail('site-range',now-snap.observedAtMs);
   if(verifyContact(point,site,ROOM)!==true)return fail('terrain-contact',now-snap.observedAtMs);
   return {accountId:owner.accountId,point,observedAtMs:snap.observedAtMs};
  }catch{return fail('observation-exception')}
 }
 function begin(sessionId,siteId){
  const site=authored.get(siteId),now=clock();
  if(!site)return deny('unknown-fishing-site');
  const diagnostic={reason:null,ageMs:null};
  const observed=observe(sessionId,site,now,diagnostic);
  if(!observed){
   // Private server diagnostic only: no identity, coordinates, tokens or
   // protocol changes. Do not weaken the existing contact or age limits.
   console.warn('private-fishing-begin-denied',JSON.stringify(diagnostic));
   return deny('unverified-fishing-contact');
  }
  if(casts.has(sessionId)||[...casts.values()].some(c=>c.accountId===observed.accountId))return deny('cast-already-active');
  if(casts.size>=32)return deny('cast-capacity');
  let delay;
  try{delay=chooseBiteDelay()}catch{return deny('invalid-bite-delay')}
  if(!Number.isSafeInteger(delay)||delay<1800||delay>3000)return deny('invalid-bite-delay');
  casts.set(sessionId,{site,accountId:observed.accountId,origin:observed.point,lastTick:now,
   lastObservation:observed.observedAtMs,elapsed:0,delay,biteAt:null});
  return {ok:true,reason:'cast-started'};
 }
 function validObservation(sessionId,c,now,diagnostic=null){
  const o=observe(sessionId,c.site,now,diagnostic);
  if(!o)return null;
  if(o.accountId!==c.accountId||distance(o.point,c.origin)>MAX_DRIFT){
   if(diagnostic){diagnostic.reason=o.accountId!==c.accountId?'owner-changed':'cast-drift';diagnostic.ageMs=now-o.observedAtMs}
   return null;
  }
  return o;
 }
 function tick(){
  const now=clock();
  let cancelled=0,biting=0;
  for(const [id,c] of casts){
   if(!time(now)||now<c.lastTick||now-c.lastTick>MAX_GAP){
    console.warn('private-fishing-interruption',JSON.stringify({reason:'tick-gap',tickGapMs:time(now)?now-c.lastTick:null}));
    casts.delete(id);cancelled++;continue;
   }
   const o=validObservation(id,c,now);
   if(!o||o.observedAtMs<c.lastObservation||(now>c.lastTick&&o.observedAtMs===c.lastObservation)){
    console.warn('private-fishing-interruption',JSON.stringify({reason:'observation',tickGapMs:now-c.lastTick,contactVerified:!!o,observationAdvanced:!!o&&o.observedAtMs>c.lastObservation}));
    casts.delete(id);cancelled++;continue;
   }
   if(c.biteAt!==null&&now-c.biteAt>=BITE_WINDOW){
    casts.delete(id);cancelled++;continue;
   }
   c.elapsed+=now-c.lastTick;c.lastTick=now;c.lastObservation=o.observedAtMs;
   if(c.biteAt===null&&c.elapsed>=c.delay){c.biteAt=now;biting++;}
  }
  return {cancelled,biting};
 }
 function reel(sessionId){
  const c=casts.get(sessionId);
  if(!c)return deny('no-active-cast');
  const now=clock(),diagnostic={reason:null,ageMs:null},o=validObservation(sessionId,c,now,diagnostic);
  if(!o||now<c.lastTick||now-c.lastTick>MAX_AGE||o.observedAtMs<c.lastObservation||
   (c.biteAt!==null&&now-c.biteAt>=BITE_WINDOW)){
   const reason=!o?diagnostic.reason:now<c.lastTick?'clock-regression':now-c.lastTick>MAX_AGE?'tick-age':o.observedAtMs<c.lastObservation?'observation-regression':'bite-expired';
   console.warn('private-fishing-reel-denied',JSON.stringify({reason,ageMs:o?now-o.observedAtMs:diagnostic.ageMs,tickAgeMs:time(now)?now-c.lastTick:null}));
   casts.delete(sessionId);return deny('cast-no-longer-valid');
  }
  if(c.biteAt===null)return deny('bite-not-ready');
  casts.delete(sessionId);
  // This is an in-memory lifecycle result, NOT a durable settlement proof.
  // No reward consumer is wired. Disconnect/restart clears unfinished casts.
  return {ok:true,reason:'validated-cast',siteId:c.site.id,accountId:c.accountId};
 }
 // Owner-scoped, read-only phase projection; no future bite time exposed.
 function status(sessionId){
  const c=casts.get(sessionId);
  if(!c)return {ok:true,phase:'idle'};
  const now=clock(),o=validObservation(sessionId,c,now);
  if(!o||now<c.lastTick||now-c.lastTick>MAX_AGE||o.observedAtMs<c.lastObservation||
   (c.biteAt!==null&&now-c.biteAt>=BITE_WINDOW))return {ok:true,phase:'idle'};
  return {ok:true,phase:c.biteAt===null?'waiting':'bite'};
 }
 return Object.freeze({begin,tick,reel,status,cancel:sessionId=>casts.delete(sessionId)});
}
