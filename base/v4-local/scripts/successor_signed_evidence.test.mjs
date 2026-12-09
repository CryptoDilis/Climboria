import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {keccak256} from './local_evidence_keccak.mjs';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {FILES,makeEvidence,evidenceBytes,evidenceId,verifyEvidence} from './successor_signed_evidence.mjs';

// Required real CI-generated local fixture artifacts, not invented block observations.
const dir=process.env.V4_SUCCESSOR_EVIDENCE_DIR;
if(!dir)throw new Error('V4_SUCCESSOR_EVIDENCE_DIR required');
const files=FILES.map(n=>readFileSync(join(dir,n)));
const checkout=JSON.parse(files[6].toString('utf8')).checkout;
const doc=makeEvidence(checkout,files);
const pair=()=>{const k=generateKeyPairSync('ed25519');return {...k,key:k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex')};};
const pairs=[pair(),pair(),pair()],keys=pairs.map(k=>k.key);
const signed=(d=doc,ks=pairs)=>ks.map(k=>({key:k.key,signature:sign(null,evidenceBytes(d),k.privateKey).toString('hex')}));
const rows=signed(),id=evidenceId(doc);
const check=(d=doc,s=rows,a=id,k=keys,b=files)=>verifyEvidence(d,s,a,k,b);

test('exact CI local artifacts and unanimous synthetic signatures authenticate evidence only',()=>{
 const result=check();
 assert.equal(result.authorization,false);assert.equal(result.fileCount,12);
 assert.equal(result.status,'LOCAL_AUTHENTICATED_EVIDENCE_ONLY_NO_GO');
 assert.equal(result.evidenceId,id);assert.deepEqual(result.reviewers,[...keys].sort());
 assert.equal(check(Object.fromEntries(Object.entries(doc).reverse()),[...rows].reverse()).evidenceId,id);
 const write=(name,value)=>writeFileSync(join(dir,name),JSON.stringify(value,null,2)+'\n');
 write('signed-evidence.json',doc);write('signed-evidence-signatures.json',rows);
 write('synthetic-review-trust.json',{scope:'SYNTHETIC_CI_ONLY',expectedId:id,publicKeys:keys});
 write('signed-evidence-verification.json',result);
});
test('every individual evidence file is independently hash-bound',()=>{
 for(let i=0;i<files.length;++i){
  const changed=files.map(x=>Buffer.from(x));changed[i][0]^=1;
  assert.throws(()=>check(doc,rows,id,keys,changed),/EVIDENCE_FILE_MISMATCH/);
 }
});
test('unanimously signed substitution cannot replace independently pinned package id',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const alternate=JSON.parse(changed[0]);alternate.fields.plan='0x'+'a'.repeat(64);
 changed[0]=Buffer.from(JSON.stringify(alternate));changed[1]=Buffer.from(changed[0]);
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),id,keys,changed),/EXTERNAL_EVIDENCE_MISMATCH/);
 assert.throws(()=>check(doc,rows,'0'.repeat(64)),/EXTERNAL_EVIDENCE_MISMATCH/);
});
test('missing duplicated foreign or weak reviewer keys fail closed',()=>{
 assert.throws(()=>check(doc,rows.slice(0,2)),/INVALID_SHAPE/);
 assert.throws(()=>check(doc,[rows[0],rows[0],rows[2]]),/UNTRUSTED_OR_DUPLICATE_REVIEWER/);
 assert.throws(()=>check(doc,rows,id,[keys[0],keys[0],keys[2]]),/DUPLICATE_REVIEW_KEY/);
 assert.throws(()=>check(doc,signed(doc,[pairs[0],pairs[1],pair()])),/UNTRUSTED_OR_DUPLICATE_REVIEWER/);
 assert.throws(()=>check(doc,rows,id,[keys[0],keys[1],'01'+'00'.repeat(31)]),/INVALID_SOURCE_KEY/);
});
test('cross-document signatures and substituted reviewer signature denied',()=>{
 const d={...doc,checkout:'a'.repeat(40)};
 assert.throws(()=>check(doc,signed(d)),/INVALID_REVIEW_SIGNATURE/);
 const s=[...rows];s[0]={...s[0],signature:s[1].signature};
 assert.throws(()=>check(doc,s),/INVALID_REVIEW_SIGNATURE/);
});
test('local evidence cannot assert public chain, same-block finality or authorization',()=>{
 for(const patch of [{chainId:'8453'},{chainId:'84532'},{releaseStatus:'GO'},
  {observationScope:'FINALIZED_BASE_BLOCK'},{authorization:'true'}]){
  assert.throws(()=>evidenceBytes({...doc,...patch}));
 }
 assert.throws(()=>evidenceBytes({...doc,boundObserved:'b'.repeat(64)}),/EXPECTED_OBSERVED_MISMATCH/);
});
test('accessor and proxy shapes are denied without executing their code',()=>{
 let calls=0;const d={...doc};
 Object.defineProperty(d,'checkout',{get(){calls++;return checkout;}});
 assert.throws(()=>check(d),/INVALID_SHAPE/);
 const proxy=new Proxy(doc,{getPrototypeOf(){calls++;return Object.prototype;}});
 assert.throws(()=>check(proxy),/INVALID_SHAPE/);
 const s=[...rows];Object.defineProperty(s,'0',{get(){calls++;return rows[0];}});
 assert.throws(()=>check(doc,s),/INVALID_SHAPE/);assert.equal(calls,0);
});
test('signed files with a mismatched checkout or scope are denied even under new pins',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);provenance.checkout='b'.repeat(40);
 changed[6]=Buffer.from(JSON.stringify(provenance));const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/EVIDENCE_SCOPE_MISMATCH/);
});

