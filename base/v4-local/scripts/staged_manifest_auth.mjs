// Local offline manifest authentication. No RPC, key custody, signing or release authority.
// Expected manifest and keys must be provisioned through an independent trusted channel.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {snapshotStrings,snapshotArray,strictEd25519Key,strictEd25519Signature} from './legacy_strict_input.mjs';

const DOMAIN='CLIMB_V4_LOCAL_STAGED_MANIFEST_V1';
const FIELDS=Object.freeze(['schema','chainId','releaseStatus','sourceCommit','compilerEvidenceSha256',
 'bootstrap','bootstrapRecord','controller','controllerHash','wallet','ownersHash','nonce','epoch',
 'stage','plan','record','asset','assetHash','manifest','marketing','team','advisor','legacyCommitment','calendar',
 'admission','admissionHash','admissionEvidence','observationBlock','observationHash','observationTimestamp',
 'issuedAt','expiresAt']);
const ADDRESSES=['bootstrap','controller','wallet','stage','asset','marketing','team','advisor','admission'];
const HASHES=['compilerEvidenceSha256','bootstrapRecord','controllerHash','ownersHash','plan','record','assetHash',
 'manifest','legacyCommitment','admissionHash','admissionEvidence','observationHash'];
const NUMBERS=['nonce','epoch','calendar','observationBlock','observationTimestamp','issuedAt','expiresAt'];
const fail=code=>{throw new Error(code);};
const nonzeroHex=(v,n)=>typeof v==='string'&&v.length===2*n&&/^[0-9a-f]+$/.test(v)&&!/^[0]+$/.test(v);
function decimal(v){
 if(typeof v!=='string'||v.length>20||!/^(0|[1-9][0-9]*)$/.test(v))fail('INVALID_DECIMAL');
 const n=BigInt(v);if(n>18446744073709551615n)fail('INVALID_DECIMAL');return n;
}
function snapshot(doc){
 const x=snapshotStrings(doc,FIELDS);
 if(x.schema!=='climb-v4-local-staged-manifest-v1'||x.chainId!=='31337'||
    x.releaseStatus!=='TESTNET_NO_GO_MAINNET_NO_GO'||!nonzeroHex(x.sourceCommit,20))fail('INVALID_LOCAL_DOMAIN');
 for(const k of HASHES)if(!nonzeroHex(x[k],32))fail('INVALID_HASH');
 for(const k of ADDRESSES)if(!nonzeroHex(x[k],20)||BigInt('0x'+x[k])<=65535n)fail('INVALID_ADDRESS');
 if(new Set(ADDRESSES.map(k=>x[k])).size!==ADDRESSES.length)fail('ADDRESS_CONFLICT');
 const n=Object.fromEntries(NUMBERS.map(k=>[k,decimal(x[k])]));
 if(n.epoch===0n||n.calendar===0n||n.observationBlock===0n||n.calendar>n.observationTimestamp||
    n.observationTimestamp>n.issuedAt||n.issuedAt-n.observationTimestamp>300n||
    n.expiresAt<=n.issuedAt||n.expiresAt-n.issuedAt>3600n)fail('INVALID_TIME_WINDOW');
 return x;
}
export function manifestBytes(doc){
 const x=snapshot(doc);
 // Fixed field order, bounded canonical ASCII, domain separated from source witness messages.
 return Buffer.from(DOMAIN+'\0'+JSON.stringify(FIELDS.map(k=>x[k])),'ascii');
}
export function manifestId(doc){return createHash('sha256').update(manifestBytes(doc)).digest('hex');}
function pinnedKeys(keys){
 const k=snapshotArray(keys,3,3,v=>{
  if(!nonzeroHex(v,32))fail('INVALID_REVIEW_KEY');
  strictEd25519Key(Buffer.from(v,'hex'));return v;
 });
 if(new Set(k).size!==3)fail('DUPLICATE_REVIEW_KEY');return k;
}
function signatures(rows){
 return snapshotArray(rows,3,3,v=>{
  const x=snapshotStrings(v,['key','signature']);
  if(!nonzeroHex(x.key,32)||!nonzeroHex(x.signature,64))fail('INVALID_REVIEW_SIGNATURE');
  strictEd25519Signature(Buffer.from(x.signature,'hex'));return x;
 });
}
export function verifyStagedManifest(doc,rows,expected,pinned,expectedId,now){
 const message=manifestBytes(doc),trusted=manifestBytes(expected);
 const id=createHash('sha256').update(message).digest('hex');
 if(!nonzeroHex(expectedId,32)||id!==expectedId||!message.equals(trusted))fail('EXTERNAL_MANIFEST_MISMATCH');
 // Parse from canonical snapshot, never re-read an untrusted object after validation.
 const values=JSON.parse(message.toString('ascii').slice(DOMAIN.length+1));
 const x=Object.freeze(Object.fromEntries(FIELDS.map((k,i)=>[k,values[i]])));
 const t=decimal(now);
 if(t<decimal(x.issuedAt)||t>=decimal(x.expiresAt)||t-decimal(x.observationTimestamp)>3900n)fail('STALE_MANIFEST');
 const keys=pinnedKeys(pinned),sigs=signatures(rows);
 const seen=new Set();
 for(const row of sigs){
  if(!keys.includes(row.key)||seen.has(row.key))fail('UNTRUSTED_OR_DUPLICATE_REVIEWER');
  const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(row.key,'hex')]),format:'der',type:'spki'});
  if(!verify(null,message,key,Buffer.from(row.signature,'hex')))fail('INVALID_REVIEW_SIGNATURE');
  seen.add(row.key);
 }
 return Object.freeze({schema:'climb-v4-local-staged-manifest-result-v1',manifestId:id,
  status:'LOCAL_AUTHENTICATED_EVIDENCE_ONLY_NO_GO',authorization:false,reviewers:Object.freeze([...seen].sort()),
  observationBlock:x.observationBlock,observationHash:x.observationHash,admissionEvidence:x.admissionEvidence});
}
