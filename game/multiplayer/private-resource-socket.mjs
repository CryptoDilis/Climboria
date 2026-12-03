// The private host supplies registered admission and owns the room timer.
export function attachPrivateResourceSocket({commands,sessionId,site,socket,clock=Date.now,onClosed=()=>{}}={}){
 if(!socket||!['send','close','addEventListener','removeEventListener'].every(key=>typeof socket[key]==='function'))
  return {ok:false,reason:'invalid-resource-socket'};
 const startedAt=clock();
 if(!Number.isSafeInteger(startedAt)||startedAt<0)return {ok:false,reason:"resource-clock-unavailable"};
 const session=commands.attach(sessionId,site);
 if(!session.ok)return session;
 let closed=false,pending=false,windowStart=startedAt,messages=0;
 function close(code=1000,reason='resource-session-closed'){
  if(closed)return;
  closed=true;
  for(const [name,listener] of listeners)socket.removeEventListener(name,listener);
  session.close();
  try{socket.close(code,reason)}catch{}
  onClosed();
 }
 function send(message){
  if(closed)return;
  try{socket.send(JSON.stringify(message))}catch{close(1011,'resource-send-failed')}
 }
 async function receive(event){
  if(closed)return;
  const now=clock();
  if(!Number.isSafeInteger(now)||now<windowStart){close(1011,'resource-clock-unavailable');return}
  if(now-windowStart>=1000){windowStart=now;messages=0}
  if(++messages>24){close(1008,'resource-message-limit');return}
  if(pending)return;
  pending=true;
  try{
   const result=await session.receive(event.data);
   if(['unverified-resource-owner','resource-session-closed'].includes(result.reason)){
    close(1008,'resource-session-denied');return;
   }
   send({type:'resource-result',result});
  }catch{close(1011,'resource-command-unavailable')}
  finally{pending=false}
 }
 const onClose=()=>close();
 const listeners=[['message',receive],['close',onClose],['error',onClose]];
 try{
  for(const [name,listener] of listeners)socket.addEventListener(name,listener);
  send({type:'resource-joined',snapshot:session.snapshot});
 }catch{close(1011,'resource-session-unavailable')}
 return closed?{ok:false,reason:'resource-session-unavailable'}:Object.freeze({ok:true,close});
}