test('raw receipt substitution fails even under a newly signed digest if provenance disagrees',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const receipts=JSON.parse(changed[7]);receipts[0].receipt.gasUsed='0x1';
 changed[7]=Buffer.from(JSON.stringify(receipts));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/RECEIPT_REPORT_MISMATCH/);
 // Even a re-signed provenance digest cannot bless a failed receipt.
 receipts[0].receipt.status='0x0';
 changed[7]=Buffer.from(JSON.stringify(receipts));
 const provenance=JSON.parse(changed[6]);
 provenance.isolatedBootstrapReceipts.receiptsSha256=createHash('sha256').update(changed[7]).digest('hex');
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const failed=makeEvidence(checkout,changed);
 assert.throws(()=>check(failed,signed(failed),evidenceId(failed),keys,changed),/INVALID_RECEIPT_EVIDENCE/);
});

test('missing block-pinned ancillary snapshot is denied even under re-signed local provenance',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const receipts=JSON.parse(changed[7]);
 const address=provenance.isolatedBootstrapReceipts.composition.ancillary.addresses.principal;
 delete receipts[11].runtimeSnapshots[address];
 changed[7]=Buffer.from(JSON.stringify(receipts));
 provenance.isolatedBootstrapReceipts.receiptsSha256=createHash('sha256').update(changed[7]).digest('hex');
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/ANCILLARY_RECEIPT_MISMATCH/);
});

test('second fresh-node receipt artifact must match pinned provenance and first execution',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const repeat=JSON.parse(changed[8]);repeat[4].receipt.gasUsed='0x1';
 changed[8]=Buffer.from(JSON.stringify(repeat));
 let d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/REPRODUCTION_REPORT_MISMATCH/);
 const provenance=JSON.parse(changed[6]);
 provenance.isolatedBootstrapReceipts.reproduction.receiptsSha256=createHash('sha256').update(changed[8]).digest('hex');
 changed[6]=Buffer.from(JSON.stringify(provenance));
 d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/REPRODUCTION_EXECUTION_MISMATCH/);
});
test('re-signed second run cannot conceal failed receipts or absent transactions',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const repeat=JSON.parse(changed[8]);repeat[11].receipt.status='0x0';
 const provenance=JSON.parse(changed[6]);
 const seal=()=>{
  changed[8]=Buffer.from(JSON.stringify(repeat));
  provenance.isolatedBootstrapReceipts.reproduction.receiptsSha256=createHash('sha256').update(changed[8]).digest('hex');
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 assert.throws(seal(),/INVALID_REPRODUCED_RECEIPT/);
 repeat.pop();
 assert.throws(seal(),/REPRODUCTION_REPORT_MISMATCH/);
});

