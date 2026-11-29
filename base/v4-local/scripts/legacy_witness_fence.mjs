// Local synthetic signer fencing. A 2/3 quorum intersects in one signer, not necessarily honest.
// This stricter candidate requires all three pinned signatures and per-signer durable one-seal locks.
import {createPublicKey,createHash,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkpointBytes,verifyFinalSeal,buildWitnessedProofs,snapshotCertificate,snapshotPinnedKeys} from './legacy_witness.mjs';
const script=fileURLToPath(new URL('./legacy_witness_fence.py',import.meta.url));
const fail=code=>{throw new Error(code);};
const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=k=>typeof k==='string'&&/^[0-9a-f]{64}$/.test(k)&&!/^0+$/.test(k);
function trust(keys){
 keys=snapshotPinnedKeys(keys);
 if(!Array.isArray(keys)||keys.length!==3||new Set(keys).size!==3||!keys.every(hex))fail('INVALID_TRUST_ROOT');
 return sha(Buffer.from('CLIMB_V4_SYNTHETIC_WITNESS_KEYS_V1\0'+JSON.stringify([...keys].sort()),'ascii'));
}
function invoke(op,path,data){
 try{return JSON.parse(execFileSync('python3',[script,op,path],{input:JSON.stringify(data),encoding:'utf8',
 timeout:15000,maxBuffer:65536,stdio:['pipe','pipe','pipe']}));}
 catch{fail('SIGNER_FENCE_REJECTED_OR_UNKNOWN');}
}
function publicHex(key){
 const p=createPublicKey(key);
 if(p.asymmetricKeyType!=='ed25519')fail('WRONG_KEY_TYPE');
 return p.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
}
export function initializeSignerFence(path,key,pinned){
 pinned=snapshotPinnedKeys(pinned);
 const signer=publicHex(key),trustRoot=trust(pinned);
 if(!pinned.includes(signer))fail('UNTRUSTED_SIGNER');
 return invoke('init',path,{signer,trustRoot});
}
export function signFencedFinalSeal(path,cert,key,pinned,expectedDomain,expectedSealId){
 cert=snapshotCertificate(cert);pinned=snapshotPinnedKeys(pinned);
 const message=checkpointBytes(cert),sealId=sha(message),signer=publicHex(key),trustRoot=trust(pinned);
 if(!pinned.includes(signer)||cert.sourceDomain!==expectedDomain||!hex(expectedSealId)||sealId!==expectedSealId)
 fail('UNAPPROVED_SEAL_CONTEXT');
 // Commit BEFORE signing. A crash may strand a lock but cannot safely authorize another seal.
 const r=invoke('lock',path,{signer,trustRoot,sourceDomain:cert.sourceDomain,campaign:cert.campaign,sealId});
 if(r.authorization!==false||r.sealId!==sealId)fail('SIGNER_FENCE_RESULT_UNKNOWN');
 return Object.freeze({key:signer,signature:sign(null,message,key).toString('hex')});
}
export function verifyUnanimousFinalSeal(cert,signatures,pinned,expectedDomain,expectedSealId){
 trust(pinned);
 if(!Array.isArray(signatures)||signatures.length!==3)fail('UNANIMOUS_SEAL_REQUIRED');
 const r=verifyFinalSeal(cert,signatures,pinned,expectedDomain);
 if(!hex(expectedSealId)||r.sealId!==expectedSealId)fail('EXTERNAL_SEAL_MISMATCH');
 return r;
}
// Existing witness registry still stores the certificate; require all three signatures and external seal pin.
// A caller cannot substitute a 2/3 proof result for this check: re-read exact envelope via trusted helper.
export function buildFencedProofs(witnessPath,ledgerPath,doc,pinned,expectedDomain,expectedSealId){
 const helper=fileURLToPath(new URL('./legacy_witness.py',import.meta.url));
 let envelope;
 try{envelope=JSON.parse(execFileSync('python3',[helper,'read',witnessPath],{input:JSON.stringify({sourceDomain:expectedDomain}),
 encoding:'utf8',timeout:15000,maxBuffer:65536,stdio:['pipe','pipe','pipe']}));}
 catch{fail('WITNESS_REJECTED_OR_UNKNOWN');}
 const verified=verifyUnanimousFinalSeal(envelope.cert,envelope.signatures,pinned,expectedDomain,expectedSealId);
 if(envelope.sealId!==verified.sealId)fail('WITNESS_SEAL_MISMATCH');
 const result=buildWitnessedProofs(witnessPath,ledgerPath,doc,pinned,expectedDomain);
 if(result.sealId!==verified.sealId||result.authorization!==false)fail('FENCED_PROOF_MISMATCH');
 return Object.freeze({...result,status:'SYNTHETIC_FENCED_PROOFS_NO_GO'});
}
