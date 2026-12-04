import {attachPrivateResourceClientTransport} from './private-resource-client-transport.mjs';

// Private preview only. No cross-origin token forwarding, storage, URL
// credentials, automatic retries, or public gameplay activation.
const HOST='https://game-resource-preview.climboria.fun';
const PROTOCOL='climboria-resource-preview-v1';
const TICKET=/^[a-f0-9]{64}$/;
const TOKEN=/^[A-Za-z0-9._-]{1,4096}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export async function connectPrivateResourcePreview({getAccessToken,signal,timeoutMs=15000}={}){
 if((signal!==undefined&&!(signal instanceof AbortSignal))||typeof getAccessToken!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>20000||
    globalThis.location?.origin!==HOST||typeof globalThis.WebSocket!=='function')
  throw Error('Private resource preview unavailable');
 const abort=new AbortController();
 let socket=null,timer=null,transport=null;
 const cancel=()=>abort.abort();
 if(signal?.aborted)throw Error('Resource admission cancelled');
 signal?.addEventListener('abort',cancel,{once:true});
 function bounded(run){
  return new Promise((resolve,reject)=>{
   if(abort.signal.aborted){reject(Error('Resource admission cancelled'));return}
   const onAbort=()=>reject(Error('Resource admission cancelled'));
   abort.signal.addEventListener('abort',onAbort,{once:true});
   Promise.resolve().then(run).then(resolve,reject).finally(()=>abort.signal.removeEventListener('abort',onAbort));
  });
 }
 try{
  timer=setTimeout(cancel,timeoutMs);
  const token=await bounded(()=>getAccessToken());
  if(typeof token!=='string'||!TOKEN.test(token)||abort.signal.aborted)throw Error('Registered login required');
  const response=await bounded(()=>fetch(HOST+'/ticket',{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json'},
   cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:abort.signal}));
  if(response.status!==200||response.redirected||response.url!==HOST+'/ticket')throw Error('Resource admission denied');
  const data=await bounded(()=>response.json());
  if(!exact(data,['ticket','protocol','ttlSeconds'])||typeof data.ticket!=='string'||!TICKET.test(data.ticket)||
     data.protocol!==PROTOCOL||data.ttlSeconds!==30||abort.signal.aborted)throw Error('Invalid resource ticket');
  socket=new WebSocket('wss://game-resource-preview.climboria.fun/ws',[PROTOCOL,'t-'+data.ticket]);
  transport=await new Promise((resolve,reject)=>{
   let settled=false;
   const listeners=[['message',join],['close',fail],['error',fail]];
   function cleanup(){
    for(const [name,handler] of listeners)socket.removeEventListener(name,handler);
    abort.signal.removeEventListener('abort',fail);
   }
   function fail(){
    if(settled)return;
    settled=true;cleanup();reject(Error('Resource socket admission denied'));
   }
   function join(event){
    if(settled)return;
    try{
     if(abort.signal.aborted||socket.protocol!==PROTOCOL||typeof event.data!=='string'||event.data.length>4096)
      throw Error('Invalid resource admission');
     const packet=JSON.parse(event.data);
     if(!exact(packet,['type','snapshot'])||packet.type!=='resource-joined')throw Error('Invalid resource admission');
     const admitted=attachPrivateResourceClientTransport(socket,packet);
     settled=true;cleanup();resolve(admitted);
    }catch{fail()}
   }
   for(const [name,handler] of listeners)socket.addEventListener(name,handler);
   abort.signal.addEventListener('abort',fail,{once:true});
   if(abort.signal.aborted)fail();
  });
  if(abort.signal.aborted)throw Error('Resource admission cancelled');
  return transport;
 }catch{
  try{if(transport)transport.close();else socket?.close(1000,'resource-admission-ended')}catch{}
  throw Error('Private resource admission unavailable');
 }finally{
  clearTimeout(timer);signal?.removeEventListener('abort',cancel);
 }
}
