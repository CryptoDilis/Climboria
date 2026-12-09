/**
 * Private fishing socket lifecycle; no network listener or public Worker.
 * Only an already admitted gateway capability may be attached by server code.
 * One scheduler per room, bounded private session lifetime, fail-closed
 * cleanup. No packet-controlled tick, account, admission or storage.
 */
// Schedule inside the cast observation freshness window to allow timer jitter.
const MAX_SESSIONS=2,MAX_DURATION=60000,TICK_MS=50;
const sid=id=>typeof id==='string'&&/^s_[a-f0-9]{32}$/.test(id);
const time=n=>Number.isSafeInteger(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER-MAX_DURATION;
const deny=reason=>({ok:false,reason});
export function createPrivateFishingSocketLifecycle({gateway,clock=()=>Date.now(),setTimer=setTimeout,clearTimer=clearTimeout}={}){
 if(gateway?.reviewedForProduction!==false||typeof gateway.tick!=='function'||
  typeof gateway.connect!=='function'||[clock,setTimer,clearTimer].some(f=>typeof f!=='function'))
  throw Error('Explicit private fishing socket authority required');
 const sockets=new Map();
 let pending=0,timer=null,running=false,failed=false,last=clock();
 if(!time(last))throw Error('Invalid fishing lifecycle clock');
 function now(){
  const n=clock();
  if(!time(n)||n<last){quarantine();return null}
  last=n;return n;
 }
 function close(id,code=1000,reason='fishing-session-closed'){
  const e=sockets.get(id);if(!e)return;
  sockets.delete(id);
  for(const [name,listener] of e.listeners)e.socket.removeEventListener(name,listener);
  try{e.session.close()}catch{failed=true}
  try{e.socket.close(code,reason)}catch{}
  if(!sockets.size&&timer!==null){clearTimer(timer);timer=null}
  if(failed&&!running)quarantine();
 }
 function quarantine(){
  if(failed&&!sockets.size&&timer===null)return;
  failed=true;
  if(timer!==null){clearTimer(timer);timer=null}
  // Remove each capability before closing the socket to avoid reentrancy.
  for(const id of [...sockets.keys()]){
   const e=sockets.get(id);if(!e)continue;
   sockets.delete(id);
   for(const [name,listener] of e.listeners){try{e.socket.removeEventListener(name,listener)}catch{}}
   try{e.session.close()}catch{}
   try{e.socket.close(1011,'fishing-room-unavailable')}catch{}
  }
 }
 function send(entry,packet){
  try{entry.socket.send(JSON.stringify(packet));return true}
  catch{close(entry.session.id,1011,'fishing-send-failed');return false}
 }
 function schedule(delay=TICK_MS){
  if(failed||running||timer!==null||!sockets.size)return;
  try{timer=setTimer(run,delay)}catch{quarantine()}
 }
 function run(){
  timer=null;if(failed||running||!sockets.size)return;
  running=true;
  let started=null;
  try{
   const at=now();if(at===null)return;
   started=at;
   for(const [id,e] of sockets)if(at>=e.deadline)close(id,1000,'fishing-session-expired');
   if(sockets.size){
    const result=gateway.tick();
    if(result?.ok!==true){quarantine();return}
   }
  }catch{quarantine()}
  finally{
   running=false;
   // Schedule from the tick start, not its completion: synchronous terrain
   // and contact work must not accumulate on top of the nominal cadence.
   // Never synthesize missed ticks or run a catch-up loop after a long stall.
   if(!failed&&sockets.size&&started!==null){
    const ended=now();
    if(ended!==null)schedule(Math.max(1,TICK_MS-(ended-started)));
   }
  }
 }
 async function connect(ticket,socket){
  if(failed||now()===null)return deny('fishing-room-unavailable');
  if(!socket||['addEventListener','removeEventListener','send','close'].some(k=>typeof socket[k]!=='function'))
   return deny('invalid-fishing-socket');
  if(sockets.size+pending>=MAX_SESSIONS)return deny('fishing-room-full');
  pending++;
  let session,entry;
  try{
   session=await gateway.connect(ticket);
   if(!session?.ok)return deny(session?.reason??'fishing-admission-denied');
   const at=now();
   if(failed||at===null||!sid(session.id)||sockets.has(session.id)||
    !Number.isSafeInteger(session.expiresInMs)||session.expiresInMs<1||session.expiresInMs>MAX_DURATION||
    typeof session.receive!=='function'||typeof session.close!=='function'){
    session.close?.();return deny('fishing-admission-denied');
   }
   entry={session,socket,deadline:at+session.expiresInMs,listeners:[]};
   sockets.set(session.id,entry);
   const finish=()=>close(session.id);
   const message=async event=>{
    if(sockets.get(session.id)!==entry)return;
    const observed=now();
    if(observed===null)return;
    if(observed>=entry.deadline){close(session.id,1000,'fishing-session-expired');return}
    try{
     const result=await session.receive(event.data);
     if(sockets.get(session.id)!==entry)return;
     const after=now();
     if(after===null)return;
     if(after>=entry.deadline){close(session.id,1000,'fishing-session-expired');return}
     if(!send(entry,{type:'result',...result}))return;
     if(['fishing-session-closed','fishing-message-limit','invalid-server-time'].includes(result?.reason))
      close(session.id,1008,'fishing-session-ended');
    }catch{close(session.id,1011,'fishing-session-error')}
   };
   for(const [name,listener] of [['message',message],['close',finish],['error',finish]]){
    entry.listeners.push([name,listener]);socket.addEventListener(name,listener);
   }
   if(!send(entry,{type:'fishing-joined',id:session.id,site:session.site,snapshot:session.snapshot,expiresInMs:session.expiresInMs}))
    return deny('fishing-send-failed');
   schedule();
   return failed?deny('fishing-room-unavailable'):{ok:true,id:session.id};
  }catch{
   if(entry&&sockets.get(session.id)===entry)close(session.id,1011,'fishing-admission-failed');
   else{try{session?.close?.()}catch{}}
   return deny('fishing-admission-denied');
  }finally{pending--}
 }
 return Object.freeze({connect,quarantine,reviewedForProduction:false});
}
