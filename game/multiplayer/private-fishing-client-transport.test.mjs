import test from 'node:test';
import assert from 'node:assert/strict';
import {attachPrivateFishingClientTransport} from './private-fishing-client-transport.mjs';
const id='s_'+'a'.repeat(32),completion='fixture_completion_0001',stack='fixture_stack_0001';
const joined={type:'fishing-joined',id,site:{id:'moonpool',x:434.5,y:5,z:-260},
 snapshot:{serverId:id,roomId:'jarrell-peak',position:{x:434.5,y:5,z:-260}},expiresInMs:60000};
function fixture(){
 let now=0,seq=0;const timers=new Map(),listeners=new Map(),sent=[],closes=[];
 const socket={readyState:1,send:v=>sent.push(JSON.parse(v)),close:(...v)=>closes.push(v),
  addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:(k,v)=>{if(listeners.get(k)===v)listeners.delete(k)}};
 const attach=(j=joined)=>attachPrivateFishingClientTransport(socket,j,{clock:()=>now,setTimer:(fn,ms)=>{const n=++seq;timers.set(n,{fn,at:now+ms});return n},clearTimer:n=>timers.delete(n)});
 const receive=p=>listeners.get('message')?.({data:JSON.stringify({type:'result',...p})});
 const advance=ms=>{now+=ms;for(const [n,t] of [...timers])if(t.at<=now&&timers.has(n)){timers.delete(n);t.fn()}};
 return {socket,attach,receive,advance,sent,closes,listeners,timers};
}
const view=(revision=1,quantity=1)=>({ok:true,revision,backpack:{slots:20,occupied:1,grams:500*quantity,capacityGrams:30000,stacks:[{id:stack,item:'reed-carp',quantity}]}});
test('admitted socket sends strict action packets and renders only server-projected inventory',()=>{
 const f=fixture(),t=f.attach();
 assert.equal(t.begin(),true);assert.equal(t.reel(),false);
 assert.deepEqual(f.sent,[{type:'begin'}]);f.receive({ok:true,reason:'cast-started'});
 assert.equal(t.read().phase,'waiting');t.status();f.receive({ok:true,phase:'bite'});
 assert.equal(t.read().phase,'bite');t.reel();f.receive({ok:true,completionId:completion,itemId:'reed-carp',quantity:1,revision:1});
 assert.equal(t.read().catchResult.itemId,'reed-carp');assert.equal(t.read().inventory,null);
 t.inspect();f.receive(view());assert.equal(t.read().inventory.fish[0].quantity,1);
 assert.equal(t.input(0,1,false),true);assert.deepEqual(f.sent.at(-1),{type:'input',x:0,z:1,sprint:false,sequence:0});
 f.receive({ok:true});assert.equal(t.input(2,0),false);
});
test('pending catch recover and denied action do not mint local inventory',()=>{
 const f=fixture(),t=f.attach();t.reel();f.receive({ok:false,reason:'storage-destination-full',pending:true,completionId:completion});
 assert.equal(t.read().catchResult.pending,true);assert.equal(t.read().inventory,null);
 t.recover();f.receive({ok:true,completionId:completion,itemId:'reed-carp',quantity:1,revision:2});
 assert.equal(t.read().catchResult.pending,false);assert.equal(t.read().inventory,null);
 t.inspect();f.receive(view(2));assert.equal(t.read().inventory.fish.length,1);
});
test('unsolicited, invalid and stale responses close transport',()=>{
 for(const mode of ['unsolicited','invalid-fish','stale-revision','invalid-phase']){
  const f=fixture(),t=f.attach();
  if(mode==='unsolicited')f.receive({ok:true,phase:'bite'});
  if(mode==='invalid-fish'){t.reel();f.receive({ok:true,completionId:completion,itemId:'climb',quantity:1,revision:1})}
  if(mode==='stale-revision'){t.inspect();f.receive(view(2));t.inspect();f.receive(view(1))}
  if(mode==='invalid-phase'){t.status();f.receive({ok:true,phase:'invented'})}
  assert.equal(t.read().closed,true);assert.equal(f.listeners.size,0);assert.equal(f.timers.size,0);
 }
});
test('request timeout, admission expiry and invalid join fail closed',()=>{
 const a=fixture(),t=a.attach();t.status();a.advance(5000);
 assert.equal(t.read().closed,true);assert.equal(t.begin(),false);
 const b=fixture(),u=b.attach();b.advance(60000);assert.equal(u.read().closed,true);
 const c=fixture();assert.throws(()=>c.attach({...joined,snapshot:{...joined.snapshot,serverId:'forged'}}),/Invalid private fishing admission/);
});

