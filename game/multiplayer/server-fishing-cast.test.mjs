import test from 'node:test';
import assert from 'node:assert/strict';
import {createServerFishingCast} from './server-fishing-cast.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
const ROOM='jarrell-peak', A='server_session_0001', B='server_session_0002', ACCOUNT='registered_account_001';
function fixture(){
 let now=0,contact=true,registered=true,owner=ACCOUNT;
 const clock=()=>now;
 const movement=new ServerGroundMovement({roomId:ROOM,clock,spawn:{x:0,z:0},
  sampleWalkableGround:()=>0,collision:{roomId:ROOM,clearMovement:()=>true}});
 movement.join(A);movement.join(B);
 const fishing=createServerFishingCast({movement,clock,sites:[{id:'bank',x:0,y:0,z:0}],
  resolveOwner:(id,roomId)=>({sessionId:id,roomId,accountId:owner,registered,actorType:'player'}),
  verifyContact:()=>contact,chooseBiteDelay:()=>1800});
 return {fishing,movement,advance(ms=100){now+=ms;movement.tick();return fishing.tick()},
  jump(ms){now+=ms},contact(v){contact=v},registered(v){registered=v},owner(v){owner=v}};
}
test('server ticks produce a bite; reel is single use and no reward is issued',()=>{
 const f=fixture();assert.equal(f.fishing.begin(A,'bank').ok,true);
 assert.equal(f.fishing.reel(A).reason,'bite-not-ready');
 for(let i=0;i<17;i++)assert.equal(f.advance().biting,0);
 assert.equal(f.advance().biting,1);
 assert.deepEqual(f.fishing.reel(A),{ok:true,reason:'validated-cast',siteId:'bank',accountId:ACCOUNT});
 assert.equal(f.fishing.reel(A).reason,'no-active-cast');
});
test('reject unknown sites, unregistered owners and parallel casts for one account',()=>{
 const f=fixture();assert.equal(f.fishing.begin(A,'unknown').ok,false);
 f.registered(false);assert.equal(f.fishing.begin(A,'bank').ok,false);
 f.registered(true);assert.equal(f.fishing.begin(A,'bank').ok,true);
 assert.equal(f.fishing.begin(B,'bank').reason,'cast-already-active');
 assert.equal(f.fishing.reel(B).ok,false);
});
test('server movement beyond cast drift cancels a cast',()=>{
 const f=fixture();assert.equal(f.fishing.begin(A,'bank').ok,true);
 for(let i=0;i<3;i++){assert.equal(f.movement.input(A,{x:1,z:0,sequence:i}).ok,true);f.advance()}
 assert.equal(f.fishing.reel(A).reason,'no-active-cast');
});
test('loss of verified contact or owner cancels before settlement',()=>{
 const f=fixture();f.fishing.begin(A,'bank');f.contact(false);
 assert.equal(f.advance().cancelled,1);f.contact(true);f.fishing.begin(A,'bank');
 f.owner('different_account_001');assert.equal(f.advance().cancelled,1);
});
test('scheduler gaps and stale movement fail closed',()=>{
 const f=fixture();f.fishing.begin(A,'bank');assert.equal(f.advance(300).cancelled,1);
 f.fishing.begin(A,'bank');f.jump(150);assert.equal(f.fishing.tick().cancelled,1);
});
test('expired bites and disconnected sessions do not grant completion',()=>{
 const f=fixture();f.fishing.begin(A,'bank');for(let i=0;i<48;i++)f.advance();
 assert.equal(f.fishing.reel(A).ok,false);
 f.fishing.begin(A,'bank');f.movement.disconnect(A);assert.equal(f.advance().cancelled,1);
});
test('unreviewed contact and malformed authored sites are denied',()=>{
 assert.throws(()=>createServerFishingCast({}),/Explicit server movement/);
 const f=fixture();f.contact(false);assert.equal(f.fishing.begin(A,'bank').ok,false);
});

test('private begin diagnostics distinguish stale observations from terrain and owner denial without changing client response',t=>{
 const warnings=t.mock.method(console,'warn',()=>{});
 const f=fixture();
 f.jump(101);
 assert.deepEqual(f.fishing.begin(A,'bank'),{ok:false,reason:'unverified-fishing-contact'});
 assert.deepEqual(warnings.mock.calls.at(-1).arguments,['private-fishing-begin-denied',JSON.stringify({reason:'snapshot-age',ageMs:101})]);
 f.advance();f.contact(false);
 assert.deepEqual(f.fishing.begin(A,'bank'),{ok:false,reason:'unverified-fishing-contact'});
 assert.deepEqual(warnings.mock.calls.at(-1).arguments,['private-fishing-begin-denied',JSON.stringify({reason:'terrain-contact',ageMs:0})]);
 f.contact(true);f.registered(false);
 assert.deepEqual(f.fishing.begin(A,'bank'),{ok:false,reason:'unverified-fishing-contact'});
 assert.deepEqual(warnings.mock.calls.at(-1).arguments,['private-fishing-begin-denied',JSON.stringify({reason:'owner-unverified',ageMs:null})]);
 f.registered(true);
 assert.ok(f.fishing.begin(A,'bank').ok);
 assert.equal(warnings.mock.callCount(),3);
});

test('private reel denial diagnostics preserve fail-closed freshness and contact validation',t=>{
 const warnings=t.mock.method(console,'warn',()=>{});
 const f=fixture();
 assert.ok(f.fishing.begin(A,'bank').ok);
 for(let i=0;i<18;i++)f.advance();
 f.jump(101);
 assert.deepEqual(f.fishing.reel(A),{ok:false,reason:'cast-no-longer-valid'});
 assert.deepEqual(warnings.mock.calls.at(-1).arguments,['private-fishing-reel-denied',JSON.stringify({reason:'snapshot-age',ageMs:101,tickAgeMs:101})]);
 assert.equal(f.fishing.reel(A).reason,'no-active-cast');
 f.advance();
 assert.ok(f.fishing.begin(A,'bank').ok);
 for(let i=0;i<18;i++)f.advance();
 f.contact(false);
 assert.deepEqual(f.fishing.reel(A),{ok:false,reason:'cast-no-longer-valid'});
 assert.deepEqual(warnings.mock.calls.at(-1).arguments,['private-fishing-reel-denied',JSON.stringify({reason:'terrain-contact',ageMs:0,tickAgeMs:0})]);
});
