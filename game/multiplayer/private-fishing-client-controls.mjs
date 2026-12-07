// Protected fishing controls; optional bounded, explicit movement steps. Uses the existing admitted transport;
// no local bite timer, inventory mint, movement prediction or automatic retry.
const METHODS=['read','status','inspect','begin','reel','recover','close'];
const deny=reason=>({ok:false,reason});
export function bindPrivateFishingControls({transport,render,movement=false}={}){
 if(!METHODS.every(k=>typeof transport?.[k]==='function')||typeof render!=='function')
  throw Error('Admitted fishing transport and renderer required');
 if(typeof movement!=='boolean'||movement&&(!['input','position','readPosition'].every(k=>typeof transport[k]==='function')||!Number.isFinite(transport.site?.x)||!Number.isFinite(transport.site?.z)))
  throw Error('Admitted fishing movement transport required');
 let closed=false,last=-1,lastSend=-Infinity,lastStatus=-Infinity,active=null,queued=null,error=null;
 let synchronized=false,needsInventory=true,recoveryRequired=false,reelPresentation=0,sprintPresentation=0,sprintAcknowledged=false;
 let motion=null,direction=null,lastPositionRequest=-Infinity,held=null,stepOrigin=null,continuation=false,stopAfter=-Infinity,sprintCancelled=false;
 const HOLD_LIMIT_MS=5000, REFRESH_LIMIT_MS=1500;
 let refreshUntil=-Infinity;
 const confirmed=()=>movement?transport.readPosition():null;
 const stamina=()=>movement&&typeof transport.readStamina==='function'?transport.readStamina():null;
 function canMove(s){return movement&&!closed&&!s.closed&&synchronized&&!!s.inventory&&s.phase==='idle'&&!recoveryRequired&&!queued&&!motion&&!!confirmed()&&(!active||active==='status');}
 // Conservative preview start threshold; server remains authoritative for actual consumption.
 const sprintReady=()=>!!stamina()&&!stamina().sprintExhausted&&stamina().stamina>=40;
 function eligible(s){
  if(closed||s.closed||!synchronized||!s.inventory&&!recoveryRequired||queued||
     active&&active!=='status'||movement&&(motion||!confirmed()))return [];
  if(s.phase==='bite'&&!recoveryRequired)return ['reel'];
  if(s.phase!=='idle')return [];
  if(recoveryRequired)return ['recover'];
  const p=confirmed()?.position,site=transport.site;
  return movement&&Math.hypot(p.x-site.x,p.z-site.z)>5?['recover']:['begin','recover'];
 }
 function read(){
  const s=transport.read();
  return Object.freeze({closed:closed||s.closed,phase:s.phase,inventory:s.inventory,catchResult:s.catchResult,
   error,queued,pending:active??s.pending,recoveryRequired,reelPresentation,actions:Object.freeze(eligible(s)),
   ...(movement?{movement:true,motion,held:held?Object.freeze({x:held.x,z:held.z}):null,position:confirmed()?.position??null,stamina:stamina(),canMove:canMove(s),canSprint:canMove(s)&&sprintReady(),sprintPresentation,sprint:direction?.sprint===true}:{})});
 }
 function draw(){render(read())}
 function close(reason=null){
  if(closed)return;
  closed=true;queued=null;active=null;motion=null;direction=null;held=null;stepOrigin=null;sprintAcknowledged=false;error=reason;
  try{transport.close()}finally{draw()}
 }
 function send(kind,now){
  active=kind;lastSend=now;
  if(['begin','reel','recover'].includes(kind))error=null;
  if(!transport[kind]()){close('fishing-command-unavailable');return false}
  if(kind==='status')lastStatus=now;
  if(kind==='position')lastPositionRequest=now;
  return true;
 }
 function sendInput(kind,now,x,z,sprint=false){
  active=kind;lastSend=now;
  if(!transport.input(x,z,sprint)){close('fishing-movement-unavailable');return false}
  return true;
 }
 function frame(now){
  if(closed)return false;
  if(!Number.isFinite(now)||now<0||now<last){close('invalid-fishing-frame-time');return false}
  last=now;
  if(held&&now>=held.until)release();
  try{
   const s=transport.read();
   if(s.closed){close('fishing-session-closed');return false}
   if(active&&s.pending===null){
    const kind=active;active=null;
    if(kind==='step'){
     motion='stop';
     // A slow acknowledgement can arrive after the client pulse deadline.
     // Give the server scheduler one tick opportunity after acknowledgement;
     // server input expiry remains authoritative. Never replay the input.
     stopAfter=s.lastError?now:Math.max(lastSend+150,now+50);
     if(s.lastError){held=null;sprintAcknowledged=false}
     else if(direction?.sprint===true&&!sprintCancelled)sprintAcknowledged=true;
    }
    if(kind==='stop'){
     if(s.lastError){close('fishing-stop-unavailable');return false}
     motion='refresh';refreshUntil=now+REFRESH_LIMIT_MS;
    }
    if(kind==='position'&&motion==='refresh'){
     // A stale server observation invalidates the projection, not the already
     // acknowledged pulse. Retry only the read, never the movement or stop.
     if(s.lastError==='fishing-position-unavailable'&&now<refreshUntil){
      held=null;error=s.lastError;draw();return !closed;
     }
     const p=confirmed()?.position,advanced=p&&stepOrigin&&Math.hypot(p.x-stepOrigin.x,p.z-stepOrigin.z)>.01;
     if(direction?.sprint===true&&sprintAcknowledged&&!sprintCancelled&&!s.lastError&&advanced&&s.phase==='idle'&&!recoveryRequired)sprintPresentation++;
     sprintAcknowledged=false;
     motion=null;direction=null;stepOrigin=null;
     if(!s.lastError&&!advanced)error='fishing-step-not-moved';
     if(held&&!s.lastError&&advanced&&s.phase==='idle'&&!recoveryRequired){
      direction={x:held.x,z:held.z};motion='queued';continuation=true;
     }else held=null;
    }
    if(s.lastError){
     error=s.lastError;
     if(s.lastError==='fishing-completion-pending'||s.catchResult?.pending)recoveryRequired=true;
     if(kind==='inspect')needsInventory=true;
    }else if(kind==='position'&&error==='fishing-position-unavailable')error=null;
    else if(kind==='status')synchronized=true;
    else if(kind==='inspect')needsInventory=false;
    else if(kind==='reel'||kind==='recover'){
     if(kind==='reel'&&s.catchResult?.pending===false)reelPresentation++;
     recoveryRequired=!!s.catchResult?.pending;
     needsInventory=!s.inventory;
    }
   }
   if(s.pending!==null||now-lastSend<(motion==='stop'?150:100)||motion==='stop'&&now<stopAfter){draw();return !closed}
   if(!synchronized){send('status',now)}
   else if(motion==='stop'){sendInput('stop',now,0,0)}
   else if(motion==='refresh'){
    if(now>=refreshUntil){motion=null;direction=null;stepOrigin=null;held=null;sprintAcknowledged=false;error='fishing-position-unavailable'}
    else send('position',now);
   }
   else if(motion==='queued'){
    if(s.phase!=='idle'||recoveryRequired){motion=null;direction=null;held=null;error='fishing-movement-no-longer-available'}
    else if(direction.sprint&&!sprintReady()){motion=null;direction=null;held=null;error='fishing-sprint-unavailable'}
    else{stepOrigin=confirmed()?.position??null;motion='walking';sendInput('step',now,direction.x*.5,direction.z*.5,direction.sprint===true)}
   }
   else if(queued){
    const intent=queued;queued=null;
    if(eligible(s).includes(intent))send(intent,now);
    else error='fishing-action-no-longer-available';
   }else if(s.phase!=='idle'&&now-lastStatus>=150){send('status',now)}
   else if(s.phase==='idle'&&needsInventory&&!recoveryRequired){send('inspect',now)}
   else if(movement&&s.phase==='idle'&&(!confirmed()||stamina()&&stamina().stamina<200)&&now-lastPositionRequest>=500){send('position',now)}
   else if(now-lastStatus>=500){send('status',now)}
   draw();return !closed;
  }catch{close('fishing-session-unavailable');return false}
 }
 function act(intent){
  if(!read().actions.includes(intent)||last<0)return deny('fishing-action-unavailable');
  queued=intent;error=null;draw();return {ok:true,queued:true};
 }
 function queueStep(x,z,keepHeld,sprint=false){
  if(!canMove(transport.read())||last<0||!Number.isInteger(x)||!Number.isInteger(z)||Math.abs(x)+Math.abs(z)!==1)
   return deny('fishing-movement-unavailable');
  if(sprint&&!sprintReady())return deny('fishing-sprint-unavailable');
  sprintAcknowledged=false;sprintCancelled=false;
  direction={x,z,sprint};motion='queued';continuation=false;error=null;
  held=keepHeld?{x,z,until:last+HOLD_LIMIT_MS}:null;
  draw();return {ok:true,queued:true};
 }
 const step=(x,z)=>queueStep(x,z,false);
 const hold=(x,z)=>queueStep(x,z,true);
 // Sprint is a single explicit pulse. Never automatically repeat a sprint.
 const sprintStep=(x,z)=>queueStep(x,z,false,true);
 function release(){
  if(!held)return;
  held=null;
  // Keep the initial explicit tap, but cancel a queued continuation.
  if(motion==='queued'&&stepOrigin===null&&continuation){motion=null;direction=null}
  draw();
 }
 function blur(){
  held=null;sprintAcknowledged=false;sprintCancelled=true;
  if(motion==='queued'){motion=null;direction=null;error='fishing-movement-cancelled';draw()}
  if(queued){queued=null;error='fishing-action-cancelled';draw()}
 }
 draw();
 return Object.freeze({frame,act,step,hold,sprintStep,release,blur,close,read});
}
