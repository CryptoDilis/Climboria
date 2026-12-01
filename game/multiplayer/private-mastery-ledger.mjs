const ROOM = 'preview-mastery-fixture';
const RANKS = Object.freeze(['Novice', 'Apprentice', 'Skilled', 'Expert', 'Master']);
const SKILLS = new Set([
 'climbing', 'swimming', 'fishing', 'farming', 'combat',
 'endurance', 'survival', 'crafting', 'treasure-hunting', 'weapon-handling',
]);
// Related skills are affinities, not proof of profession-specific activity.
// In particular, combat is not hunting and crafting is not commerce.
const PROFESSIONS = Object.freeze({
 angler:['fishing'], farmer:['farming'], miner:[], lumberjack:[], scavenger:[],
 hunter:['combat','survival'], explorer:['climbing','swimming','endurance'],
 mountaineer:['climbing','endurance'], tailor:['crafting'], fabricator:['crafting'],
 mechanic:['crafting'], technician:['crafting'], jeweler:['crafting'],
 medic:['survival'], chef:['crafting','survival'], tracker:['survival'],
 'bounty-hunter':['combat'], merchant:[],
 // Historical preference retained for existing accounts, not a new approved profession.
 'treasure-hunter':['treasure-hunting'],
});
const LEGACY_PROFESSIONS = Object.freeze({fisherman:'angler',blacksmith:'fabricator',cook:'chef'});
const canonicalProfession = id => typeof id==='string' ?
 (Object.hasOwn(LEGACY_PROFESSIONS,id)?LEGACY_PROFESSIONS[id]:Object.hasOwn(PROFESSIONS,id)?id:null) : null;

const idOk = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{16,100}$/.test(id);
const deny = reason => ({ ok: false, reason });

// Private storage fixture. The room must resolve completed activity from trusted
// state and assign a contiguous per-account, per-skill sequence. Client claims
// about a skill, amount or sequence never enter the ledger.
export function createPrivateMasteryLedger(options = {}) {
 if (options.roomId !== ROOM) throw Error('Private mastery fixture room required');
 return createMasteryLedger(options);
}

export function createRegisteredMasteryProfile({storage, thresholds, resolveOwner} = {}) {
 const {inspectProfile, setProfession} = createMasteryLedger({
  roomId: 'jarrell-peak', storage, thresholds, resolveOwner, resolveActivity: () => null,
 });
 return Object.freeze({inspectProfile, setProfession});
}

// Private transaction hook. Only the server fishing completion bridge supplies
// readProof; the existing inventory receipt and pending proof must both exist
// in the same transaction. Never expose this hook to a client route.
export function createRegisteredFishingMasteryCredit({thresholds,readProof,resolveOwner}={}){
 const room='jarrell-peak', storageRoom='preview-personal-storage-fixture';
 const ranks=Array.isArray(thresholds)?[...thresholds]:[];
 if(ranks.length!==RANKS.length-1||!ranks.every((v,i)=>Number.isSafeInteger(v)&&v>(ranks[i-1]??0))||
  typeof readProof!=='function'||typeof resolveOwner!=='function')throw Error('Explicit fishing mastery authority and thresholds required');
 const owner=session=>{
  const o=resolveOwner(session,room);
  return idOk(session)&&o?.sessionId===session&&o.roomId===room&&o.registered===true&&o.actorType==='player'&&idOk(o.accountId)?o.accountId:null;
 };
 return async function credit(tx,session,completionId){
  const account=owner(session);
  if(!account||!idOk(completionId))return deny('unverified-fishing-mastery-owner');
  const proof=await readProof(tx,session,completionId,storageRoom);
  const verified=async()=>{
   const p=await readProof(tx,session,completionId,storageRoom);
   return owner(session)===account&&p?.roomId===storageRoom&&p.sessionId===session&&p.accountId===account&&
    p.completionId===completionId&&p.verified===true&&p.source==='server-fishing'&&p.quantity===1&&
    typeof p.itemId==='string'&&p.itemId===proof?.itemId;
  };
  if(!(await verified()))return deny('unverified-fishing-mastery-activity');
  const receipt=await tx.get('game:private:personal-storage:v1:fishing-receipt:'+completionId);
  if(receipt?.version!==1||receipt.accountId!==account||receipt.completionId!==completionId||
   receipt.itemId!==proof.itemId||!idOk(receipt.stackId)||!Number.isSafeInteger(receipt.revision)||receipt.revision<1)
   return deny('fishing-inventory-receipt-required');
  const claimKey='game:preview:mastery:v1:'+room+':fishing-credit:'+completionId;
  if(await tx.get(claimKey)!==undefined)return deny('fishing-mastery-replay');
  const key='game:preview:mastery:v1:'+room+':'+account+':fishing';
  const prior=await tx.get(key);
  if(prior!==undefined&&(prior?.version!==1||prior.accountId!==account||prior.skill!=='fishing'||
   !Number.isSafeInteger(prior.sequence)||prior.sequence<1||prior.sequence===Number.MAX_SAFE_INTEGER))
   return deny('invalid-stored-mastery');
  if(!(await verified()))return deny('unverified-fishing-mastery-activity');
  const sequence=(prior?.sequence??0)+1;
  await tx.put(key,{version:1,accountId:account,skill:'fishing',sequence});
  await tx.put(claimKey,{version:1,accountId:account,completionId,sequence});
  if(!(await verified()))throw Error('Fishing mastery authority changed during credit');
  return {ok:true,skill:'fishing',validatedActivities:sequence,rank:RANKS[ranks.filter(v=>sequence>=v).length]};
 };
}

