/**
 * Private prototype only. All rooms must use the SAME authoritative
 * transactional store for each account. Never trust browser-supplied grants.
 * No time-based takeover: explicit transfer follows a trusted, quiesced room
 * handoff. A grant must be checked inside the transaction that commits each
 * protected mutation; a separate read/check is NOT a mutation authorization.
 * Separate room Durable Objects cannot provide that atomicity by themselves.
 */
const idOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(v);
const roomOk = v => typeof v === 'string' && v.length > 0 && v.length <= 128;
const epochOk = v => Number.isSafeInteger(v) && v > 0;
const ownerOk = v => !!v && roomOk(v.roomId) && idOk(v.sessionId) && epochOk(v.roomEpoch);
const sameOwner = (a,b) => ownerOk(a) && ownerOk(b) && a.roomId === b.roomId &&
 a.sessionId === b.sessionId && a.roomEpoch === b.roomEpoch;
const grantOk = v => ownerOk(v) && idOk(v.accountId) && epochOk(v.generation);
const deny = reason => ({ok:false,reason});
const key = accountId => 'game:account-fence:v1:'+accountId;
const copyOwner = v => ({roomId:v.roomId,sessionId:v.sessionId,roomEpoch:v.roomEpoch});
const copyGrant = v => ({accountId:v.accountId,generation:v.generation,...copyOwner(v)});
function decode(row,accountId) {
 if(row === undefined) return {accountId,generation:0,owner:null};
 if(!row || row.version !== 1 || row.accountId !== accountId ||
    !epochOk(row.generation) || !(row.owner === null || ownerOk(row.owner))) {
  throw Error('invalid account fence row');
 }
 return row;
}
function matches(row,grant) {
 return row.generation === grant.generation && sameOwner(row.owner,grant);
}
export function createCrossRoomAccountFence({storage}={}) {
 if(typeof storage?.transaction !== 'function') throw Error('shared transactional storage required');
 async function read(tx,accountId) {return decode(await tx.get(key(accountId)),accountId);}
 async function write(tx,accountId,generation,owner) {
  await tx.put(key(accountId),{version:1,accountId,generation,owner});
 }
 async function transition(accountId,expected,owner) {
  try {
   return await storage.transaction(async tx=>{
    const row=await read(tx,accountId);
    if(expected === null ? row.owner !== null : !matches(row,expected)) return deny('ownership-conflict');
    if(row.generation >= Number.MAX_SAFE_INTEGER) return deny('generation-exhausted');
    const generation=row.generation+1;
    await write(tx,accountId,generation,owner);
    return owner === null ? {ok:true,generation} : {ok:true,grant:{accountId,generation,...owner}};
   });
  } catch {return deny('storage-unavailable');}
 }
 function acquire(accountId,owner) {
  if(!idOk(accountId)||!ownerOk(owner)) return Promise.resolve(deny('invalid-owner'));
  return transition(accountId,null,copyOwner(owner));
 }
 function transfer(grant,owner) {
  if(!grantOk(grant)||!ownerOk(owner)||sameOwner(grant,owner)) return Promise.resolve(deny('invalid-owner'));
  const expected=copyGrant(grant);
  return transition(expected.accountId,expected,copyOwner(owner));
 }
 function release(grant) {
  if(!grantOk(grant)) return Promise.resolve(deny('invalid-owner'));
  const expected=copyGrant(grant);
  return transition(expected.accountId,expected,null);
 }
 async function checkInTransaction(tx,grant) {
  if(!grantOk(grant)) return false;
  const expected=copyGrant(grant);
  return matches(await read(tx,expected.accountId),expected);
 }
 return Object.freeze({acquire,transfer,release,checkInTransaction,reviewedForProduction:false});
}
