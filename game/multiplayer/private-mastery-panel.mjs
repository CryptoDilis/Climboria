// Renders owner-verified progression and optionally requests preference changes.
export function createPrivateMasteryPanel({container,readSnapshot,getScope,onPreferenceChange}={}){
 const skills=[['climbing','Climbing'],['swimming','Swimming'],['fishing','Fishing'],['farming','Farming'],['combat','Combat'],['endurance','Endurance'],['survival','Survival'],['crafting','Crafting'],['treasure-hunting','Treasure hunting'],['weapon-handling','Weapon handling']];
 const ranks=new Set(['Novice','Apprentice','Skilled','Expert','Master']);
 const professions=[['angler','Angler'],['farmer','Farmer'],['miner','Miner'],['lumberjack','Lumberjack'],['scavenger','Scavenger'],['hunter','Hunter'],['explorer','Explorer'],['mountaineer','Mountaineer'],['tailor','Tailor'],['fabricator','Fabricator'],['mechanic','Mechanic'],['technician','Technician'],['jeweler','Jeweler'],['medic','Medic'],['chef','Chef'],['tracker','Tracker'],['bounty-hunter','Bounty Hunter'],['merchant','Merchant'],['treasure-hunter','Treasure Hunter (legacy)']];

 if(!container?.ownerDocument||typeof container.replaceChildren!=='function'||typeof readSnapshot!=='function'||typeof getScope!=='function')
  throw Error('Explicit private mastery panel and authenticated snapshot reader required');
 const doc=container.ownerDocument;
 let generation=0,disposed=false;
 function node(tag,text,cls){
  const el=doc.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(cls)el.className=cls;
  return el;
 }
 function showStatus(message){
  const status=node('p',message,'mastery-status');
  status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  container.replaceChildren(status);
 }
 function parse(result){
  if(result?.ok!==true||!Array.isArray(result.skills)||result.skills.length!==skills.length)return null;
  const byId=new Map();
  for(const entry of result.skills){
   if(!entry||!skills.some(([id])=>id===entry.skill)||byId.has(entry.skill)||!ranks.has(entry.rank)||
    !Number.isSafeInteger(entry.validatedActivities)||entry.validatedActivities<0||
    (entry.validatedActivities===0&&entry.rank!=='Novice'))return null;
   byId.set(entry.skill,{rank:entry.rank,count:entry.validatedActivities});
  }
  // Combined projection is optional for older skill-only callers. Never
  // treat unverified affinity or a selected profession as earned rank.
  if(!Object.hasOwn(result,'professions'))return {byId,professionRows:null};
  if(!Number.isSafeInteger(result.revision)||result.revision<0||
     !Array.isArray(result.professions)||result.professions.length!==professions.length)return null;
  const rows=new Map();
  for(const entry of result.professions){
   if(!entry||!professions.some(([id])=>id===entry.id)||rows.has(entry.id)||
      typeof entry.selected!=='boolean'||entry.professionActivityIntegrated!==false||
      (entry.id==='treasure-hunter'?entry.legacy!==true:Object.hasOwn(entry,'legacy'))||
      !Array.isArray(entry.relatedSkills)||entry.relatedSkills.length>skills.length)return null;
   const related=new Set();
   for(const affinity of entry.relatedSkills){
    const skill=byId.get(affinity?.skill);
    if(!skill||related.has(affinity.skill)||skill.rank!==affinity.rank||skill.count!==affinity.validatedActivities)return null;
    related.add(affinity.skill);
   }
   rows.set(entry.id,{selected:entry.selected,related:[...related]});
  }
  return {byId,professionRows:rows,revision:result.revision};
 }
 function render({byId,professionRows,revision}){
  const title=node('h2','Skill mastery','mastery-title');
  const description=node('p','Independent activity ranks. No global character level.','mastery-description');
  const list=node('dl',undefined,'mastery-skills');
  for(const [id,label] of skills){
   const {rank,count}=byId.get(id);
   const row=node('div',undefined,'mastery-row');
   row.append(node('dt',label,'mastery-skill'),node('dd',rank+' · '+String(count)+' verified activities','mastery-progress'));
   list.append(row);
  }
  if(!professionRows){container.replaceChildren(title,description,list);return;}
  const professionTitle=node('h2','Professions','mastery-title');
  const professionDescription=node('p','Optional preferences and related skill activity only. Profession-specific progression is not active.','mastery-description');
  const professionList=node('dl',undefined,'mastery-skills');
  const labels=new Map(skills);
  for(const [id,label] of professions){
   const entry=professionRows.get(id);
   if(id==='treasure-hunter'&&!entry.selected)continue;
   const row=node('div',undefined,'mastery-row profession-row');
   const details=node('dd',undefined,'mastery-progress');
   details.append(node('span',entry.selected?'Selected':'Not selected'));
   if(typeof onPreferenceChange==='function'){
    const button=node('button',entry.selected?'Remove':'Select','profession-preference');
    button.type='button';
    button.setAttribute('aria-label',(entry.selected?'Remove ':'Select ')+label);
    button.addEventListener('click',()=>onPreferenceChange({id,selected:!entry.selected,revision}));
    details.append(button);
   }
   const related=entry.related.map(skill=>labels.get(skill)+' — '+byId.get(skill).rank);
   details.append(node('p',related.length?related.join(' · '):'No related skill tracked','profession-affinities'));
   row.append(node('dt',label,'mastery-skill'),details);
   professionList.append(row);
  }
  container.replaceChildren(title,description,list,professionTitle,professionDescription,professionList);
 }
 // Owner must invalidate on logout/session change. A refresh always clears
 // previous results immediately and rejects late results from earlier scopes.
 function clear(){
  generation++;
  if(!disposed)showStatus('Skill mastery unavailable.');
 }
 async function refresh(){
  if(disposed)return false;
  const ticket=++generation;
  const scope=getScope();
  if(typeof scope!=='string'||!scope){showStatus('Sign in to view skill mastery.');return false;}
  showStatus('Loading skill mastery…');
  let result;
  try{result=await readSnapshot();}catch{result=null;}
  if(disposed||ticket!==generation)return false;
  if(getScope()!==scope){clear();return false;}
  const data=parse(result);
  if(!data){showStatus('Skill mastery unavailable.');return false;}
  render(data);return true;
 }
 function dispose(){generation++;disposed=true;container.replaceChildren();}
 showStatus('Skill mastery unavailable.');
 return Object.freeze({refresh,clear,dispose});
}
