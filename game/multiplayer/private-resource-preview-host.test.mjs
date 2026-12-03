import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateResourcePreviewHost} from './private-resource-preview-host.mjs';

test('verified tickets admit once, drive an award, and close on revoked access',async()=>{
 const account='f3ead054-abb4-47ba-b311-5aa7fe483f10',records=new Map();
 let now=1000,allowed=true,timer;
 const host=createPrivateResourcePreviewHost({
  storage:{transaction:fn=>fn({
   get:key=>records.get(key),put:(key,value)=>records.set(key,structuredClone(value)),
   delete:key=>records.delete(key),list:({prefix})=>new Map([...records].filter(([key])=>key.startsWith(prefix))),
  })},
  allowAccount:id=>allowed&&id===account,siteForAccount:()=> 'forest-log',
  resolveItem:id=>id==='wood'?{id,weightGrams:500,stackLimit:3}:null,
  spawn:{x:2,z:697},gatherMs:200,regrowthTickMs:500,clock:()=>now,
  setTimer(fn){timer=fn;return fn},clearTimer(){timer=null},
 });
 const received=[],listeners=new Map(),closes=[];
 const socket={
  send:raw=>received.push(JSON.parse(raw)),close:(...args)=>closes.push(args),
  addEventListener:(key,fn)=>listeners.set(key,fn),removeEventListener:key=>listeners.delete(key),
 };
 const ticket=await host.issueVerifiedAccount(account);
 assert.equal(ticket.ok,true);
 assert.equal((await host.connect(ticket.ticket,socket)).ok,true);
 assert.equal((await host.connect(ticket.ticket,socket)).reason,'resource-ticket-denied');
 assert.equal(received[0].type,'resource-joined');
 const send=async message=>{await listeners.get('message')({data:JSON.stringify(message)});return received.at(-1).result};
 assert.equal((await send({type:'begin',action:'gather'})).ok,true);
 for(let step=0;step<4;step++){now+=50;await timer()}
 assert.equal((await send({type:'inspect'})).backpack.stacks[0].quantity,1);
 allowed=false;
 now+=50;const checkRevocation=timer;timer=null;await checkRevocation();
 assert.deepEqual(closes,[[1008,'resource-session-denied']]);
 assert.equal(timer,null);
 assert.equal((await host.issueVerifiedAccount(account)).ok,false);
});