test('signed negative receipts cannot omit a rejection or substitute successful outcome',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const negative=JSON.parse(changed[9]);
 const provenance=JSON.parse(changed[6]);
 const seal=()=>{
  changed[9]=Buffer.from(JSON.stringify(negative));
  provenance.isolatedBootstrapReceipts.negativeExecution.receiptsSha256=createHash('sha256').update(changed[9]).digest('hex');
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 negative[4].receipt.status='0x1';
 assert.throws(seal(),/INVALID_NEGATIVE_RECEIPT/);
 negative[4].receipt.status='0x0';
 negative.pop();
 assert.throws(seal(),/NEGATIVE_RECEIPT_REPORT_MISMATCH/);
});
test('re-signed negative evidence cannot conceal state changes after rejection',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const negative=JSON.parse(changed[9]);
 negative[4].rollback.after.record='0x'+'1'.repeat(64);
 changed[9]=Buffer.from(JSON.stringify(negative));
 const provenance=JSON.parse(changed[6]);
 provenance.isolatedBootstrapReceipts.negativeExecution.receiptsSha256=createHash('sha256').update(changed[9]).digest('hex');
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/ROLLBACK_EVIDENCE_MISMATCH/);
});

test('hypothetical gas screen cannot be re-signed as a public chain approval',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 provenance.isolatedBootstrapReceipts.gasSensitivity.baseMainnet='GO';
 provenance.isolatedBootstrapReceipts.gasSensitivity.authorization=true;
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/GAS_SENSITIVITY_MISMATCH/);
});
test('hypothetical gas screen cannot conceal an over-cap measured operation',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const screen=provenance.isolatedBootstrapReceipts.gasSensitivity;
 assert.ok(screen.scenarios[0].exceedsMeasuredGas.includes('staged-token-construction'));
 screen.scenarios[0].exceedsMeasuredGas=[];
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/GAS_SENSITIVITY_MISMATCH/);
});

test('compiler profile screen cannot be re-signed as a deployment authorization',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 provenance.constructionCompilerScreen.variants[0].deploymentAuthorized=true;
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/CONSTRUCTION_COMPILER_SCREEN_MISMATCH/);
});
test('re-signed compiler screen cannot conceal observed baseline cost or invent savings',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const screen=provenance.constructionCompilerScreen;
 const seal=()=>{
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 screen.variants[0].staticCodeDepositGasDelta+=1;
 assert.throws(seal(),/CONSTRUCTION_COMPILER_SCREEN_MISMATCH/);
 screen.variants[0].staticCodeDepositGasDelta-=1;
 screen.baseline.types[0].runtimeBytes+=1;
 screen.baseline.deployedRuntimeBytes+=1;
 screen.baseline.codeDepositGasComponent+=200;
 assert.throws(seal(),/CONSTRUCTION_COMPILER_SCREEN_MISMATCH/);
});

test('split stage evidence cannot be promoted to canonical admission or invented gas savings',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const split=provenance.splitProvenanceExperiment;
 const seal=()=>{
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 split.authorization=true;
 assert.throws(seal(),/SPLIT_PROVENANCE_EVIDENCE_MISMATCH/);
 split.authorization=false;
 split.constructionGasReduction+=1;
 assert.throws(seal(),/SPLIT_PROVENANCE_EVIDENCE_MISMATCH/);
});
test('re-signed split receipt evidence cannot claim canonical admission succeeded',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const receipts=JSON.parse(changed[10]);
 receipts[15].receipt.status='0x1';
 changed[10]=Buffer.from(JSON.stringify(receipts));
 const provenance=JSON.parse(changed[6]);
 provenance.splitProvenanceExperiment.receiptsSha256=createHash('sha256').update(changed[10]).digest('hex');
 changed[6]=Buffer.from(JSON.stringify(provenance));
 const d=makeEvidence(checkout,changed);
 assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/SPLIT_PROVENANCE_EVIDENCE_MISMATCH/);
});

