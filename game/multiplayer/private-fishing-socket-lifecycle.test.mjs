import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateFishingSocketLifecycle} from './private-fishing-socket-lifecycle.mjs';
const sid=n=>'s_'+n.toString(16).padStart(32,'0');
function fixture(){
 let now=1000,seq=0,ticks=0,closed=0,fail=false,wait=null,serial=0;
 const timers=new Map();
 const gateway={reviewedForProduction:false,tick(){ticks++;return {ok:!fail}},
  async connect(ticket){
   if(ticket!=='verified')return {ok:false,reason:'invalid-fishing-ticket'};
   const id=sid(++seq);
   return {ok:true,id,site:{id:'moonpool'},snapshot:{position:{x:1,y:2,z:3}},expiresInMs:60000,
    receive:async raw=>{if(wait)await wait;return raw==='limited'?{ok:false,reason:'fishing-message-limit'}:{ok:true,phase:'idle'}},
    close(){closed++}};
  }};
 const lifecycle=createPrivateFishingSocketLifecycle({gateway,clock:()=>now,
  setTimer:fn=>{const id=++serial;timers.set(id,fn);return id},clearTimer:id=>timers.delete(id)});
 function socket(){
  const listeners=new Map(),sent=[],closes=[];
  return {sent,closes,listeners,addEventListener(k,v){listeners.set(k,v)},removeEventListener(k,v){if(listeners.get(k)===v)listeners.delete(k)},
   send(v){sent.push(JSON.parse(v))},close(code,reason){closes.push({code,reason})},
   emit:(k,event)=>listeners.get(k)?.(event)};
 }
 function step(ms=100){
  now+=ms;const entries=[...timers];timers.clear();for(const [,fn] of entries)fn();
 }
 return {lifecycle,socket,step,timers,stats:()=>({ticks,closed}),fail:()=>fail=true,wait:p=>wait=p};
}
test('only admitted private sockets receive results and share one scheduler',async()=>{
 const f=fixture(),a=f.socket(),b=f.socket(),c=f.socket();
 assert.equal((await f.lifecycle.connect('invalid',a)).ok,false);
 assert.equal((await f.lifecycle.connect('verified',a)).ok,true);
 assert.equal((await f.lifecycle.connect('verified',b)).ok,true);
 assert.equal((await f.lifecycle.connect('verified',c)).reason,'fishing-room-full');
 assert.equal(a.sent[0].type,'fishing-joined');assert.equal(f.timers.size,1);
 f.step();assert.equal(f.stats().ticks,1);assert.equal(f.timers.size,1);
 await a.emit('message',{data:'status'});assert.equal(a.sent[1].phase,'idle');assert.equal(b.sent.length,1);
 a.emit('close');b.emit('error');assert.equal(f.stats().closed,2);
 assert.equal(f.timers.size,0);assert.equal(a.listeners.size,0);assert.equal(b.listeners.size,0);
});
test('expiry closes capability and prevents late responses',async()=>{
 const f=fixture(),a=f.socket();await f.lifecycle.connect('verified',a);
 let release;f.wait(new Promise(r=>release=r));
 const pending=a.emit('message',{data:'status'});f.step(60000);release();await pending;
 assert.equal(a.sent.length,1);assert.equal(a.closes[0].reason,'fishing-session-expired');
 assert.equal(f.stats().closed,1);assert.equal(f.timers.size,0);
});
test('scheduler denial quarantines every socket and blocks new admission',async()=>{
 const f=fixture(),a=f.socket(),b=f.socket();await f.lifecycle.connect('verified',a);await f.lifecycle.connect('verified',b);
 f.fail();f.step();assert.equal(a.closes[0].code,1011);assert.equal(b.closes[0].code,1011);
 assert.equal(f.stats().closed,2);assert.equal(f.timers.size,0);
 assert.equal((await f.lifecycle.connect('verified',f.socket())).reason,'fishing-room-unavailable');
});
test('gateway message limit closes only offending socket',async()=>{
 const f=fixture(),a=f.socket(),b=f.socket();await f.lifecycle.connect('verified',a);await f.lifecycle.connect('verified',b);
 await a.emit('message',{data:'limited'});assert.equal(a.closes[0].code,1008);assert.equal(a.listeners.size,0);
 assert.equal(b.closes.length,0);assert.equal(f.timers.size,1);f.step();assert.equal(f.stats().ticks,1);
});

test('scheduler compensates for tick work without replaying missed ticks',async()=>{
 let now=1000,serial=0,ticks=0,work=20;
 const timers=new Map();
 const gateway={reviewedForProduction:false,tick(){ticks++;now+=work;return {ok:true}},
  async connect(){return {ok:true,id:sid(1),site:{id:'moonpool'},snapshot:{position:{x:1,y:2,z:3}},expiresInMs:60000,
   receive:async()=>({ok:true}),close(){}}}};
 const lifecycle=createPrivateFishingSocketLifecycle({gateway,clock:()=>now,
  setTimer:(fn,delay)=>{const id=++serial;timers.set(id,{fn,delay});return id},clearTimer:id=>timers.delete(id)});
 const socket={addEventListener(){},removeEventListener(){},send(){},close(){}};
 assert.ok((await lifecycle.connect('verified',socket)).ok);
 function runNext(expectedDelay,extra=0){
  assert.equal(timers.size,1);const [id,entry]=[...timers][0];
  assert.equal(entry.delay,expectedDelay);timers.delete(id);now+=entry.delay+extra;entry.fn();
 }
 runNext(50);assert.equal(ticks,1);
 work=80;runNext(30);assert.equal(ticks,2);
 work=0;runNext(1,200);assert.equal(ticks,3);
 runNext(50);assert.equal(ticks,4);
 lifecycle.quarantine();assert.equal(timers.size,0);
});
