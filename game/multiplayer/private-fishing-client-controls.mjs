// Fixed-bank protected fishing controls. Uses the existing admitted transport;
// no local bite timer, inventory mint, movement prediction or automatic retry.
const METHODS=['read','status','inspect','begin','reel','recover','close'];
const deny=reason=>({ok:false,reason});
export function bindPrivateFishingControls({transport,render}={}){
 if(!METHODS.every(k=>typeof transport?.[k]==='function')||typeof render!=='function')
  throw Error('Admitted fishing transport and renderer required');
 let closed=false,last=-1,lastSend=-Infinity,lastStatus=-Infinity,active=null,queued=null,error=null;
 let synchronized=false,needsInventory=true,recoveryRequired=false;
 function eligible(s){
  if(closed||s.closed||!synchronized||!s.inventory&&!recoveryRequired||queued||
     active&&active!=='status')return [];
  if(s.phase==='bite'&&!recoveryRequired)return ['reel'];
  if(s.phase!=='idle')return [];
  return recoveryRequired?['recover']:['begin','recover'];
 }
 function read(){
  const s=transport.read();
  return Object.freeze({closed:closed||s.closed,phase:s.phase,inventory:s.inventory,catchResult:s.catchResult,
   error,queued,pending:active??s.pending,recoveryRequired,actions:Object.freeze(eligible(s))});
 }
 function draw(){render(read())}
 function close(reason=null){
  if(closed)return;
  closed=true;queued=null;active=null;error=reason;
  try{transport.close()}finally{draw()}
 }
 function send(kind,now){
  active=kind;lastSend=now;
  if(['begin','reel','recover'].includes(kind))error=null;
  if(!transport[kind]()){close('fishing-command-unavailable');return false}
  if(kind==='status')lastStatus=now;
  return true;
 }
 function frame(now){
  if(closed)return false;
  if(!Number.isFinite(now)||now<0||now<last){close('invalid-fishing-frame-time');return false}
  last=now;
  try{
   const s=transport.read();
   if(s.closed){close('fishing-session-closed');return false}
   if(active&&s.pending===null){
    const kind=active;active=null;
    if(s.lastError){
     error=s.lastError;
     if(s.lastError==='fishing-completion-pending'||s.catchResult?.pending)recoveryRequired=true;
     if(kind==='inspect')needsInventory=true;
    }else if(kind==='status')synchronized=true;
    else if(kind==='inspect')needsInventory=false;
    else if(kind==='reel'||kind==='recover'){
     recoveryRequired=!!s.catchResult?.pending;
     needsInventory=!s.inventory;
    }
   }
   if(s.pending!==null||now-lastSend<100){draw();return !closed}
   if(!synchronized){send('status',now)}
   else if(queued){
    const intent=queued;queued=null;
    if(eligible(s).includes(intent))send(intent,now);
    else error='fishing-action-no-longer-available';
   }else if(s.phase!=='idle'&&now-lastStatus>=150){send('status',now)}
   else if(s.phase==='idle'&&needsInventory&&!recoveryRequired){send('inspect',now)}
   else if(now-lastStatus>=500){send('status',now)}
   draw();return !closed;
  }catch{close('fishing-session-unavailable');return false}
 }
 function act(intent){
  if(!read().actions.includes(intent)||last<0)return deny('fishing-action-unavailable');
  queued=intent;error=null;draw();return {ok:true,queued:true};
 }
 function blur(){
  if(queued){queued=null;error='fishing-action-cancelled';draw()}
 }
 draw();
 return Object.freeze({frame,act,blur,close,read});
}
