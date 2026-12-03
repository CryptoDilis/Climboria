import test from 'node:test';
import assert from 'node:assert/strict';
import {attachPrivateResourceClientTransport} from './private-resource-client-transport.mjs';
import {attachPrivateResourceSocket} from './private-resource-socket.mjs';

function socketPair(){
 function endpoint(){
  const listeners=new Map();
  return {readyState:1,peer:null,
   addEventListener:(name,listener)=>listeners.set(name,listener),
   removeEventListener:name=>listeners.delete(name),
   emit:(name,data)=>listeners.get(name)?.({data}),
   send(data){this.peer.emit('message',data)},
   close(){this.readyState=3;this.peer.emit('close')},
  };
 }
 const client=endpoint(),server=endpoint();
 client.peer=server;server.peer=client;
 return {client,server};
}

test('browser transport sends bounded intents and inspects the server reply',async()=>{
 const {client,server}=socketPair(),intents=[];
 let joined,closed=false;
 client.addEventListener('message',event=>{joined=JSON.parse(event.data)});
 const commands={attach:()=>({ok:true,snapshot:{position:{x:2,y:14,z:697}},
  close:()=>{closed=true},
  receive:async packet=>{
   intents.push(JSON.parse(packet));
   return {ok:true};
  },
 })};
 assert.equal(attachPrivateResourceSocket({commands,socket:server}).ok,true);
 const transport=attachPrivateResourceClientTransport(client,joined);
 assert.deepEqual(transport.initialPosition,{x:2,y:14,z:697});
 const movement=transport.move(1,0);
 assert.equal((await transport.status()).reason,'resource-command-pending');
 assert.equal((await movement).ok,true);
 assert.equal((await transport.begin('gather')).ok,true);
 assert.equal((await transport.inspect()).ok,true);
 assert.deepEqual(intents,[{type:'input',x:1,z:0,sprint:false,sequence:0},{type:'begin',action:'gather'},{type:'inspect'}]);
 transport.close();
 assert.equal(closed,true);
 assert.equal((await transport.status()).reason,'resource-session-closed');
});
