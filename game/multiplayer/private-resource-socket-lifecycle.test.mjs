import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateResourceSocketLifecycle} from './private-resource-socket-lifecycle.mjs';

function fixture(){
 let time=0,serial=0,ticks=0,fail=false,hold=null;
 const timers=new Map(),active=new Set(),delays=[];
 const commands={reviewedForProduction:false,
  attach(id,site){
   if(id==='denied')return {ok:false,reason:'unverified-resource-owner'};
   active.add(id);
   return {ok:true,snapshot:{position:{x:2,y:14,z:697}},
    async receive(){return {ok:true}},close(){active.delete(id)}};
  },
  async tick(){ticks++;if(hold)await hold;return {ok:!fail}}
 };
 const lifecycle=createPrivateResourceSocketLifecycle({commands,clock:()=>time,
  setTimer(fn,delay){assert.ok(Number.isInteger(delay)&&delay>=1&&delay<=50);delays.push(delay);const key=++serial;timers.set(key,fn);return key},
  clearTimer(key){timers.delete(key)}
 });
 function socket(){
  const listeners=new Map(),closes=[],sent=[];
  return {listeners,closes,sent,addEventListener:(k,f)=>listeners.set(k,f),
   removeEventListener:k=>listeners.delete(k),send:s=>sent.push(JSON.parse(s)),
   close:(...args)=>closes.push(args),remoteClose:()=>listeners.get('close')?.()};
 }
 function connect(id,site='forest-log',s=socket()){
  return {s,result:lifecycle.connect({sessionId:id,site,socket:s})};
 }
 async function step(ms=50){
  time+=ms;
  const next=timers.entries().next().value;
  assert.ok(next,'expected scheduled room tick');
  timers.delete(next[0]);await next[1]();
 }
 return {lifecycle,connect,step,timers,active,delays,ticks:()=>ticks,
  fail:()=>{fail=true},hold:p=>{hold=p},setTime:n=>{time=n}};
}
test('shared scheduler admits at most two sessions and stops when last closes',async()=>{
 const f=fixture(),a=f.connect('a'),b=f.connect('b','farm-plot');
 assert.equal(a.result.ok,true);assert.equal(b.result.ok,true);
 assert.equal(f.connect('a').result.reason,'resource-session-active');
 assert.equal(f.connect('c').result.reason,'resource-room-full');
 assert.equal(f.timers.size,1);
 await f.step();assert.equal(f.ticks(),1);assert.equal(f.timers.size,1);
 a.s.remoteClose();assert.equal(f.active.size,1);
 b.s.remoteClose();assert.equal(f.active.size,0);assert.equal(f.timers.size,0);
 assert.equal(f.connect('c').result.ok,true);
 assert.equal(f.timers.size,1);
});
test('denied admission creates no scheduler; expiry closes registered capability',async()=>{
 const f=fixture();
 assert.equal(f.connect('denied').result.reason,'unverified-resource-owner');
 assert.equal(f.timers.size,0);
 const a=f.connect('a');assert.equal(a.result.ok,true);
 await f.step(60000);
 assert.deepEqual(a.s.closes,[[1000,'resource-session-expired']]);
 assert.equal(f.active.size,0);assert.equal(f.ticks(),0);assert.equal(f.timers.size,0);
});
test('failed tick or backwards clock quarantines room and all sessions',async()=>{
 const f=fixture(),a=f.connect('a'),b=f.connect('b');
 f.fail();await f.step();
 assert.deepEqual(a.s.closes,[[1011,'resource-room-unavailable']]);
 assert.deepEqual(b.s.closes,[[1011,'resource-room-unavailable']]);
 assert.equal(f.active.size,0);assert.equal(f.timers.size,0);
 assert.equal(f.connect('c').result.reason,'resource-room-unavailable');
 const g=fixture(),c=g.connect('a');await g.step();g.setTime(0);
 assert.equal(g.connect('b').result.reason,'resource-room-unavailable');
 assert.equal(c.s.closes[0][0],1011);assert.equal(g.active.size,0);
});
test('async ticks do not overlap or restart after all sessions leave',async()=>{
 const f=fixture(),a=f.connect('a');
 let finish;f.hold(new Promise(resolve=>{finish=resolve}));
 const pending=f.step();assert.equal(f.ticks(),1);assert.equal(f.timers.size,0);
 assert.equal(f.connect('b').result.reason,'resource-room-busy');
 a.s.remoteClose();finish();await pending;
 assert.equal(f.timers.size,0);assert.equal(f.active.size,0);
});

test('async tick runtime is subtracted from the next delay without overlapping or catch-up ticks',async()=>{
 const f=fixture();assert.equal(f.connect('a').result.ok,true);
 let finish;f.hold(new Promise(resolve=>{finish=resolve}));
 const pending=f.step();assert.equal(f.ticks(),1);assert.equal(f.timers.size,0);
 f.setTime(80);finish();await pending;
 assert.deepEqual(f.delays,[50,20]);assert.equal(f.timers.size,1);
 let finishSlow;f.hold(new Promise(resolve=>{finishSlow=resolve}));
 const next=f.step(20);assert.equal(f.ticks(),2);assert.equal(f.timers.size,0);
 f.setTime(220);finishSlow();await next;
 assert.deepEqual(f.delays,[50,20,1]);
 assert.equal(f.ticks(),2,'no replay of missed ticks');
 assert.equal(f.timers.size,1);
});
