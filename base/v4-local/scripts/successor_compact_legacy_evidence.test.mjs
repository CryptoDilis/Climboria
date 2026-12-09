import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {FILES as V3_FILES} from './successor_compact_signed_evidence.mjs';
import {FILES,makeEvidence,evidenceBytes,evidenceId,verifyEvidence} from './successor_compact_legacy_evidence.mjs';
const dir=process.env.V4_COMPACT_EVIDENCE_DIR;
if(!dir)throw Error('V4_COMPACT_EVIDENCE_DIR required');
const load=n=>JSON.parse(readFileSync(join(dir,n),'utf8'));
const trust=load('compact-synthetic-review-trust.json');
const v3={doc:load('compact-signed-evidence.json'),rows:load('compact-signed-evidence-signatures.json'),
 expectedId:trust.expectedId,pinnedKeys:trust.publicKeys,files:V3_FILES.map(n=>readFileSync(join(dir,n)))};
const files=FILES.map(n=>readFileSync(join(dir,n)));
const pairs=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
const keys=pairs.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
const signDoc=d=>pairs.map((k,i)=>({key:keys[i],signature:sign(null,evidenceBytes(d),k.privateKey).toString('hex')}));
const doc=makeEvidence(v3.doc.checkout,v3.expectedId,files),id=evidenceId(doc),rows=signDoc(doc);
const check=(d=doc,s=rows,p=id,k=keys,f=files,base=v3)=>verifyEvidence(d,s,p,k,f,base);
function tamper(fn){
 const json=files.map(b=>JSON.parse(b));fn(json);
 const receipts=Buffer.from(JSON.stringify(json[1]));
 json[0].receiptsSha256=createHash('sha256').update(receipts).digest('hex');
 const f=[Buffer.from(JSON.stringify(json[0])),receipts],d=makeEvidence(v3.doc.checkout,v3.expectedId,f);
 return ()=>check(d,signDoc(d),evidenceId(d),keys,f);
}
test('exact legacy fixture authenticates a distinct 19-receipt branch',()=>{
 const result=check();assert.equal(result.authorization,false);assert.equal(result.transactionCount,19);
 assert.equal(result.expectedReverts,16);assert.equal(result.fileCount,2);
 assert.equal(result.compactV3Id,v3.expectedId);assert.equal(result.evidenceId,id);
 for(const [name,value] of [['compact-legacy-signed-evidence.json',doc],['compact-legacy-signed-evidence-signatures.json',rows],
 ['compact-legacy-synthetic-review-trust.json',{scope:'SYNTHETIC_CI_ONLY',expectedId:id,publicKeys:keys}],
 ['compact-legacy-signed-evidence-verification.json',result]])
  writeFileSync(join(dir,name),JSON.stringify(value,null,2)+'\n');
});
test('external evidence identity and both file hashes are mandatory',()=>{
 assert.throws(()=>check(doc,rows,'a'.repeat(64)),/EXTERNAL_EVIDENCE_MISMATCH/);
 for(let i=0;i<2;i++){const f=files.map(b=>Buffer.from(b));f[i][0]^=1;assert.throws(()=>check(doc,rows,id,keys,f),/EVIDENCE_FILE_MISMATCH/);}
});
test('legacy evidence requires three distinct reviewers and verified V3 anchor',()=>{
 assert.throws(()=>check(doc,rows,id,[keys[0],keys[0],keys[2]]),/DUPLICATE_REVIEW_KEY/);
 assert.throws(()=>check(doc,rows.slice(0,2)),/INVALID_SHAPE/);
 const d=makeEvidence(v3.doc.checkout,'a'.repeat(64),files);
 assert.throws(()=>check(d,signDoc(d),evidenceId(d)),/V3_ANCHOR_MISMATCH/);
 assert.throws(()=>check(doc,rows,id,keys,files,{...v3,expectedId:'b'.repeat(64)}),/EXTERNAL_EVIDENCE_MISMATCH/);
});
test('re-signed branch ancestry and restoration claims are checked',()=>{
 assert.throws(tamper(j=>{j[0].branchAnchor.stateRoot='0x'+'a'.repeat(64);}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].snapshotRestored=false;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[1][0].block.parentHash='0x'+'b'.repeat(64);}),/LEGACY_SEMANTIC_MISMATCH/);
});
test('re-signed legacy report cannot change authority, commitment or claim budget',()=>{
 assert.throws(tamper(j=>{j[0].authorization=true;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].commitment='0x'+'a'.repeat(64);}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].attestationDigest='0x'+'b'.repeat(64);}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].claimBudget++;}),/LEGACY_SEMANTIC_MISMATCH/);
});
test('re-signed legacy receipts reject incorrect readiness, replay and balance transitions',()=>{
 assert.throws(tamper(j=>{const a=j[1][0];a.transaction.nonce=a.expectedTransaction.nonce='0x'+(BigInt(a.transaction.nonce)+1n).toString(16);}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{const a=j[1][6];a.transaction.nonce=a.expectedTransaction.nonce=j[1][5].transaction.nonce;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[1][6].block.transactions.push('0x'+'a'.repeat(64));}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[1][6].transaction.transactionIndex=j[1][6].receipt.transactionIndex='0x1';}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{const a=j[1][6],h=j[1][5].submittedHash;a.submittedHash=a.transaction.hash=a.receipt.transactionHash=a.block.transactions[0]=h;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[1][6].block.timestamp=j[1][5].block.timestamp;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[1][10].legacyState.after.nonce++;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[1][15].legacyState.after.destination++;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].finalState.reserves[10]++;}),/LEGACY_SEMANTIC_MISMATCH/);
});
test('re-signed legacy receipt rejects substituted claim payload despite matching fingerprint',()=>{
 assert.throws(tamper(j=>{const a=j[1].find(r=>r.label==='compact-legacy-claim'),b=j[1].find(r=>r.label==='reject-compact-legacy-wrong-destination');
 a.transaction.input=b.transaction.input;a.expectedTransaction.data=b.transaction.input;a.inputKeccak=b.inputKeccak;a.inputBytes=b.inputBytes;}),/LEGACY_SEMANTIC_MISMATCH/);
});

test('re-signed unspent claim boundary observations must match activation anchor and exact window',()=>{
 assert.throws(tamper(j=>{j[0].claimWindowBoundaryChecks.observations[3].allowed=true;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].claimWindowBoundaryChecks.observations[2].timestamp++;}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].claimWindowBoundaryChecks.observations[1].stateRoot='0x'+'a'.repeat(64);}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].claimWindowBoundaryChecks.inputKeccak='0x'+'b'.repeat(64);}),/LEGACY_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].claimWindowBoundaryChecks.snapshotRestored=false;}),/LEGACY_SEMANTIC_MISMATCH/);
});
