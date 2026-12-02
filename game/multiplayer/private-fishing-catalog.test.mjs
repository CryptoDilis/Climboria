import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPrivateFishingCatalog} from './private-fishing-catalog.mjs';
import {authoredJarrellCoastalFishingSites,authoredJarrellFreshwaterFishingSites} from './jarrell-terrain-reference.mjs';
import {createJarrellFreshwaterFishingContact} from './jarrell-freshwater-fishing-contact.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createServerFishingCompletion} from './server-fishing-completion.mjs';
import {createPrivatePersonalStorage} from './private-personal-storage.mjs';
import {createRegisteredMasteryProfile} from './private-mastery-ledger.mjs';

const FRESH=['reed-carp','golden-trout','moonpool-koi','woodland-perch'];
const SEA=['silverfin','bluefin-tuna','mahi-mahi'];
const limits=()=>Object.fromEntries([...FRESH,...SEA].map(id=>[id,{weightGrams:500,stackLimit:3}]));
const browser=readFileSync(new URL('../play.html',import.meta.url),'utf8');
test('private catalog mirrors all existing cookable identities without junk or invented limits',()=>{
 assert.ok(browser.includes("const SEA_CATCHES=['Silverfin','Bluefin Tuna','Mahi-Mahi','Old Boot (junk)'];"));
 assert.ok(browser.includes("const FRESHWATER_CATCHES=['Reed Carp','Golden Trout','Moonpool Koi','Woodland Perch'];"));
 const values=limits(),c=createPrivateFishingCatalog({limits:values,chooseIndex:()=>0});
 assert.equal(c.reviewedForProduction,false);
 assert.deepEqual([...FRESH,...SEA].map(id=>c.resolveItem(id).name),['Reed Carp','Golden Trout','Moonpool Koi','Woodland Perch','Silverfin','Bluefin Tuna','Mahi-Mahi']);
 assert.equal(c.resolveItem('old-boot'),null);
 assert.equal(c.resolveItem('climb'),null);
 values['reed-carp'].weightGrams=1;
 assert.equal(c.resolveItem('reed-carp').weightGrams,500);
 assert.ok(Object.isFrozen(c.resolveItem('reed-carp')));
});
test('missing, malformed and additional catalog values fail closed',()=>{
 assert.throws(()=>createPrivateFishingCatalog(),/limits/);
 const bad=limits();delete bad['moonpool-koi'];
 assert.throws(()=>createPrivateFishingCatalog({limits:bad,chooseIndex:()=>0}),/limits/);
 assert.throws(()=>createPrivateFishingCatalog({limits:{...limits(),'old-boot':{weightGrams:1,stackLimit:1}},chooseIndex:()=>0}),/limits/);
 for(const row of [{weightGrams:0,stackLimit:3},{weightGrams:1,stackLimit:10001},{weightGrams:1,stackLimit:3,price:1}]){
  assert.throws(()=>createPrivateFishingCatalog({limits:{...limits(),'reed-carp':row},chooseIndex:()=>0}),/Invalid fish/);
 }
});
test('selection is restricted to authored sites and appropriate species',()=>{
 for(const {id} of authoredJarrellFreshwaterFishingSites()){
  for(let i=0;i<FRESH.length;i++)assert.equal(createPrivateFishingCatalog({limits:limits(),chooseIndex:()=>i}).selectItem(id),FRESH[i]);
 }
 for(const {id} of authoredJarrellCoastalFishingSites()){
  for(let i=0;i<SEA.length;i++)assert.equal(createPrivateFishingCatalog({limits:limits(),chooseIndex:()=>i}).selectItem(id),SEA[i]);
 }
 const c=createPrivateFishingCatalog({limits:limits(),chooseIndex:()=>0});
 for(const id of ['open_sea','coastal_dock_999','cave_grotto','forged'])assert.equal(c.selectItem(id),null);
 for(const chooseIndex of [()=>-1,()=>99,()=>.5,()=> 'reed-carp',()=>{throw Error('unavailable')}]){
  assert.equal(createPrivateFishingCatalog({limits:limits(),chooseIndex}).selectItem('moonpool'),null);
 }
});
test('authored freshwater cast settles real fish identity and optional mastery in existing private inventory',async()=>{
 const ROOM='jarrell-peak',STORAGE='preview-personal-storage-fixture',A='fixture_session_0001',ACCOUNT='fixture_account_0001';
 let chosen=null;
 for(const {id} of authoredJarrellFreshwaterFishingSites()){
  const p=createJarrellFreshwaterFishingContact({siteId:id}),[site]=p.sites;
  for(let dx=-4;dx<=4;dx++)for(let dz=-4;dz<=4;dz++){
   const x=site.x+dx,z=site.z+dz,y=p.sampleWalkableGround(x,z,ROOM);
   if(Number.isFinite(y)&&p.verifyContact({x,y,z},site,ROOM))chosen={p,site,spawn:{x,y,z}};
  }
  if(chosen)break;
 }
 assert.ok(chosen,'at least one authored bank must support grounded cast');
 const {p,site,spawn}=chosen;
 let now=0,rows=new Map(),queue=Promise.resolve();
 const storage={transaction(fn){
  const result=queue.then(async()=>{
   const staged=structuredClone(rows);
   const value=await fn({get:k=>structuredClone(staged.get(k)),put(k,v){staged.set(k,structuredClone(v))}});
   rows=staged;return value;
  });queue=result.catch(()=>{});return result;
 }};
 const resolveOwner=(sessionId,roomId)=>sessionId===A?{sessionId,roomId,accountId:ACCOUNT,registered:true,actorType:'player'}:null;
 const clock=()=>now;
 const movement=new ServerGroundMovement({roomId:ROOM,clock,spawn,sampleWalkableGround:p.sampleWalkableGround,collision:p.collision});
 assert.equal(movement.join(A).ok,true);
 const catalog=createPrivateFishingCatalog({limits:limits(),chooseIndex:()=>0});
 const fishing=createServerFishingCompletion({storage,resolveOwner,movement,clock,sites:p.sites,verifyContact:p.verifyContact,
  chooseBiteDelay:()=>1800,selectItem:catalog.selectItem,newId:()=> 'fixture_fishing_001',masteryThresholds:[1,3,5,10]});
 const inventory=createPrivatePersonalStorage({roomId:STORAGE,storage,resolveOwner,resolveTransfer:()=>null,
  resolveSeed:intent=>({intent,roomId:STORAGE,accountId:ACCOUNT,verified:true,backpack:[]}),resolveItem:catalog.resolveItem,durableFishing:fishing.settlement});
 assert.equal((await inventory.initialize('initialize_alpha')).ok,true);
 assert.equal((await fishing.begin(A,site.id)).ok,true);
 for(let i=0;i<18;i++){now+=100;movement.tick();fishing.tick()}
 const result=await fishing.reel(A);assert.equal(result.ok,true);
 assert.equal((await inventory.settleFishingCatch(A,result.completionId)).ok,true);
 assert.deepEqual((await inventory.inspect(A)).backpack.stacks,[{id:result.completionId,item:'reed-carp',quantity:1}]);
 const profile=createRegisteredMasteryProfile({storage,resolveOwner,thresholds:[1,3,5,10]});
 assert.equal((await profile.inspectProfile(A)).skills.find(x=>x.skill==='fishing').validatedActivities,1);
 assert.equal((await inventory.settleFishingCatch(A,result.completionId)).ok,false);
});
