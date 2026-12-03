import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateResourceSocketGateway} from './private-resource-socket-gateway.mjs';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10';
const B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
function fixture(){
 let now=0,serial=0,tail=Promise.resolve(),rows=new Map();
 const allowed=new Set([A,B]),timers=new Map();
 const storage={transaction(fn){
  const task=tail.then(async()=>{
   const draft=structuredClone(rows);
   const result=await fn({get:async k=>draft.get(k),put:async(k,v)=>draft.set(k,structuredClone(v)),
    delete:async k=>draft.delete(k),list:async({prefix,limit})=>new Map([...draft].filter(([k])=>k.startsWith(prefix)).slice(0,limit))});
   rows=draft;return result;
  });tail=task.catch(()=>{});return task;
 }};
 function make(site='forest-log'){
  return createPrivateResourceSocketGateway({storage,site,spawn:{x:2,z:697},terraceSpawn:{x:552,z:322},
   gatherMs:200,regrowthTickMs:500,clock:()=>now,allowAccount:id=>allowed.has(id),
   resolveItem:id=>['wood','fiber'].includes(id)?{id,weightGrams:500,stackLimit:3}:null,
   sessionId:()=> 's_'+(++serial).toString(16).padStart(32,'0'),
   setTimer(fn,delay){assert.equal(delay,50);const id=++serial;timers.set(id,fn);return id},
   clearTimer:id=>timers.delete(id),
  });
 }
 function socket(){
  const listeners=new Map(),sent=[],closes=[];
  return {sent,closes,addEventListener:(k,f)=>listeners.set(k,f),removeEventListener:k=>listeners.delete(k),
   send:s=>sent.push(JSON.parse(s)),close:(...args)=>closes.push(args),
   async request(intent){await listeners.get('message')?.({data:JSON.stringify(intent)});return sent.at(-1)?.result},
   disconnect:()=>listeners.get('close')?.()};
 }
 async function step(){
  now+=50;
  const scheduled=[...timers];assert.ok(scheduled.length);
  for(const [id,fn] of scheduled){if(timers.delete(id))await fn()}
 }
 return {make,socket,step,allowed,timers,at:n=>{now=n}};
}
test('single-use tickets bind owner, fixed site and durable backpack over real resource commands',async()=>{
 const f=fixture(),g=f.make(),a=f.socket(),b=f.socket();
 assert.equal((await g.issueVerifiedAccount('invalid')).ok,false);
 const ticket=await g.issueVerifiedAccount(A);assert.equal(ticket.ok,true);
 const pair=await Promise.all([g.connect(ticket.ticket,a),g.connect(ticket.ticket,b)]);
 assert.equal(pair.filter(r=>r.ok).length,1);
 const player=pair[0].ok?a:b;
 assert.equal(player.sent[0].type,'resource-joined');
 const duplicate=await g.issueVerifiedAccount(A);
 assert.equal((await g.connect(duplicate.ticket,f.socket())).reason,'resource-account-active');
 const other=await g.issueVerifiedAccount(B),otherSocket=f.socket();
 assert.equal((await g.connect(other.ticket,otherSocket)).ok,true);
 assert.equal((await player.request({type:'begin',action:'plant'})).reason,'invalid-site-action');
 assert.equal((await player.request({type:'begin',action:'gather'})).ok,true);
 for(let n=0;n<4;n++)await f.step();
 const status=await player.request({type:'status'});
 assert.equal(status.completion.material,'wood');
 assert.equal((await player.request({type:'inspect'})).backpack.stacks[0].quantity,1);
 assert.equal((await otherSocket.request({type:'inspect'})).backpack.occupied,0);
 player.disconnect();otherSocket.disconnect();
 assert.equal(f.timers.size,0);
 const restarted=f.make(),fresh=await restarted.issueVerifiedAccount(A),restored=f.socket();
 assert.equal((await restarted.connect(fresh.ticket,restored)).ok,true);
 const inventory=await restored.request({type:'inspect'});
 assert.equal(inventory.backpack.stacks[0].quantity,1);
 assert.equal(inventory.world.woodReady,false);
 restored.disconnect();
});
test('ticket namespace separates forest and terrace, expiry and revoked account deny admission',async()=>{
 const f=fixture(),forest=f.make(),terrace=f.make('farm-plot');
 const ticket=await forest.issueVerifiedAccount(A);
 assert.equal((await terrace.connect(ticket.ticket,f.socket())).reason,'invalid-resource-ticket');
 const player=f.socket();
 assert.equal((await forest.connect(ticket.ticket,player)).ok,true);
 player.disconnect();
 const farm=await terrace.issueVerifiedAccount(A),farmer=f.socket();
 assert.equal((await terrace.connect(farm.ticket,farmer)).ok,true);
 assert.equal((await farmer.request({type:'status'})).site,'farm-plot');
 farmer.disconnect();
 const stale=await forest.issueVerifiedAccount(A);f.at(stale.expiresAt);
 assert.equal((await forest.connect(stale.ticket,f.socket())).reason,'invalid-resource-ticket');
 const revoked=await forest.issueVerifiedAccount(B);f.allowed.delete(B);
 assert.equal((await forest.connect(revoked.ticket,f.socket())).reason,'invalid-resource-ticket');
 assert.equal((await forest.issueVerifiedAccount(B)).ok,false);
 assert.equal(f.timers.size,0);
});
test('revocation during pending gathering quarantines room without award',async()=>{
 const f=fixture(),g=f.make(),a=f.socket(),b=f.socket();
 assert.equal((await g.connect((await g.issueVerifiedAccount(A)).ticket,a)).ok,true);
 assert.equal((await g.connect((await g.issueVerifiedAccount(B)).ticket,b)).ok,true);
 assert.equal((await a.request({type:'begin',action:'gather'})).ok,true);
 await f.step();f.allowed.delete(A);await f.step();
 assert.equal(a.closes[0][0],1011);assert.equal(b.closes[0][0],1011);
 assert.equal(f.timers.size,0);assert.equal((await g.issueVerifiedAccount(B)).ok,false);
 f.allowed.add(A);
 const restarted=f.make(),player=f.socket();
 assert.equal((await restarted.connect((await restarted.issueVerifiedAccount(A)).ticket,player)).ok,true);
 assert.equal((await player.request({type:'inspect'})).backpack.occupied,0);
 player.disconnect();
});