test('governance specialization cannot authorize alternative reserves or falsify static savings',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const g=provenance.governanceSpecializationScreen;
 const seal=()=>{
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 g.variants[0].deploymentAuthorized=true;
 assert.throws(seal(),/GOVERNANCE_SPECIALIZATION_SCREEN_MISMATCH/);
 g.variants[0].deploymentAuthorized=false;
 g.staticCodeDepositGasDelta+=200;
 assert.throws(seal(),/GOVERNANCE_SPECIALIZATION_SCREEN_MISMATCH/);
});

test('combined governance evidence cannot be re-signed as authorization or falsify measured gas',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const c=provenance.combinedGovernanceExperiment;
 const seal=()=>{
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 c.authorization=true;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 c.authorization=false;c.readOnlyFrozenAdmissionProbe.authorization=true;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 c.readOnlyFrozenAdmissionProbe.authorization=false;c.readOnlySuccessorConsentProbe.authorization=true;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 c.readOnlySuccessorConsentProbe.authorization=false;c.readOnlySuccessorConsentProbe.requiredOwners=3;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 c.readOnlySuccessorConsentProbe.requiredOwners=5;c.readOnlySuccessorVerifierProbe.authorization=true;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 c.readOnlySuccessorVerifierProbe.authorization=false;c.readOnlySuccessorVerifierProbe.negative=0;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 c.readOnlySuccessorVerifierProbe.negative=5;c.constructionGasReduction+=1;
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
});
test('re-signed combined evidence cannot hide canonical admission or mutate unrelated reserve runtime',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const provenance=JSON.parse(changed[6]);
 const c=provenance.combinedGovernanceExperiment;
 const receipts=JSON.parse(changed[11]);
 const seal=()=>{
  changed[11]=Buffer.from(JSON.stringify(receipts));
  c.receiptsSha256=createHash('sha256').update(changed[11]).digest('hex');
  changed[6]=Buffer.from(JSON.stringify(provenance));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 receipts[15].receipt.status='0x1';
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
 receipts[15].receipt.status='0x0';
 const a=c.reserveAddresses[0],code='0x00';
 receipts[10].runtimeSnapshots[a]=code;receipts[15].runtimeSnapshots[a]=code;
 c.runtimeSha256[a]=createHash('sha256').update(Buffer.from('00','hex')).digest('hex');
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
});

test('independent offline Ethereum Keccak matches known vectors and Foundry cast across sponge boundaries',()=>{
 assert.equal(keccak256(Buffer.alloc(0)),'0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
 assert.equal(keccak256(Buffer.from('abc')),'0x4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
 for(const n of [135,136,137,272,4096]){
  const input=Buffer.alloc(n,0xab);
  assert.equal(keccak256(input),execFileSync('cast',['keccak','0x'+input.toString('hex')],{encoding:'utf8'}).trim());
 }
});
test('unanimous re-signing cannot replace combined Keccak runtime identities',()=>{
 const changed=files.map(x=>Buffer.from(x));
 const p=JSON.parse(changed[6]),c=p.combinedGovernanceExperiment;
 const seal=()=>{
  changed[6]=Buffer.from(JSON.stringify(p));
  const d=makeEvidence(checkout,changed);
  return ()=>check(d,signed(d),evidenceId(d),keys,changed);
 };
 for(const key of ['alternateFactoryRuntimeKeccak','stageRuntimeKeccak','tokenRuntime']){
  const original=c[key];c[key]='0x'+'a'.repeat(64);
  assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);c[key]=original;
 }
 c.reserveRuntimeKeccak[5]='0x'+'b'.repeat(64);
 assert.throws(seal(),/COMBINED_GOVERNANCE_EVIDENCE_MISMATCH/);
});

test('re-signed independent V6 histories reject inconsistent receipt identities',()=>{
 function reject(index,mutate){
  const changed=files.map(x=>Buffer.from(x));
  const p=JSON.parse(changed[6]),rs=JSON.parse(changed[index]);
  mutate(rs);changed[index]=Buffer.from(JSON.stringify(rs));
  const report=[p.isolatedBootstrapReceipts,p.isolatedBootstrapReceipts.reproduction,
   p.isolatedBootstrapReceipts.negativeExecution,p.splitProvenanceExperiment,p.combinedGovernanceExperiment][index-7];
  report.receiptsSha256=createHash('sha256').update(changed[index]).digest('hex');
  changed[6]=Buffer.from(JSON.stringify(p));
  const d=makeEvidence(checkout,changed);
  assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/FRESH_RECEIPT_IDENTITY_MISMATCH/);
 }
 for(const index of [7,8,9,10,11]){
  reject(index,rs=>{rs[0].block.transactions.push('0x'+'a'.repeat(64));});
  reject(index,rs=>{rs[0].transaction.transactionIndex=rs[0].receipt.transactionIndex='0x1';});
 }
 reject(9,rs=>{rs[4].transaction.nonce=rs[4].expectedTransaction.nonce='0x1';});
 reject(10,rs=>{rs[1].transaction.nonce=rs[1].expectedTransaction.nonce=rs[0].transaction.nonce;});
 reject(11,rs=>{const a=rs[1],h=rs[0].submittedHash;a.submittedHash=a.transaction.hash=a.receipt.transactionHash=a.block.transactions[0]=h;});
 reject(11,rs=>{const a=rs[1],h=rs[0].block.hash;a.block.hash=a.transaction.blockHash=a.receipt.blockHash=h;rs[2].block.parentHash=h;});
});

