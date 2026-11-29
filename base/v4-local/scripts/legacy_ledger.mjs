// Local trusted-process bridge. Never expose Python ledger operations as an untrusted API.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifySyntheticDual} from './legacy_dual_auth.mjs';
import {snapshotSourceIntent} from './legacy_source_auth.mjs';
const script=fileURLToPath(new URL('./legacy_ledger.py',import.meta.url));
export function reserveSyntheticDual(path,expected,presented,sourceSignature,destinationSignature,now){
 const x=snapshotSourceIntent(expected), y=snapshotSourceIntent(presented);
 const proof=verifySyntheticDual(x,y,sourceSignature,destinationSignature,now);
 const safeInt=s=>{const n=Number(s);if(!Number.isSafeInteger(n)||n<=0)throw new Error('LEDGER_INTEGER_RANGE');return n;};
 const record={campaign:x.campaign,sourceDomain:x.sourceDomain,snapshotBlockhash:x.snapshotBlockhash,
 eligibilityCommitment:x.eligibilityCommitment,destinationVerifier:x.destinationVerifier,
 claimContract:x.claimContract,asset:x.asset,cutoff:safeInt(x.cutoff),
 sourceId:x.sourceId,nonce:x.nonce,destination:x.destination,amountRaw:safeInt(x.amount),
 acquiredSlot:safeInt(x.acquiredSlot),issuedAt:safeInt(x.issuedAt),expiresAt:safeInt(x.expiresAt),verifiedAt:now,
 evidenceCommitment:proof.evidenceCommitment,sourceAuthorizationDigest:proof.sourceAuthorizationDigest,
 destinationDigest:proof.destinationDigest.slice(2)};
 let result;
 try{result=JSON.parse(execFileSync('python3',[script,'reserve',path],{input:JSON.stringify(record),encoding:'utf8',
 timeout:20000,maxBuffer:65536,stdio:['pipe','pipe','pipe']}));}
 catch{throw new Error('SYNTHETIC_LEDGER_REJECTED_OR_UNKNOWN');}
 if(result.status!=='SYNTHETIC_RESERVED_NO_GO'||result.authorization!==false||
 result.evidenceCommitment!==proof.evidenceCommitment)throw new Error('SYNTHETIC_LEDGER_RESULT_UNKNOWN');
 return Object.freeze(result);
}
