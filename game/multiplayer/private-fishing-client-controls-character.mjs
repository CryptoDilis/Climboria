import {buildNpcActivityClips} from '../npc/npc-activity-clips.mjs';

// Server-confirmed bank rendering only. No movement command, client bite timer, catch
// proof or local inventory mutation. Reuse the admitted spawn and existing rig.
const point=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<50000);
export function bindPrivateFishingCharacter({character,position,site,mixer,clip,walkClip=null,reelClip=null,sprintClip=null,loopRepeat,footOffset=0,dispose=()=>{}}={}){
 if(typeof character?.position?.set!=='function'||!point(position)||!point(site)||
    Math.hypot(position.x-site.x,position.z-site.z)>5||
    !Number.isFinite(footOffset)||Math.abs(footOffset)>10||
    !['clipAction','update','stopAllAction'].every(k=>typeof mixer?.[k]==='function')||
    clip?.name!=='NPC_Fish'||!Number.isFinite(clip.duration)||clip.duration<=0||!clip.tracks?.length||
    (walkClip!==null&&(walkClip.name!=='NPC_BankWalk'||!Number.isFinite(walkClip.duration)||walkClip.duration<=0||!walkClip.tracks?.length))||
    (reelClip!==null&&(reelClip.name!=='NPC_BankReel'||!Number.isFinite(reelClip.duration)||reelClip.duration<=0||reelClip.duration>1||!reelClip.tracks?.length))||
    (sprintClip!==null&&(sprintClip.name!=='NPC_BankSprint'||!Number.isFinite(sprintClip.duration)||sprintClip.duration<=0||sprintClip.duration>.5||!sprintClip.tracks?.length))||
    loopRepeat===undefined||typeof dispose!=='function')
  throw Error('Dedicated admitted fishing rig and bank required');
 const spawn=Object.freeze({x:position.x,y:position.y,z:position.z});
 let closed=false,active=null,last=null,lastUpdate=null,seconds=0,revision=0,current=spawn,activeName=null,lastDisplacement=-Infinity,lastReel=0,reelUntil=-Infinity,lastSprint=0,sprintUntil=-Infinity;
 character.visible=false;
 function stop(){
  if(!active)return;
  active.stop();active=null;activeName=null;lastUpdate=null;revision++;
 }
 function close(){
  if(closed)return;closed=true;character.visible=false;
  try{stop()}finally{try{mixer.stopAllAction()}finally{dispose()}}
 }
 function frame(view,now){
  if(closed)return false;
  if(view?.closed===true||!Number.isFinite(now)||now<0||(last!==null&&now<last)){
   close();return false;
  }
  last=now;
  const reelEvent=Number.isSafeInteger(view?.reelPresentation)&&view.reelPresentation>lastReel;
  if(reelEvent)lastReel=view.reelPresentation;
  const sprintEvent=Number.isSafeInteger(view?.sprintPresentation)&&view.sprintPresentation>lastSprint;
  if(sprintEvent)lastSprint=view.sprintPresentation;
  if(!view||!['idle','waiting','bite'].includes(view.phase)){
   character.visible=false;lastDisplacement=-Infinity;reelUntil=-Infinity;sprintUntil=-Infinity;stop();return false;
  }
  try{
   const p=view.movement?view.position:spawn;
   if(!point(p)||Math.abs(p.x-site.x)>8.000001||Math.abs(p.z-site.z)>8.000001){
    character.visible=false;lastDisplacement=-Infinity;reelUntil=-Infinity;sprintUntil=-Infinity;stop();return false;
   }
   const heldMotion=view.phase==='idle'&&view.movement&&view.held&&view.motion;
   if(!heldMotion)lastDisplacement=-Infinity;
   if(['x','y','z'].some(k=>p[k]!==current[k])){
    if(heldMotion&&Math.hypot(p.x-current.x,p.z-current.z)>.01)lastDisplacement=now;
    current=Object.freeze({x:p.x,y:p.y,z:p.z});revision++;
   }
   character.position.set(current.x,current.y+footOffset,current.z);character.visible=true;
   // Fishing is driven by acknowledged phases; walking requires actual confirmed displacement
   // and an ongoing held transaction. Never predict a coordinate or animate a blocked initial step.
   const walking=heldMotion&&now-lastDisplacement<=450;
   // Consume one acknowledged reel presentation, never a queued click or a recovered catch.
   const reelAllowed=!!reelClip&&view.phase==='idle'&&!view.motion&&!view.held&&!view.queued&&!view.error&&
    view.catchResult?.pending===false;
   if(!reelAllowed)reelUntil=-Infinity;
   else if(reelEvent)reelUntil=now+reelClip.duration*1000;
   const sprintAllowed=!!sprintClip&&view.phase==='idle'&&view.movement&&!view.motion&&!view.held&&!view.queued&&!view.error;
   if(!sprintAllowed||reelEvent)sprintUntil=-Infinity;
   else if(sprintEvent)sprintUntil=now+sprintClip.duration*1000;
   const next=view.phase==='idle'?(walking?walkClip:sprintAllowed&&now<sprintUntil?sprintClip:reelAllowed&&now<reelUntil?reelClip:null):clip;
   if(!next){stop();return true}
   if(activeName!==next.name){
    stop();active=mixer.clipAction(next);activeName=next.name;active.reset().setLoop(loopRepeat,Infinity).play();
    mixer.update(0);lastUpdate=now;seconds=0;revision++;
   }else if(now-lastUpdate>=33){
    const dt=Math.min((now-lastUpdate)/1000,.1);
    mixer.update(dt);seconds+=dt;lastUpdate=now;revision++;
   }
   return true;
  }catch(error){close();throw error}
 }
 return Object.freeze({frame,close,audit:()=>Object.freeze({closed,visible:character.visible,
  clipName:activeName,seconds,revision,spawn,position:current})});
}
export function createPrivateFishingCharacter({T,character,rig,position,site,footOffset=0}={}){
 if(typeof T?.AnimationMixer!=='function'||typeof character?.traverse!=='function'||typeof rig?.traverse!=='function')
  throw Error('Dedicated fishing character required');
 let descendant=false;character.traverse(node=>{if(node===rig)descendant=true});
 if(!descendant)throw Error('Fishing rig must belong to character');
 const [clip,walkClip,reelClip,sprintClip]=buildNpcActivityClips(T,rig,undefined,['NPC_Fish','NPC_BankWalk','NPC_BankReel','NPC_BankSprint']);
 const mixer=new T.AnimationMixer(rig);
 try{return bindPrivateFishingCharacter({character,position,site,mixer,clip,walkClip,reelClip,sprintClip,loopRepeat:T.LoopRepeat,footOffset,
  dispose:()=>mixer.uncacheRoot(rig)})}
 catch(error){mixer.stopAllAction();mixer.uncacheRoot(rig);throw error}
}
