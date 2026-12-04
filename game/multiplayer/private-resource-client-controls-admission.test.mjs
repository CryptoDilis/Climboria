import test from 'node:test';
import assert from 'node:assert/strict';
import {connectPrivateResourcePreview} from './private-resource-client-controls-admission.mjs';
import {openPrivateResourceScene} from './private-resource-client-controls-entry.mjs';
const HOST='https://game-resource-preview.climboria.fun',PROTOCOL='climboria-resource-preview-v1';
const ticket='a'.repeat(64);
function fixture(t,{origin=HOST,reply={ticket,protocol:PROTOCOL,ttlSeconds:30},status=200,protocol=PROTOCOL,join=true}={}){
 const saved=new Map(),requests=[],sockets=[];
 function replace(key,value){
  saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));
  Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
 }
 class Socket{
  constructor(url,protocols){
   this.url=url;this.protocols=protocols;this.protocol=protocol;this.readyState=1;this.listeners=new Map();this.sent=[];this.closes=0;
   sockets.push(this);
   if(join)queueMicrotask(()=>this.emit('message',{data:JSON.stringify({type:'resource-joined',snapshot:{position:{x:2,y:14,z:697}}})}));
  }
  addEventListener(k,f){if(!this.listeners.has(k))this.listeners.set(k,new Set());this.listeners.get(k).add(f)}
  removeEventListener(k,f){this.listeners.get(k)?.delete(f)}
  emit(k,e){for(const f of [...(this.listeners.get(k)??[])])f(e)}
  send(raw){this.sent.push(JSON.parse(raw));queueMicrotask(()=>this.emit('message',{data:JSON.stringify({type:'resource-result',result:{ok:true}})}))}
  close(){this.closes++;this.readyState=3}
 }
 replace('location',{origin});replace('WebSocket',Socket);
 replace('fetch',async(url,options)=>{requests.push({url,options});return {status,redirected:false,url,json:async()=>reply}});
 t.after(()=>{for(const [key,desc] of saved){if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key]}});
 return {requests,sockets};
}
test('same-origin registered admission uses authorization header then single-use socket subprotocol',async t=>{
 const f=fixture(t);
 const transport=await connectPrivateResourcePreview({getAccessToken:async()=> 'fixture.token'});
 assert.equal(f.requests.length,1);
 const {url,options}=f.requests[0];assert.equal(url,HOST+'/ticket');
 assert.equal(options.method,'POST');assert.equal(options.headers.Authorization,'Bearer fixture.token');
 assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
 assert.equal(f.sockets[0].url,'wss://game-resource-preview.climboria.fun/ws');
 assert.deepEqual(f.sockets[0].protocols,[PROTOCOL,'t-'+ticket]);
 assert.deepEqual(transport.initialPosition,{x:2,y:14,z:697});
 assert.equal((await transport.begin('gather')).ok,true);
 assert.deepEqual(f.sockets[0].sent,[{type:'begin',action:'gather'}]);
 transport.close();assert.equal(f.sockets[0].closes,1);
});
test('foreign origins fail before obtaining credentials or requesting tickets',async t=>{
 const f=fixture(t,{origin:'https://climboria.fun'});let calls=0;
 await assert.rejects(connectPrivateResourcePreview({getAccessToken:()=>{calls++;return 'fixture.token'}}));
 assert.equal(calls,0);assert.equal(f.requests.length,0);assert.equal(f.sockets.length,0);
});
test('invalid ticket metadata cannot open a socket',async t=>{
 const f=fixture(t,{reply:{ticket,protocol:PROTOCOL,ttlSeconds:31}});
 await assert.rejects(connectPrivateResourcePreview({getAccessToken:()=> 'fixture.token'}));
 assert.equal(f.requests.length,1);assert.equal(f.sockets.length,0);
});
test('incorrect negotiated protocol closes socket without admitting gameplay',async t=>{
 const f=fixture(t,{protocol:'unexpected'});
 await assert.rejects(connectPrivateResourcePreview({getAccessToken:()=> 'fixture.token'}));
 assert.equal(f.sockets[0].closes,1);assert.equal(f.sockets[0].sent.length,0);
});
test('cancellation during socket admission closes pending connection without sending game commands',async t=>{
 const f=fixture(t,{join:false}),abort=new AbortController();
 const pending=connectPrivateResourcePreview({getAccessToken:()=> 'fixture.token',signal:abort.signal});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(f.sockets.length,1);
 abort.abort();await assert.rejects(pending);
 assert.equal(f.sockets[0].closes,1);assert.equal(f.sockets[0].sent.length,0);
});

test('scene setup failure after admission releases socket without gameplay commands',async t=>{
 const f=fixture(t);
 await assert.rejects(openPrivateResourceScene({getAccessToken:()=> 'fixture.token',draw(){}}));
 assert.equal(f.sockets.length,1);assert.equal(f.sockets[0].closes,1);
 assert.equal(f.sockets[0].sent.length,0);
});