function createMasteryLedger({ roomId, storage, resolveActivity, thresholds, resolveOwner = () => null } = {}) {
 const rankBoundaries = Array.isArray(thresholds) ? [...thresholds] : [];
 if (typeof storage?.transaction !== 'function' || typeof resolveActivity !== 'function' || typeof resolveOwner !== 'function' ||
     rankBoundaries.length !== RANKS.length - 1 ||
     !rankBoundaries.every((value, index) => Number.isSafeInteger(value) && value > (rankBoundaries[index - 1] ?? 0)))
  throw new Error('Explicit private mastery storage, activity authority and rank thresholds required');

 let unavailable = false;
 const keyFor = (accountId, skill) => 'game:preview:mastery:v1:' + roomId + ':' + accountId + ':' + skill;
 const validRecord = (prior, accountId, skill) => prior !== null && typeof prior === 'object' &&
  prior.version === 1 && prior.accountId === accountId && prior.skill === skill &&
  Number.isSafeInteger(prior.sequence) && prior.sequence > 0;
 const progress = (skill, sequence) => ({ skill, validatedActivities: sequence,
  rank: RANKS[rankBoundaries.filter(boundary => sequence >= boundary).length] });

 function accountFor(sessionId) {
  const owner = resolveOwner(sessionId, roomId);
  return owner?.sessionId === sessionId && owner.roomId === roomId && idOk(owner.accountId)
   ? owner.accountId : null;
 }

 // Private read-only projection; no provisioning, credit or client account selector.
 async function inspect(sessionId) {
  if (!idOk(sessionId)) return deny('invalid-mastery-intent');
  if (unavailable) return deny('mastery-storage-unavailable');
  try {
   return await storage.transaction(async tx => {
    const accountId = accountFor(sessionId);
    if (!accountId) return deny('unverified-mastery-owner');
    const skills = [];
    for (const skill of SKILLS) {
     const prior = await tx.get(keyFor(accountId, skill));
     if (accountFor(sessionId) !== accountId) return deny('unverified-mastery-owner');
     if (prior !== undefined && !validRecord(prior, accountId, skill)) return deny('invalid-stored-mastery');
     skills.push(progress(skill, prior?.sequence ?? 0));
    }
    return { ok: true, skills };
   });
  } catch {
   unavailable = true;
   return deny('mastery-storage-unavailable');
  }
 }
 const preferenceKey = accountId => 'game:preview:professions:v1:' + roomId + ':' + accountId;
 const validPreference = (p,accountId) => p && p.version===1 && p.accountId===accountId &&
  Number.isSafeInteger(p.revision) && p.revision>0 && Array.isArray(p.selected) &&
  p.selected.length<=Object.keys(PROFESSIONS).length && p.selected.every(id=>canonicalProfession(id)!==null) &&
  new Set(p.selected.map(canonicalProfession)).size===p.selected.length;
 // Normalize legacy aliases in memory without changing revision or mutating on read.
 const readPreference = (p,accountId) => p===undefined ? {version:1,accountId,revision:0,selected:[]} : validPreference(p,accountId)?{...p,selected:p.selected.map(canonicalProfession)}:null;
 async function professionProfile(sessionId,change=null,includeSkills=false) {
  if(!idOk(sessionId))return deny('invalid-profession-intent');
  if(unavailable)return deny('mastery-storage-unavailable');
  try{return await storage.transaction(async tx=>{
   const accountId=accountFor(sessionId);if(!accountId)return deny('unverified-mastery-owner');
   const prior=readPreference(await tx.get(preferenceKey(accountId)),accountId);
   if(accountFor(sessionId)!==accountId)return deny('unverified-mastery-owner');
   if(!prior)return deny('invalid-stored-professions');
   const skills=new Map();
   for(const skill of SKILLS){
    const stored=await tx.get(keyFor(accountId,skill));
    if(accountFor(sessionId)!==accountId)return deny('unverified-mastery-owner');
    if(stored!==undefined&&!validRecord(stored,accountId,skill))return deny('invalid-stored-mastery');
    skills.set(skill,progress(skill,stored?.sequence??0));
   }
   let next=prior;
   if(change!==null){
    if(change.revision!==prior.revision)return deny('profession-revision-conflict');
    if(prior.selected.includes(change.id)!==change.selected){
     if(prior.revision===Number.MAX_SAFE_INTEGER)return deny('profession-revision-exhausted');
     next={...prior,revision:prior.revision+1,selected:Object.keys(PROFESSIONS).filter(id=>id===change.id?change.selected:prior.selected.includes(id))};
     await tx.put(preferenceKey(accountId),next);
     if(accountFor(sessionId)!==accountId)throw Error('Profession owner changed during write');
    }
   }
   // No class assignment, XP grant, unlock, economic effect or invented rank.
   return {ok:true,revision:next.revision,...(includeSkills?{skills:[...skills.values()]}:{}),professions:Object.entries(PROFESSIONS).map(([id,related])=>({
    id,selected:next.selected.includes(id),relatedSkills:related.map(skill=>skills.get(skill)),
    professionActivityIntegrated:false,
    ...(id==='treasure-hunter'?{legacy:true}:{})
   }))};
  });}catch{unavailable=true;return deny('mastery-storage-unavailable');}
 }
 async function setProfession(sessionId,id,selected,revision){
  const canonical=canonicalProfession(id);
  if(!canonical||typeof selected!=='boolean'||!Number.isSafeInteger(revision)||revision<0)
   return deny('invalid-profession-intent');
  return professionProfile(sessionId,{id:canonical,selected,revision});
 }
 function verifiedActivity(sessionId, activityId) {
  const proof = resolveActivity(sessionId, activityId, roomId);
  if (!proof || proof.sessionId !== sessionId || proof.activityId !== activityId ||
      proof.roomId !== roomId || !idOk(proof.accountId) || !SKILLS.has(proof.skill) ||
      !Number.isSafeInteger(proof.sequence) || proof.sequence <= 0) return null;
  return { accountId: proof.accountId, skill: proof.skill, sequence: proof.sequence };
 }

 async function record(sessionId, activityId) {
  if (!idOk(sessionId) || !idOk(activityId)) return deny('invalid-activity-intent');
  if (unavailable) return deny('mastery-storage-unavailable');
  try {
   return await storage.transaction(async tx => {
    const proof = verifiedActivity(sessionId, activityId);
    if (!proof) return deny('unverified-activity');
    const { accountId, skill, sequence } = proof;
    const key = keyFor(accountId, skill);
    const prior = await tx.get(key);
    // A queued read must not preserve a now-revoked account or changed event.
    const current = verifiedActivity(sessionId, activityId);
    if (!current || current.accountId !== accountId || current.skill !== skill || current.sequence !== sequence)
     return deny('unverified-activity');
    if (prior !== undefined && !validRecord(prior, accountId, skill))
     return deny('invalid-stored-mastery');
    const previousSequence = prior?.sequence ?? 0;
    if (sequence <= previousSequence) return deny('activity-already-recorded');
    if (sequence !== previousSequence + 1) return deny('activity-out-of-order');

    await tx.put(key, { version: 1, accountId, skill, sequence });
    return { ok: true, ...progress(skill, sequence) };
   });
  } catch {
   unavailable = true;
   return deny('mastery-storage-unavailable');
  }
 }

 return Object.freeze({ record, inspect, inspectProfessions: sessionId=>professionProfile(sessionId), inspectProfile: sessionId=>professionProfile(sessionId,null,true), setProfession, reviewedForProduction: false });
}
