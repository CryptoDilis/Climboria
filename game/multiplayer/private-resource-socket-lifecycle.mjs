import {attachPrivateResourceSocket} from './private-resource-socket.mjs';

// Private host lifecycle only: callers must resolve registered admission and
// select an authored site before connecting. No public Worker or ticket route.
const TICK_MS=50, MAX_SESSIONS=2, SESSION_MS=60000;
const deny=reason=>({ok:false,reason});
const validTime=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-SESSION_MS;
export function createPrivateResourceSocketLifecycle({
 commands,clock=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,
}={}){
 if(commands?.reviewedForProduction!==false||
    ['attach','tick'].some(k=>typeof commands[k]!=='function')||
    [clock,setTimer,clearTimer].some(f=>typeof f!=='function'))
  throw Error('Explicit private resource socket authority required');
 const entries=new Map();
 let timer=null,running=false,failed=false,last=clock();
 if(!validTime(last))throw Error('Invalid resource room clock');
 function cancelTimer(){
  if(timer!==null){const handle=timer;timer=null;clearTimer(handle)}
 }
 function quarantine(){
  failed=true;
  try{cancelTimer()}catch{}
  for(const [id,entry] of [...entries]){
   entries.delete(id);
   try{entry.connection?.close(1011,'resource-room-unavailable')}catch{}
  }
 }
 function now(){
  const value=clock();
  if(!validTime(value)||value<last){quarantine();return null}
  last=value;return value;
 }
 function remove(id,entry){
  if(entries.get(id)!==entry)return;
  entries.delete(id);
  if(!entries.size){
   try{cancelTimer()}catch{quarantine()}
  }
 }
 function schedule(delay=TICK_MS){
  if(failed||running||timer!==null||!entries.size)return;
  try{timer=setTimer(run,delay)}catch{quarantine()}
 }
 async function run(){
  timer=null;
  if(failed||running||!entries.size)return;
  running=true;
  let startedAt=null;
  try{
   const at=now();if(at===null)return;
   startedAt=at;
   for(const entry of [...entries.values()]){
    if(at>=entry.deadline)entry.connection?.close(1000,'resource-session-expired');
   }
   if(entries.size){
    const result=await commands.tick();
    if(result?.ok!==true)quarantine();
   }
  }catch{quarantine()}
  finally{
   running=false;
   if(!failed&&entries.size&&startedAt!==null){
    // Schedule relative to the tick start, not its asynchronous completion.
    // Never replay missed ticks or grant catch-up time; the runtime retains
    // its independent freshness and interruption checks.
    try{
     const finishedAt=now();
     if(finishedAt!==null)schedule(Math.max(1,TICK_MS-(finishedAt-startedAt)));
    }catch{quarantine()}
   }
  }
 }
 function connect({sessionId,site,socket}={}){
  if(failed)return deny('resource-room-unavailable');
  let at;
  try{at=now()}catch{quarantine();return deny('resource-room-unavailable')}
  if(at===null)return deny('resource-room-unavailable');
  if(typeof sessionId!=='string'||!sessionId||sessionId.length>128||
     !['forest-log','farm-plot'].includes(site))
   return deny('invalid-resource-admission');
  if(running)return deny('resource-room-busy');
  if(entries.has(sessionId))return deny('resource-session-active');
  if(entries.size>=MAX_SESSIONS)return deny('resource-room-full');
  const entry={deadline:at+SESSION_MS,connection:null};
  entries.set(sessionId,entry);
  // Delegate all packet handling to the existing socket capability. Its
  // cleanup also removes the host entry after remote close or denial.
  const scopedCommands={attach(id,region){
   const session=commands.attach(id,region);
   if(!session.ok)return session;
   return {...session,close(){
    try{session.close()}
    catch{quarantine()}
    finally{remove(sessionId,entry)}
   }};
  }};
  try{
   const connection=attachPrivateResourceSocket({
    commands:scopedCommands,sessionId,site,socket,clock:now,
   });
   if(!connection.ok){remove(sessionId,entry);return connection}
   if(entries.get(sessionId)!==entry||failed){
    connection.close(1011,'resource-room-unavailable');
    return deny('resource-room-unavailable');
   }
   entry.connection=connection;
   schedule();
   return failed?deny('resource-room-unavailable'):{ok:true};
  }catch{
   remove(sessionId,entry);
   quarantine();
   try{socket?.close(1011,'resource-admission-failed')}catch{}
   return deny('resource-admission-denied');
  }
 }
 return Object.freeze({connect,quarantine,reviewedForProduction:false});
}