test('position reads are serialized and reject inconsistent or regressed server observations',()=>{
 const f=fixture(),t=f.attach(),p={x:434.5,y:5,z:-260};
 assert.equal(t.readPosition(),null);
 assert.equal(t.position(),true);assert.equal(t.status(),false);
 assert.deepEqual(f.sent.at(-1),{type:'position'});
 f.receive({ok:true,position:p,observedAtMs:100});
 assert.deepEqual(t.readPosition(),{position:p,observedAtMs:100});
 assert.equal(Object.isFrozen(t.readPosition().position),true);
 t.position();f.receive({ok:true,position:{...p,x:p.x+1},observedAtMs:100});
 assert.equal(t.read().closed,true);assert.equal(t.readPosition(),null);
 const g=fixture(),u=g.attach();
 u.position();g.receive({ok:true,position:p,observedAtMs:100});
 u.position();g.receive({ok:true,position:p,observedAtMs:99});
 assert.equal(u.read().closed,true);
});
test('position denial clears projection without inventing a coordinate',()=>{
 const f=fixture(),t=f.attach();
 t.position();f.receive({ok:true,position:joined.snapshot.position,observedAtMs:100});
 t.position();f.receive({ok:false,reason:'fishing-position-unavailable'});
 assert.equal(t.readPosition(),null);assert.equal(t.read().closed,false);
 t.position();f.receive({ok:true,position:joined.snapshot.position,observedAtMs:99});
 assert.equal(t.read().closed,true,'temporary denial must not reset observation ordering');
});

test('owner stamina is immutable, observation scoped and cleared with position denial',()=>{
 const f=fixture(),t=f.attach(),p=joined.snapshot.position;
 assert.equal(t.readStamina(),null);
 t.position();f.receive({ok:true,position:p,observedAtMs:100,stamina:18,sprintExhausted:true});
 assert.deepEqual(t.readStamina(),{stamina:18,sprintExhausted:true,observedAtMs:100});
 assert.equal(Object.isFrozen(t.readStamina()),true);
 t.position();f.receive({ok:false,reason:'fishing-position-unavailable'});
 assert.equal(t.readStamina(),null);assert.equal(t.readPosition(),null);
 t.position();f.receive({ok:true,position:p,observedAtMs:101,stamina:40,sprintExhausted:false});
 assert.equal(t.readStamina().stamina,40);
 t.position();f.receive({ok:true,position:p,observedAtMs:101,stamina:41,sprintExhausted:false});
 assert.equal(t.read().closed,true);assert.equal(t.readStamina(),null);
});
test('malformed, inconsistent or downgraded stamina response fails closed',()=>{
 for(const vitals of [{stamina:-1,sprintExhausted:false},{stamina:201,sprintExhausted:false},{stamina:0,sprintExhausted:false},{stamina:40,sprintExhausted:true},{stamina:20},{sprintExhausted:false},{}]){
  const f=fixture(),t=f.attach(),p=joined.snapshot.position;
  t.position();f.receive({ok:true,position:p,observedAtMs:100,stamina:100,sprintExhausted:false});
  t.position();f.receive({ok:true,position:p,observedAtMs:101,...vitals});
  assert.equal(t.read().closed,true);assert.equal(t.readStamina(),null);
 }
});
