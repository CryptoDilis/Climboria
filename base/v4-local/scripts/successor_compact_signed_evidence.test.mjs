import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {FILES,makeEvidence,evidenceBytes,evidenceId,verifyEvidence} from './successor_compact_signed_evidence.mjs';
const dir=process.env.V4_COMPACT_EVIDENCE_DIR;
if(!dir)throw new Error('V4_COMPACT_EVIDENCE_DIR required');
const files=FILES.map(n=>readFileSync(join(dir,n))),checkout=JSON.parse(files[0]).checkout;
const pairs=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
const keys=pairs.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
const signatures=d=>pairs.map((k,i)=>({key:keys[i],signature:sign(null,evidenceBytes(d),k.privateKey).toString('hex')}));
const doc=makeEvidence(checkout,files),rows=signatures(doc),id=evidenceId(doc);
const check=(d=doc,s=rows,p=id,k=keys,f=files)=>verifyEvidence(d,s,p,k,f);
const sha=b=>createHash('sha256').update(b).digest('hex');
function tamper(fn){
 const json=files.map(b=>JSON.parse(b));fn(json);
 const changed=json.map(x=>Buffer.from(JSON.stringify(x)));
 const r=json[0];
 for(const [i,report] of [[1,r],[2,r.genesisExecution],[3,r.bindingExecution],[4,r.holderExecution]])report.receiptsSha256=sha(changed[i]);
 changed[0]=Buffer.from(JSON.stringify(r));
 for(const i of [5,7,9,11]){json[i].receiptsSha256=sha(changed[i+1]);changed[i]=Buffer.from(JSON.stringify(json[i]));}
 const d=makeEvidence(checkout,changed);
 return ()=>check(d,signatures(d),evidenceId(d),keys,changed);
}
test('exact compact CI evidence authenticates all 107 receipts only',()=>{
 const result=check();assert.equal(result.authorization,false);assert.equal(result.transactionCount,107);assert.equal(result.expectedReverts,58);
 assert.equal(result.fileCount,13);assert.equal(result.evidenceId,id);
 for(const [name,value] of [['compact-signed-evidence.json',doc],['compact-signed-evidence-signatures.json',rows],['compact-synthetic-review-trust.json',{scope:'SYNTHETIC_CI_ONLY',expectedId:id,publicKeys:keys}],['compact-signed-evidence-verification.json',result]])
  writeFileSync(join(dir,name),JSON.stringify(value,null,2)+'\n');
});
test('every file is hash bound',()=>{for(let i=0;i<13;i++){const f=files.map(b=>Buffer.from(b));f[i][0]^=1;assert.throws(()=>check(doc,rows,id,keys,f),/EVIDENCE_FILE_MISMATCH/);}});
test('external id and signer independence enforced',()=>{
 assert.throws(()=>check(doc,rows,'a'.repeat(64)),/EXTERNAL_EVIDENCE_MISMATCH/);
 assert.throws(()=>check(doc,rows,id,[keys[0],keys[0],keys[2]]),/DUPLICATE_REVIEW_KEY/);
 assert.throws(()=>check(doc,rows.slice(0,2)),/INVALID_SHAPE/);
 assert.throws(()=>check(doc,[rows[0],rows[0],rows[2]]),/INVALID_REVIEW_SIGNATURE/);
});
test('local domain and re-signed authorization claims rejected',()=>{
 assert.throws(()=>evidenceBytes({...doc,chainId:'8453'}),/INVALID_LOCAL_DOMAIN/);
 assert.throws(tamper(j=>{j[0].bindingExecution.authorization=true;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[0].checkout='a'.repeat(40);}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed cross-phase receipt link and status tampering rejected',()=>{
 assert.throws(tamper(j=>{j[2][0].block.parentHash='0x'+'a'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[3][10].receipt.status='0x0';}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed ancillary runtime and rollback trace tampering rejected',()=>{
 assert.throws(tamper(j=>{j[0].bindingExecution.ancillaryRuntimeKeccak.registry='0x'+'a'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[3][9].localFaultInjection.createdBeforeRollback.pop();}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[3][9].rollback.after.nonce='0x'+'1'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed holder accounting and supply tampering rejected',()=>{
 assert.throws(tamper(j=>{j[0].holderExecution.finalSupply++;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[4][4].holderState.after.reserveBalances[0]--;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[4][3].holderState.after.allowance=200;}),/COMPACT_SEMANTIC_MISMATCH/);
});

test('re-signed destination and calldata substitutions rejected even when expected transaction is edited',()=>{
 assert.throws(tamper(j=>{const r=j[3][10];r.transaction.to=j[0].guard;r.expectedTransaction.to=j[0].guard;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{const r=j[4][1];r.transaction.from=j[4][0].transaction.from;r.expectedTransaction.from=r.transaction.from;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{const r=j[4][1],other=j[4][5];r.transaction.input=other.transaction.input;r.expectedTransaction.data=other.transaction.input;r.inputKeccak=other.inputKeccak;r.inputBytes=other.inputBytes;}),/COMPACT_SEMANTIC_MISMATCH/);
});

test('re-signed raw fault trace substitutions and false creation evidence are denied',()=>{
 assert.throws(tamper(j=>{delete j[3][9].rawFaultTrace;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[3][9].rawFaultTrace.input=j[3][0].transaction.input;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{const pending=[j[3][9].rawFaultTrace];while(pending.length){const f=pending.pop();if(f.type==='CREATE'){f.output='0x00';break;}pending.push(...(f.calls||[]));}}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[3][9].localFaultInjection.alteredRuntimeKeccak='0x'+'a'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
});

test('rotation phase must preserve the same holder and receipt chain',()=>{
 assert.throws(tamper(j=>{j[6][0].block.parentHash='0x'+'a'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[5].initialState.supply++;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[5].authorization=true;}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('rotation commitment, timing and rollback cannot be re-signed away',()=>{
 assert.throws(tamper(j=>{j[6][3].rotationState.after.pending='0x'+'0'.repeat(320);}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[6][5].block.timestamp=j[6][4].block.timestamp;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[6][6].rotationState.after.nonce++;}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('rotation success and final owner state must match exact transition',()=>{
 assert.throws(tamper(j=>{j[6][8].rotationState.after.owners=j[5].initialState.owners;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[5].finalState.epoch=1;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[6][11].rotationState.after.reserveBalances[0]--;}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('rotation rejects substituted Safe inner call even with matching input hash',()=>{
 assert.throws(tamper(j=>{const a=j[6][9],b=j[6][10];a.transaction.input=b.transaction.input;a.expectedTransaction.data=b.transaction.input;a.inputKeccak=b.inputKeccak;a.inputBytes=b.inputBytes;}),/COMPACT_SEMANTIC_MISMATCH/);
});

test('re-signed policy evidence must preserve rotation ancestry and governance identities',()=>{
 assert.throws(tamper(j=>{j[8][0].block.parentHash='0x'+'a'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[7].actions[0]='0x'+'a'.repeat(64);}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[7].authorization=true;}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed governance evidence rejects false delay and duplicate evidence consumption',()=>{
 assert.throws(tamper(j=>{j[8][12].block.timestamp=j[8][11].block.timestamp;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[8][14].governanceState.after.spent[1]=200;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[7].finalState.registry[1]=j[7].finalState.registry[0];}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed staking evidence rejects wrong cohort, cap, liability or payout',()=>{
 assert.throws(tamper(j=>{j[9].month=0;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[9].cohortCap++;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{const r=j[10].find(r=>r.label==='compact-staking-deposit-0');r.stakingState.after.liability++;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[9].finalState.paid=101;}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed staking receipt rejects substituted calldata despite matching hash fields',()=>{
 assert.throws(tamper(j=>{const a=j[10].find(r=>r.label==='compact-staking-claim-0'),b=j[10].find(r=>r.label==='compact-staking-withdraw-0');a.transaction.input=b.transaction.input;a.expectedTransaction.data=b.transaction.input;a.inputKeccak=b.inputKeccak;a.inputBytes=b.inputBytes;}),/COMPACT_SEMANTIC_MISMATCH/);
});

test('re-signed vesting evidence rejects clock and curve substitutions',()=>{
 assert.throws(tamper(j=>{j[11].cliff++;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[12][4].localVestingClock.nextTimestamp++;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[12][2].vestingState.amount++;}),/COMPACT_SEMANTIC_MISMATCH/);
});
test('re-signed vesting evidence rejects recipient or reserve substitutions',()=>{
 assert.throws(tamper(j=>{j[11].fixedBeneficiaries.reverse();}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[12][7].transaction.to=j[12][6].transaction.to;j[12][7].expectedTransaction.to=j[12][7].transaction.to;}),/COMPACT_SEMANTIC_MISMATCH/);
 assert.throws(tamper(j=>{j[11].finalState.beneficiaries.reverse();}),/COMPACT_SEMANTIC_MISMATCH/);
});

test('re-signed continuous compact history rejects inconsistent receipt identities across all phases',()=>{
 const reject=fn=>assert.throws(tamper(fn),/COMPACT_SEMANTIC_MISMATCH/);
 const nonce=(row,n)=>{row.transaction.nonce=row.expectedTransaction.nonce='0x'+n.toString(16);};
 reject(j=>nonce(j[1][0],1n));
 reject(j=>nonce(j[2][0],BigInt(j[2][0].transaction.nonce)+1n));
 reject(j=>nonce(j[4][2],BigInt(j[4][1].transaction.nonce)));
 reject(j=>nonce(j[6][0],BigInt(j[6][0].transaction.nonce)+1n));
 reject(j=>nonce(j[8][2],1n));
 reject(j=>nonce(j[10][0],BigInt(j[10][0].transaction.nonce)+1n));
 reject(j=>nonce(j[12][0],BigInt(j[12][0].transaction.nonce)+1n));
 reject(j=>{j[10][0].block.transactions.push('0x'+'a'.repeat(64));});
 reject(j=>{j[12][1].transaction.transactionIndex=j[12][1].receipt.transactionIndex='0x1';});
 reject(j=>{const a=j[6][0],h=j[4][7].submittedHash;a.submittedHash=a.transaction.hash=a.receipt.transactionHash=a.block.transactions[0]=h;});
 reject(j=>{const a=j[8][0],h=j[6][11].block.hash;a.block.hash=a.transaction.blockHash=a.receipt.blockHash=h;j[8][1].block.parentHash=h;});
});
