import test from 'node:test';
import assert from 'node:assert/strict';
import {createServerFishingCompletion} from './server-fishing-completion.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
const ROOM='jarrell-peak',STORAGE_ROOM='preview-personal-storage-fixture';
const A='server_session_0001',B='server_session_0002',X='registered_account_001',Y='registered_account_002';
function fixture({backpack=[],capacityGrams=30000,idFactory}={}){
 let now=0,rows=new Map(),queue=Promise.resolve(),sequence=0,onWrite=null;
 const owners=new Map([[A,X],[B,Y]]);
 const clock=()=>now;
 const resolveOwner=(sessionId,roomId)=>({sessionId,roomId,accountId:owners.get(sessionId),registered:true,actorType:'player'});
 const storage={transaction(fn){
  const result=queue.then(async()=>{
   const staged=structuredClone(rows);
   const value=await fn({get:k=>structuredClone(staged.get(k)),put(k,v){staged.set(k,structuredClone(v));onWrite?.(k)}});
   rows=staged;return value;
  });queue=result.catch(()=>{});return result;
 }};
 const movement=new ServerGroundMovement({roomId:ROOM,clock,spawn:{x:0,z:0},sampleWalkableGround:()=>0,
  collision:{roomId:ROOM,clearMovement:()=>true}});
 movement.join(A);movement.join(B);
 const makeFishing=()=>createServerFishingCompletion({storage,resolveOwner,movement,clock,sites:[{id:'bank',x:0,y:0,z:0}],
  verifyContact:()=>true,chooseBiteDelay:()=>1800,selectItem:()=> 'fixture-fish',
  newId:idFactory??(()=> 'server_fishing_id_'+(++sequence))});
 const makeStorage=f=>createPrivatePersonalStorage({roomId:STORAGE_ROOM,storage,resolveOwner,resolveTransfer:()=>null,
  resolveSeed:intent=>({intent,roomId:STORAGE_ROOM,accountId:intent==='initialize_alpha'?X:Y,verified:true,backpack:intent==='initialize_alpha'?backpack:[]}),
  resolveItem:id=>id==='fixture-fish'?{id,weightGrams:500,stackLimit:3}:null,capacityGrams,durableFishing:f.settlement});
 const advance=async f=>{for(let i=0;i<18;i++){now+=100;movement.tick();f.tick()}};
 const catchFish=async(f,session=A)=>{assert.equal((await f.begin(session,'bank')).ok,true);await advance(f);return f.reel(session)};
 return {makeFishing,makeStorage,owners,catchFish,advance,afterWrite:fn=>onWrite=fn};
}
test('real server cast persists completion; reconstruct and atomically settle once',async()=>{
 const f=fixture(),a=f.makeFishing(),s=f.makeStorage(a);
 await s.initialize('initialize_alpha');
 const catchResult=await f.catchFish(a);assert.equal(catchResult.ok,true);
 const b=f.makeFishing(),store=f.makeStorage(b);
 assert.equal((await b.pending(A)).completionId,catchResult.completionId);
 assert.equal((await b.begin(A,'bank')).reason,'fishing-completion-pending');
 const results=await Promise.all([store.settleFishingCatch(A,catchResult.completionId),f.makeStorage(b).settleFishingCatch(A,catchResult.completionId)]);
 assert.equal(results.filter(x=>x.ok).length,1);
 assert.equal((await b.pending(A)).completionId,null);
 assert.equal((await store.inspect(A)).backpack.stacks[0].quantity,1);
});
test('pending catch belongs to account, not another session or fabricated completion',async()=>{
 const f=fixture(),a=f.makeFishing(),s=f.makeStorage(a);
 await s.initialize('initialize_alpha');await s.initialize('initialize_bravo');
 const c=await f.catchFish(a);
 assert.equal((await s.settleFishingCatch(B,c.completionId)).ok,false);
 assert.equal((await s.settleFishingCatch(A,'fabricated_completion')).ok,false);
 f.owners.delete(A);f.owners.set(B,X);
 const b=f.makeFishing(),store=f.makeStorage(b);
 assert.equal((await b.pending(B)).completionId,c.completionId);
 assert.equal((await store.settleFishingCatch(B,c.completionId)).ok,true);
 assert.equal((await store.inspect(B)).backpack.stacks[0].quantity,1);
});
test('full inventory preserves pending catch, and denies new cast',async()=>{
 const f=fixture({capacityGrams:500,backpack:[{id:'existing_fish_stack',item:'fixture-fish',quantity:1}]}),a=f.makeFishing(),s=f.makeStorage(a);
 await s.initialize('initialize_alpha');const c=await f.catchFish(a);
 assert.equal((await s.settleFishingCatch(A,c.completionId)).reason,'storage-destination-full');
 assert.equal((await a.pending(A)).completionId,c.completionId);
 assert.equal((await a.begin(A,'bank')).reason,'fishing-completion-pending');
});
test('revoked ownership during completion write rolls back durable proof',async()=>{
 const f=fixture(),a=f.makeFishing();
 assert.equal((await a.begin(A,'bank')).ok,true);await f.advance(a);
 f.afterWrite(()=>f.owners.delete(A));assert.equal((await a.reel(A)).ok,false);
 f.afterWrite(null);f.owners.set(A,X);
 assert.equal((await f.makeFishing().pending(A)).completionId,null);
});
test('revocation during atomic consumption rolls back item and preserves pending catch',async()=>{
 const f=fixture(),a=f.makeFishing(),s=f.makeStorage(a);
 await s.initialize('initialize_alpha');const c=await f.catchFish(a);
 f.afterWrite(k=>{if(k==='game:private:server-fishing:v1:account:'+X)f.owners.delete(A)});
 assert.equal((await s.settleFishingCatch(A,c.completionId)).ok,false);
 f.afterWrite(null);f.owners.set(A,X);
 const b=f.makeFishing(),store=f.makeStorage(b);
 assert.equal((await store.inspect(A)).backpack.occupied,0);
 assert.equal((await b.pending(A)).completionId,c.completionId);
 assert.equal((await store.settleFishingCatch(A,c.completionId)).ok,true);
});
test('server-generated completion ID cannot be reused for a later cast',async()=>{
 const f=fixture({idFactory:()=> 'server_fishing_fixed'}),a=f.makeFishing(),s=f.makeStorage(a);
 await s.initialize('initialize_alpha');const c=await f.catchFish(a);
 assert.equal((await s.settleFishingCatch(A,c.completionId)).ok,true);
 assert.equal((await f.catchFish(a)).reason,'fishing-completion-id-reused');
 assert.equal((await s.inspect(A)).backpack.stacks[0].quantity,1);
});