test('re-signed V6 calldata fingerprints are independently recomputed',()=>{
 function reject(index,mutate){
  const changed=files.map(x=>Buffer.from(x));
  const p=JSON.parse(changed[6]),rs=JSON.parse(changed[index]);
  mutate(rs);changed[index]=Buffer.from(JSON.stringify(rs));
  const report=[p.isolatedBootstrapReceipts.negativeExecution,p.splitProvenanceExperiment,p.combinedGovernanceExperiment][index-9];
  report.receiptsSha256=createHash('sha256').update(changed[index]).digest('hex');
  changed[6]=Buffer.from(JSON.stringify(p));
  const d=makeEvidence(checkout,changed);
  assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),/FRESH_RECEIPT_CALLDATA_HASH_MISMATCH/);
 }
 for(const index of [9,10,11]){
  reject(index,rs=>{const r=rs[0];r.inputKeccak='0x'+(r.inputKeccak[2]==='0'?'1':'0')+r.inputKeccak.slice(3);});
  reject(index,rs=>{const r=rs[0],s=r.transaction.input;
   r.transaction.input=r.expectedTransaction.data=s.slice(0,-2)+(s.endsWith('00')?'01':'00');});
 }
});

test('re-signed baseline and recovered ancillary runtime claims must match actual snapshot bytes',()=>{
 const roles=['registry','principal','milestone','dao','attestation'];
 function reject(mutate,reason=/ANCILLARY_RUNTIME_HASH_MISMATCH/){
  const changed=files.map(x=>Buffer.from(x)),p=JSON.parse(changed[6]);
  mutate(p,changed);changed[6]=Buffer.from(JSON.stringify(p));
  const d=makeEvidence(checkout,changed);
  assert.throws(()=>check(d,signed(d),evidenceId(d),keys,changed),reason);
 }
 for(const role of roles){
  for(const recovered of [false,true]){
   reject(p=>{
    const r=p.isolatedBootstrapReceipts;
    const a=recovered?r.negativeExecution.recoveredComposition.ancillary:r.composition.ancillary;
    const h=a.runtimeKeccak[role];a.runtimeKeccak[role]='0x'+(h[2]==='0'?'1':'0')+h.slice(3);
   });
  }
 }
 reject((p,changed)=>{
  const r=p.isolatedBootstrapReceipts.negativeExecution,rs=JSON.parse(changed[9]);
  const a=r.recoveredComposition.ancillary.addresses.principal;
  rs[15].runtimeSnapshots[a]+='00';
  changed[9]=Buffer.from(JSON.stringify(rs));r.receiptsSha256=createHash('sha256').update(changed[9]).digest('hex');
 });
 reject((p,changed)=>{
  const r=p.isolatedBootstrapReceipts.reproduction,rs=JSON.parse(changed[8]);
  const a=p.isolatedBootstrapReceipts.composition.ancillary.addresses.principal;
  rs[11].runtimeSnapshots[a]+='00';
  changed[8]=Buffer.from(JSON.stringify(rs));r.receiptsSha256=createHash('sha256').update(changed[8]).digest('hex');
 });
});
