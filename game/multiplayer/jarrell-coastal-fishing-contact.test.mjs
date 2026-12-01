import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {authoredJarrellCoastalFishingSites,sampleJarrellWaterBody,sampleJarrellGround} from './jarrell-terrain-reference.mjs';
import {createJarrellCoastalFishingContact} from './jarrell-coastal-fishing-contact.mjs';
import {ServerGroundMovement} from './server-ground-movement.mjs';
import {createServerFishingCast} from './server-fishing-cast.mjs';
const ROOM='jarrell-peak',SESSION='fixture_session_0001',ACCOUNT='fixture_account_0001';
const browser=readFileSync(new URL('../play.html',import.meta.url),'utf8');
const terrain=readFileSync(new URL('./jarrell-terrain-reference.mjs',import.meta.url),'utf8');
test('coastal marker discovery uses exact browser algorithm and deck dimensions',()=>{
 const section=(s,end)=>s.slice(s.indexOf('function coastAt(z){'),s.indexOf(end,s.indexOf('function coastAt(z){'))).trim();
 assert.equal(section(terrain,'export function authoredJarrellCoastalFishingSites'),section(browser,'for(const z of [-420'));
 for(const marker of ['[-420,-300,-180,-60,60,180,300,420]',"FAC.push({x:coast.x+1,z,type:'fish',label,waterBodyId:'open_sea'})",'at(coast.x-2,z,Math.PI/2)','3.4,.28,18','at(coast.x+3,z+2,0)'])
  assert.ok(browser.includes(marker),marker);
 const sites=authoredJarrellCoastalFishingSites();assert.ok(sites.length>0&&sites.length<=8);
 for(const [i,s] of sites.entries()){
  assert.equal(s.id,'coastal_dock_'+(i+1));assert.equal(s.x,s.waterX+11);
  assert.equal(sampleJarrellWaterBody(s.waterX,s.z)?.id,'open_sea');
  assert.equal(s.y,sampleJarrellGround(s.x,s.z));
 }
 assert.throws(()=>createJarrellCoastalFishingContact({siteId:'moonpool'}),/coastal site required/);
});
test('every discovered coastal site denies raised deck and unverified structure contact',()=>{
 for(const s of authoredJarrellCoastalFishingSites()){
  const p=createJarrellCoastalFishingContact({siteId:s.id}),[site]=p.sites;
  assert.equal(p.reviewedForProduction,false);
  assert.equal(p.sampleWalkableGround(site.x,site.z,ROOM),null);
  assert.equal(p.verifyContact({x:site.x,y:.29,z:site.z},site,ROOM),false);
  assert.equal(p.verifyContact({x:site.x,y:site.y,z:site.z},site,ROOM),false);
  assert.equal(p.sampleWalkableGround(site.x+2,site.z+2,ROOM),null);
  assert.equal(p.verifyContact({x:site.x+6,y:site.y,z:site.z},site,ROOM),false);
  assert.equal(p.collision.clearMovement({x:site.x,y:site.y,z:site.z-3},{x:site.x,y:site.y,z:site.z+3},ROOM),false);
 }
});
test('only independently bounded dry bank points can enter the server cast lifecycle',()=>{
 let exercised=0;
 for(const s of authoredJarrellCoastalFishingSites()){
  const p=createJarrellCoastalFishingContact({siteId:s.id}),[site]=p.sites;
  let point=null;
  for(let dx=-4;dx<=4;dx++)for(let dz=-4;dz<=4;dz++){
   const x=site.x+dx,z=site.z+dz,y=p.sampleWalkableGround(x,z,ROOM);
   if(Number.isFinite(y)&&p.verifyContact({x,y,z},site,ROOM))point={x,y,z};
  }
  if(!point)continue;
  assert.equal(p.verifyContact({...point,y:point.y+1},site,ROOM),false);
  assert.equal(p.verifyContact(point,{...site,x:site.x+1},ROOM),false);
  assert.equal(p.verifyContact(point,site,'wrong-room'),false);
  let now=0;
  const movement=new ServerGroundMovement({roomId:ROOM,clock:()=>now,spawn:point,sampleWalkableGround:p.sampleWalkableGround,collision:p.collision});
  assert.equal(movement.join(SESSION).ok,true);
  const fishing=createServerFishingCast({movement,clock:()=>now,sites:p.sites,verifyContact:p.verifyContact,
   resolveOwner:(sessionId,roomId)=>({sessionId,roomId,accountId:ACCOUNT,registered:true,actorType:'player'}),chooseBiteDelay:()=>1800});
  assert.equal(fishing.begin(SESSION,site.id).ok,true);
  for(let i=0;i<18;i++){now+=100;movement.tick();fishing.tick()}
  assert.equal(fishing.reel(SESSION).ok,true);
  exercised++;
 }
 assert.ok(exercised>0,'at least one dry coastal bank must pass; otherwise leave candidate blocked');
});
