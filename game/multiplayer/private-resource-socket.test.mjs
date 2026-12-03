import test from 'node:test';
import assert from 'node:assert/strict';
import {attachPrivateResourceSocket} from './private-resource-socket.mjs';

test('resource socket caps input and drops an outstanding reply on close',async()=>{
 const listeners=new Map(),sent=[];
 let release,closed=0;
 const socket={
  addEventListener:(name,listener)=>listeners.set(name,listener),
  removeEventListener:name=>listeners.delete(name),
  send:message=>sent.push(JSON.parse(message)),
  close:(code,reason)=>assert.deepEqual([code,reason],[1008,'resource-message-limit']),
 };
 const commands={attach:(id,site)=>{
  assert.deepEqual([id,site],['registered-session','forest-log']);
  return {ok:true,snapshot:{position:{x:2,y:14,z:697}},
   receive:()=>new Promise(resolve=>{release=resolve}),close:()=>closed++};
 }};
 assert.equal(attachPrivateResourceSocket({commands,socket,sessionId:'registered-session',site:'forest-log',clock:()=>100}).ok,true);
 const receive=listeners.get('message');
 const first=receive({data:'{"type":"inspect"}'});
 for(let n=0;n<24;n++)await receive({data:'{"type":"inspect"}'});
 release({ok:true});
 await first;
 assert.equal(closed,1);
 assert.equal(listeners.size,0);
 assert.deepEqual(sent.map(message=>message.type),['resource-joined']);
});

test('resource socket delivers a session response and closes when registration is revoked',async()=>{
 const listeners=new Map(),sent=[],closes=[];
 let authorized=true;
 const socket={
  addEventListener:(name,listener)=>listeners.set(name,listener),
  removeEventListener:name=>listeners.delete(name),
  send:message=>sent.push(JSON.parse(message)),
  close:(...args)=>closes.push(args),
 };
 const commands={attach:()=>({ok:true,snapshot:{},close(){},
  receive:async()=>authorized?{ok:true,inRange:true}:{ok:false,reason:'unverified-resource-owner'},
 })};
 assert.equal(attachPrivateResourceSocket({commands,socket}).ok,true);
 await listeners.get('message')({data:'{"type":"status"}'});
 assert.deepEqual(sent[1],{type:'resource-result',result:{ok:true,inRange:true}});
 authorized=false;
 await listeners.get('message')({data:'{"type":"status"}'});
 assert.deepEqual(closes,[[1008,'resource-session-denied']]);
 assert.equal(sent.length,2);
});
