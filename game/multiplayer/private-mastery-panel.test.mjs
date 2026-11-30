import assert from 'node:assert/strict';
import test from 'node:test';
import {createPrivateMasteryPanel} from './private-mastery-panel.mjs';

function fixture(){
 const nodes=[];
 function element(tag){
  const n={tag,children:[],textContent:'',className:'',attrs:{},append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},setAttribute(k,v){this.attrs[k]=v;}};
  nodes.push(n);return n;
 }
 const root=element('section');root.ownerDocument={createElement:element};
 let scope='session-a',requests=[];
 const panel=createPrivateMasteryPanel({container:root,getScope:()=>scope,readSnapshot:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))});
 const snapshot=()=>({ok:true,skills:['climbing','swimming','fishing','farming','combat','endurance','survival','crafting','treasure-hunting','weapon-handling'].map(skill=>({skill,rank:skill==='climbing'?'Skilled':'Novice',validatedActivities:skill==='climbing'?3:0}))});
 const text=()=>{const collect=n=>[n.textContent,...n.children.flatMap(collect)];return collect(root).join(' ');};
 return {root,panel,requests,snapshot,text,scope:v=>{scope=v;}};
}

test("renderAndValidate", async function renderAndValidate(){
 const f=fixture(), pending=f.panel.refresh();
 assert.equal(f.text().includes('Loading'),true);
 f.requests[0].resolve(f.snapshot());assert.equal(await pending,true);
 assert.equal(f.root.children[2].children.length,10);
 assert.equal(f.text().includes('Climbing Skilled · 3 verified activities'),true);
 const invalid=f.panel.refresh(),data=f.snapshot();data.skills[1]=data.skills[0];
 f.requests[1].resolve(data);assert.equal(await invalid,false);
 assert.equal(f.text().includes('Skilled'),false);
 const bad=f.panel.refresh(),unsafe=f.snapshot();unsafe.skills[0].rank='<img onerror=x>';
 f.requests[2].resolve(unsafe);assert.equal(await bad,false);
 assert.equal(f.text().includes('<img'),false);
});

test("staleSessions", async function staleSessions(){
 const f=fixture(),old=f.panel.refresh();
 f.scope('session-b');const current=f.panel.refresh();
 f.requests[0].resolve(f.snapshot());assert.equal(await old,false);
 assert.equal(f.text().includes('Skilled'),false);
 f.requests[1].resolve(f.snapshot());assert.equal(await current,true);
 f.scope(null);f.panel.clear();
 assert.equal(f.text().includes('Skilled'),false);
 assert.equal(await f.panel.refresh(),false);
 assert.equal(f.text().includes('Sign in'),true);
 f.scope('session-c');const late=f.panel.refresh();f.scope('session-d');
 f.requests[2].resolve(f.snapshot());assert.equal(await late,false);
 assert.equal(f.text().includes('Skilled'),false);
});

test("lifecycle", async function lifecycle(){
 const f=fixture(),failed=f.panel.refresh();f.requests[0].reject(Error('network'));
 assert.equal(await failed,false);assert.equal(f.text().includes('unavailable'),true);
 const late=f.panel.refresh();f.panel.dispose();f.requests[1].resolve(f.snapshot());
 assert.equal(await late,false);assert.equal(f.root.children.length,0);assert.equal(await f.panel.refresh(),false);
});


function combinedSnapshot(f){
 const snapshot=f.snapshot();
 return {...snapshot,revision:1,professions:['angler','farmer','miner','lumberjack','scavenger','hunter','explorer','mountaineer','tailor','fabricator','mechanic','technician','jeweler','medic','chef','tracker','bounty-hunter','merchant','treasure-hunter'].map(id=>({
  id,selected:id==='mountaineer',relatedSkills:id==='mountaineer'?[snapshot.skills[0]]:[],
  professionActivityIntegrated:false,...(id==='treasure-hunter'?{legacy:true}:{})
 }))};
}
test('combined panel shows modern professions and clearly distinguishes affinity from earned profession progression',async()=>{
 const f=fixture(),pending=f.panel.refresh();
 f.requests[0].resolve(combinedSnapshot(f));assert.equal(await pending,true);
 assert.equal(f.root.children[5].children.length,18);
 assert.match(f.text(),/Mountaineer.*Selected.*Climbing — Skilled/);
 assert.match(f.text(),/Profession-specific progression is not active/);
 assert.equal(f.text().includes('Treasure Hunter (legacy)'),false);
 const next=f.panel.refresh(),legacy=combinedSnapshot(f);
 legacy.professions.at(-1).selected=true;
 f.requests[1].resolve(legacy);assert.equal(await next,true);
 assert.equal(f.root.children[5].children.length,19);
 assert.match(f.text(),/Treasure Hunter \(legacy\)/);
 f.scope(null);f.panel.clear();
 assert.equal(f.text().includes('Mountaineer'),false);
});
test('combined panel rejects invalid or inconsistent profession payloads and stale owners',async()=>{
 const f=fixture();
 for(const corrupt of [
  d=>d.professions.pop(),d=>d.professions[1]=d.professions[0],
  d=>d.professions[0].selected='true',d=>d.professions[0].professionActivityIntegrated=true,
  d=>d.professions.find(p=>p.id==='mountaineer').relatedSkills=[{skill:'climbing',rank:'Master',validatedActivities:99}],
  d=>d.revision=-1,d=>delete d.professions.at(-1).legacy,
 ]){
  const pending=f.panel.refresh(),data=combinedSnapshot(f);corrupt(data);
  f.requests.at(-1).resolve(data);assert.equal(await pending,false);
  assert.equal(f.text().includes('Mountaineer'),false);
 }
 const pending=f.panel.refresh();f.scope('new-owner');
 f.requests.at(-1).resolve(combinedSnapshot(f));assert.equal(await pending,false);
 assert.equal(f.text().includes('Mountaineer'),false);
});
