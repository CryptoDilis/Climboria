// Synthetic independent final-seal witness. No production authority, RPC or payout.
import {createPublicKey,verify,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {strictEd25519Key,strictEd25519Signature,snapshotStrings,snapshotArray} from './legacy_strict_input.mjs';
const script=fileURLToPath(new URL('./legacy_witness.py',import.meta.url));
const SPKI=Buffer.from('302a300506032b6570032100','hex');
const DOMAIN='CLIMB_V4_SYNTHETIC_FINAL_CHECKPOINT_V1\0';
const fields=['schema','sourceDomain','campaign','eligibilityCommitment','reservationCheckpoint','manifest','claimContract','asset','cutoff','budgetRaw'];
const fail=code=>{throw new Error(code);};
const sorted=o=>Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]));
function hex(s,n){if(typeof s!=='string'||s.length!==n*2||!/^[0-9a-f]+$/.test(s)||/^0+$/.test(s))fail('INVALID_HEX');return s;}
export const snapshotCertificate=cert=>snapshotStrings(cert,fields);
export const snapshotPinnedKeys=keys=>snapshotArray(keys,3,3,k=>{hex(k,32);strictEd25519Key(Buffer.from(k,'hex'));return k;});
export const snapshotSignatures=s=>snapshotArray(s,2,3,v=>snapshotStrings(v,['key','signature']));
function uint(s,max){if(typeof s!=='string'||!/^[1-9][0-9]{0,19}$/.test(s)||BigInt(s)>max)fail('INVALID_UINT');}
export function checkpointBytes(cert){
 cert=snapshotCertificate(cert);if(cert.schema!=='climb-v4-synthetic-final-seal-v1')fail('WRONG_SCHEMA');
 for(const k of ['sourceDomain','campaign','eligibilityCommitment','reservationCheckpoint','manifest'])hex(cert[k],32);
 for(const k of ['claimContract','asset'])hex(cert[k],20);
 if(cert.claimContract===cert.asset)fail('ADDRESS_COLLISION');
 uint(cert.cutoff,BigInt(Number.MAX_SAFE_INTEGER));uint(cert.budgetRaw,8888888880000n);
 return Buffer.from(DOMAIN+JSON.stringify(sorted(cert)),'ascii');
}
export function verifyFinalSeal(cert,signatures,pinnedKeys,expectedDomain){
 cert=snapshotCertificate(cert);pinnedKeys=snapshotPinnedKeys(pinnedKeys);signatures=snapshotSignatures(signatures);
 const message=checkpointBytes(cert);hex(expectedDomain,32);
 if(cert.sourceDomain!==expectedDomain)fail('WRONG_SOURCE_DOMAIN');
 if(!Array.isArray(pinnedKeys)||pinnedKeys.length!==3||new Set(pinnedKeys).size!==3)fail('INVALID_TRUST_ROOT');
 pinnedKeys.forEach(k=>hex(k,32));
 if(!Array.isArray(signatures)||signatures.length<2||signatures.length>3)fail('INVALID_QUORUM');
 const seen=new Set();
 for(const entry of signatures){
  hex(entry.key,32);hex(entry.signature,64);
  if(!pinnedKeys.includes(entry.key)||seen.has(entry.key))fail('UNTRUSTED_OR_DUPLICATE_SIGNER');
  const key=createPublicKey({key:Buffer.concat([SPKI,Buffer.from(entry.key,'hex')]),format:'der',type:'spki'});
  const raw=Buffer.from(entry.signature,'hex');strictEd25519Signature(raw);
  if(!verify(null,message,key,raw))fail('INVALID_SIGNATURE');
  seen.add(entry.key);
 }
 return Object.freeze({status:'SYNTHETIC_FINAL_SEAL_ONLY_NO_GO',authorization:false,
 sealId:createHash('sha256').update(message).digest('hex')});
}
function witness(args,input){
 try{return JSON.parse(execFileSync('python3',[script,...args],{input:JSON.stringify(input),encoding:'utf8',
 timeout:20000,maxBuffer:65536,stdio:['pipe','pipe','pipe']}));}
 catch{fail('WITNESS_REJECTED_OR_UNKNOWN');}
}
// Keys and expected source domain must come from independent trusted configuration, not the reservation DB.
export function publishFinalSeal(path,cert,signatures,pinnedKeys,expectedDomain){
 cert=snapshotCertificate(cert);signatures=snapshotSignatures(signatures);pinnedKeys=snapshotPinnedKeys(pinnedKeys);
 const result=verifyFinalSeal(cert,signatures,pinnedKeys,expectedDomain);
 const stored=witness(['publish',path],{cert,signatures,sealId:result.sealId});
 if(stored.authorization!==false||stored.sealId!==result.sealId)fail('WITNESS_RESULT_UNKNOWN');
 return result;
}
export function readFinalSeal(path,pinnedKeys,expectedDomain,expectedSealId=null){
 hex(expectedDomain,32);
 const envelope=witness(['read',path],{sourceDomain:expectedDomain});
 const signatures=snapshotSignatures(envelope.signatures);
 if(expectedSealId!==null&&signatures.length!==3)fail('UNANIMOUS_SEAL_REQUIRED');
 const result=verifyFinalSeal(envelope.cert,signatures,pinnedKeys,expectedDomain);
 if(expectedSealId!==null&&result.sealId!==expectedSealId)fail('EXTERNAL_SEAL_MISMATCH');
 if(envelope.sealId!==result.sealId)fail('WITNESS_SEAL_MISMATCH');
 return Object.freeze({...result,cert:Object.freeze(envelope.cert)});
}
export function buildWitnessedProofs(witnessPath,ledgerPath,doc,pinnedKeys,expectedDomain,expectedSealId=null){
 const seal=readFinalSeal(witnessPath,pinnedKeys,expectedDomain,expectedSealId),c=seal.cert;
 const result=witness(['build',ledgerPath],{cert:c,doc});
 if(result.authorization!==false||result.reservationCheckpoint!==c.reservationCheckpoint||
 result.campaign!==c.campaign||result.manifest!=='0x'+c.manifest||result.instance!=='0x'+c.claimContract||
 result.asset!=='0x'+c.asset||String(result.cutoffSlot)!==c.cutoff||String(result.budgetRaw)!==c.budgetRaw)
 fail('WITNESSED_PROOF_MISMATCH');
 return Object.freeze({...result,status:'SYNTHETIC_WITNESSED_PROOFS_NO_GO',sealId:seal.sealId});
}
