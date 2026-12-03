// Owns one already admitted socket. Each command waits for its server reply
// before another can be sent because the wire protocol carries no request ID.
const ACTIONS=new Set(['gather','plant','harvest','clear']);
const deny=reason=>({ok:false,reason});
const coordinate=value=>Number.isFinite(value)&&Math.abs(value)<50000;
const position=value=>value&&['x','y','z'].every(axis=>coordinate(value[axis]));

export function attachPrivateResourceClientTransport(socket,joined,{timeoutMs=5000}={}){
 if(socket?.readyState!==1||!['send','close','addEventListener','removeEventListener'].every(key=>typeof socket[key]==='function')||
    joined?.type!=='resource-joined'||!position(joined.snapshot?.position)||
    !Number.isSafeInteger(timeoutMs)||timeoutMs<100||timeoutMs>10000)
  throw Error('Invalid private resource admission');
 let outstanding=null,closed=false,sequence=0;
 function finish(result){
  const request=outstanding;
  if(!request)return;
  outstanding=null;
  clearTimeout(request.timer);
  request.resolve(result);
 }
 function close(){
  if(closed)return;
  closed=true;
  finish(deny('resource-session-closed'));
  for(const [name,listener] of listeners)socket.removeEventListener(name,listener);
  try{socket.close(1000,'resource-client-ended')}catch{}
 }
 function receive(event){
  if(!outstanding||typeof event.data!=='string'||event.data.length>65536){close();return}
  let message;
  try{message=JSON.parse(event.data)}catch{close();return}
  const result=message?.result;
  if(message?.type!=='resource-result'||!result||typeof result.ok!=='boolean'||
     (!result.ok&&(typeof result.reason!=='string'||result.reason.length>100))){
   close();return;
  }
  finish(result);
 }
 const listeners=[['message',receive],['close',close],['error',close]];
 for(const [name,listener] of listeners)socket.addEventListener(name,listener);
 function request(packet){
  if(closed||socket.readyState!==1){close();return Promise.resolve(deny('resource-session-closed'))}
  if(outstanding)return Promise.resolve(deny('resource-command-pending'));
  return new Promise(resolve=>{
   outstanding={resolve,timer:setTimeout(close,timeoutMs)};
   try{socket.send(JSON.stringify(packet))}catch{close()}
  });
 }
 return Object.freeze({
  initialPosition:Object.freeze({...joined.snapshot.position}),
  move(x,z,sprint=false){
   if(!Number.isFinite(x)||Math.abs(x)>1||!Number.isFinite(z)||Math.abs(z)>1||typeof sprint!=='boolean')
    return Promise.resolve(deny('invalid-resource-input'));
   return request({type:'input',x,z,sprint,sequence:sequence++});
  },
  begin(action){
   return ACTIONS.has(action)?request({type:'begin',action}):Promise.resolve(deny('invalid-resource-action'));
  },
  status:()=>request({type:'status'}),
  inspect:()=>request({type:'inspect'}),
  close,
 });
}
