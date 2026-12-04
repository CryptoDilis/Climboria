// Private preview only. No cross-origin token forwarding, storage, URL
// credentials, automatic retries, or public gameplay activation.
const PREVIEWS=Object.freeze({
 resource:Object.freeze({host:'https://game-resource-preview.climboria.fun',protocol:'climboria-resource-preview-v1',keys:['type','snapshot']}),
 fishing:Object.freeze({host:'https://game-fishing-preview.climboria.fun',protocol:'climboria-fishing-preview-v1',keys:['type','id','site','snapshot','expiresInMs']})
});
const TICKET=/^[a-f0-9]{64}$/;
const TOKEN=/^[A-Za-z0-9._-]{1,4096}$/;
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
// Internal composition helper. Only these two exact origins/protocols are
// supported. The public wrappers supply the respective strict join adapter.
export async function connectPrivateGamePreview(kind,attach,{getAccessToken,signal,timeoutMs=15000}={}){
 if(!Object.hasOwn(PREVIEWS,kind)||typeof attach!=='function')throw Error('Unknown private preview');
 const {host:HOST,protocol:PROTOCOL,keys}=PREVIEWS[kind];
 if((signal!==undefined&&!(signal instanceof AbortSignal))||typeof getAccessToken!=='function'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>20000||
    globalThis.location?.origin!==HOST||typeof globalThis.WebSocket!=='function')
  throw Error('Private game preview unavailable');
 const abort=new AbortController();
 let socket=null,timer=null,transport=null;
 const cancel=()=>abort.abort();
 if(signal?.aborted)throw Error('Preview admission cancelled');
 signal?.addEventListener('abort',cancel,{once:true});
 function bounded(run){
  return new Promise((resolve,reject)=>{
   if(abort.signal.aborted){reject(Error('Preview admission cancelled'));return}
   const onAbort=()=>reject(Error('Preview admission cancelled'));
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
  if(response.status!==200||response.redirected||response.url!==HOST+'/ticket')throw Error('Preview admission denied');
  const data=await bounded(()=>response.json());
  if(!exact(data,['ticket','protocol','ttlSeconds'])||typeof data.ticket!=='string'||!TICKET.test(data.ticket)||
     data.protocol!==PROTOCOL||data.ttlSeconds!==30||abort.signal.aborted)throw Error('Invalid preview ticket');
  socket=new WebSocket('wss://'+new URL(HOST).host+'/ws',[PROTOCOL,'t-'+data.ticket]);
  transport=await new Promise((resolve,reject)=>{
   let settled=false;
   const listeners=[['message',join],['close',fail],['error',fail]];
   function cleanup(){
    for(const [name,handler] of listeners)socket.removeEventListener(name,handler);
    abort.signal.removeEventListener('abort',fail);
   }
   function fail(){
    if(settled)return;
    settled=true;cleanup();reject(Error('Preview socket admission denied'));
   }
   function join(event){
    if(settled)return;
    try{
     if(abort.signal.aborted||socket.protocol!==PROTOCOL||typeof event.data!=='string'||event.data.length>4096)
      throw Error('Invalid preview admission');
     const packet=JSON.parse(event.data);
     if(!exact(packet,keys)||packet.type!==kind+'-joined')throw Error('Invalid preview admission');
     const admitted=attach(socket,packet);
     settled=true;cleanup();resolve(admitted);
    }catch{fail()}
   }
   for(const [name,handler] of listeners)socket.addEventListener(name,handler);
   abort.signal.addEventListener('abort',fail,{once:true});
   if(abort.signal.aborted)fail();
  });
  if(abort.signal.aborted)throw Error('Preview admission cancelled');
  return transport;
 }catch{
  try{if(transport)transport.close();else socket?.close(1000,'resource-admission-ended')}catch{}
  throw Error('Private game admission unavailable');
 }finally{
  clearTimeout(timer);signal?.removeEventListener('abort',cancel);
 }
}
