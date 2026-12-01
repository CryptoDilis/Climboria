import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {authoredJarrellFreshwaterFishingSites,sampleJarrellGround} from './jarrell-terrain-reference.mjs';
import {createJarrellFreshwaterFishingContact} from './jarrell-freshwater-fishing-contact.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createServerFishingCast} from './server-fishing-cast.mjs';
const ROOM='jarrell-peak',SESSION='fixture_session_0001',ACCOUNT='fixture_account_0001';
const browser=readFileSync(new URL('../play.html',import.meta.url),'utf8');
test('freshwater markers match actual browser facility formula and basin definitions',()=>{
 assert.ok(browser.includes('const bankX=body.x+body.radius+2.5,bankZ=body.z;'));
 assert.ok(browser.includes("FAC.push({x:bankX,z:bankZ,type:'fish',label:body.name+' fishing spot',waterBodyId:body.id})"));
 const sites=authoredJarrellFreshwaterFishingSites();
 assert.deepEqual(sites.map(({id,x,z})=>({id,x,z})),[
  {id:'woodland_pond',x:-309.5,z:230},{id:'moonpool',x:434.5,z:-260},{id:'sanctuary_lake',x:248.5,z:80}]);
 for(const site of sites)assert.equal(site.y,sampleJarrellGround(site.x,site.z));
 assert.throws(()=>createJarrellFreshwaterFishingContact({siteId:'open_sea'}),/freshwater site required/);
 assert.throws(()=>createJarrellFreshwaterFishingContact({siteId:'cave_grotto'}),/freshwater site required/);
});
function contacts(provider){
 const [site]=provider.sites,found=[];
 for(let dx=-4;dx<=4;dx++)for(let dz=-4;dz<=4;dz++){
  const x=site.x+dx,z=site.z+dz,y=provider.sampleWalkableGround(x,z,ROOM);
  if(Number.isFinite(y)&&provider.verifyContact({x,y,z},site,ROOM))found.push({x,y,z});
 }
 return found;
}
test('bounded authored map contact rejects forged marker, vertical position and room',()=>{
 let accepted=0;
 for(const {id} of authoredJarrellFreshwaterFishingSites()){
  const p=createJarrellFreshwaterFishingContact({siteId:id}),[site]=p.sites;
  assert.equal(p.reviewedForProduction,false);
  assert.equal(p.verifyContact({x:site.x+6,y:site.y,z:site.z},site,ROOM),false);
  for(const point of contacts(p)){
   accepted++;
   assert.equal(p.verifyContact(point,site,'wrong-room'),false);
   assert.equal(p.verifyContact({...point,y:point.y+1},site,ROOM),false);
   assert.equal(p.verifyContact(point,{...site,x:site.x+1},ROOM),false);
   assert.equal(p.verifyContact(point,{...site,id:'forged'},ROOM),false);
  }
 }
 assert.ok(accepted>0,'at least one real dry bank point must be accepted');
});
test('real authored freshwater contact composes with server ground movement and cast timing',()=>{
 let exercised=0;
 for(const {id} of authoredJarrellFreshwaterFishingSites()){
  const p=createJarrellFreshwaterFishingContact({siteId:id}),point=contacts(p)[0];
  if(!point)continue;
  let now=0;
  const movement=new ServerGroundMovement({roomId:ROOM,clock:()=>now,spawn:{x:point.x,z:point.z},
   sampleWalkableGround:p.sampleWalkableGround,collision:p.collision});
  movement.join(SESSION);
  const fishing=createServerFishingCast({movement,clock:()=>now,sites:p.sites,verifyContact:p.verifyContact,
   resolveOwner:(sessionId,roomId)=>({sessionId,roomId,accountId:ACCOUNT,registered:true,actorType:'player'}),
   chooseBiteDelay:()=>1800});
  assert.equal(fishing.begin(SESSION,id).ok,true);
  for(let i=0;i<18;i++){now+=100;movement.tick();fishing.tick()}
  assert.equal(fishing.reel(SESSION).ok,true);
  exercised++;
 }
 assert.ok(exercised>0,'real authored bank lifecycle must be exercised');
});
