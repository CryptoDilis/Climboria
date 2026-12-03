import {buildNpcActivityClips} from '../npc/npc-activity-clips.mjs';

// Render-only use of the existing skeletal tracks. The input is the
// authoritative resource controller view, never a click or NPC world state.
const CLIPS=Object.freeze({gather:'NPC_Gather',plant:'NPC_Farm',harvest:'NPC_Farm',clear:'NPC_Farm'});
const validAction=(site,action)=>site==='forest-log'?action==='gather':
 site==='farm-plot'&&['plant','harvest','clear'].includes(action);
export function bindPrivateResourceActivityAnimation({mixer,clips,loopRepeat,dispose=()=>{}}={}){
 if(!Array.isArray(clips)||!['clipAction','update','stopAllAction'].every(k=>typeof mixer?.[k]==='function')||
    typeof dispose!=='function'||loopRepeat===undefined)
  throw Error('Dedicated resource animation mixer and clips required');
 const selected=new Map();
 for(const name of new Set(Object.values(CLIPS))){
  const matches=clips.filter(c=>c?.name===name&&Number.isFinite(c.duration)&&c.duration>0&&c.tracks?.length>0);
  if(matches.length!==1)throw Error('Missing or ambiguous resource activity clip: '+name);
  selected.set(name,matches[0]);
 }
 let closed=false,site=null,active=null,action=null,clipName=null,last=null,lastUpdate=null,revision=0,seconds=0;
 function stop(){
  if(!active)return;
  active.stop();active=null;action=null;clipName=null;lastUpdate=null;revision++;
 }
 function close(){
  if(closed)return;closed=true;
  try{stop()}finally{try{mixer.stopAllAction()}finally{dispose()}}
 }
 function frame(view,now){
  if(closed)return false;
  if(view?.closed===true||!Number.isFinite(now)||now<0||(last!==null&&now<last)){
   close();return false;
  }
  last=now;
  const s=view?.state;
  if(!s||!['forest-log','farm-plot'].includes(s.site)||(site!==null&&site!==s.site)){
   stop();return false;
  }
  site=s.site;
  const next=s.pendingAction;
  if(!validAction(site,next)){stop();return true}
  try{
   if(action!==next){
    stop();
    clipName=CLIPS[next];action=next;seconds=0;
    active=mixer.clipAction(selected.get(clipName));
    active.reset().setLoop(loopRepeat,Infinity).play();
    mixer.update(0);lastUpdate=now;revision++;
   }else if(now-lastUpdate>=33){
    const dt=Math.min((now-lastUpdate)/1000,.1);
    mixer.update(dt);seconds+=dt;lastUpdate=now;revision++;
   }
   return true;
  }catch(error){close();throw error}
 }
 return Object.freeze({frame,close,audit:()=>Object.freeze({closed,action,clipName,seconds,revision})});
}
export function createPrivateResourceActivityAnimation({T,root}={}){
 if(typeof T?.AnimationMixer!=='function'||typeof root?.traverse!=='function')
  throw Error('Dedicated resource GLB rig required');
 // Generate only the two existing resource tracks, with the shared neutral
 // pose and original bind quaternions restored by the existing builder.
 const clips=buildNpcActivityClips(T,root,undefined,['NPC_Gather','NPC_Farm']);
 const mixer=new T.AnimationMixer(root);
 return bindPrivateResourceActivityAnimation({mixer,clips,loopRepeat:T.LoopRepeat,
  dispose:()=>mixer.uncacheRoot(root)});
}
