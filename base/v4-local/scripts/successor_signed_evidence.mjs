// Offline signed local review evidence. No production signer or release authority.
// Trust inputs must be authenticated separately from the evidence bundle.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {keccak256} from './local_evidence_keccak.mjs';
import {snapshotStrings,snapshotArray,strictEd25519Key,strictEd25519Signature} from './legacy_strict_input.mjs';

const DOMAIN='CLIMB_V4_LOCAL_SUCCESSOR_EVIDENCE_V6';
export const FILES=Object.freeze(['prebinding-expected.json','prebinding-observed.json',
 'bound-expected.json','bound-observed.json','ancillary-expected.json','ancillary-observed.json','provenance.json','atomic-bootstrap-receipts.json','reproduced-bootstrap-receipts.json','negative-bootstrap-receipts.json','split-provenance-receipts.json','combined-governance-receipts.json']);
const FIELDS=Object.freeze(['schema','chainId','releaseStatus','checkout','observationScope',
 'prebindingExpected','prebindingObserved','boundExpected','boundObserved','ancillaryExpected','ancillaryObserved','provenance','isolatedReceipts','reproducedReceipts','negativeReceipts','splitProvenanceReceipts','combinedGovernanceReceipts']);
const HASH_FIELDS=FIELDS.slice(5);
const nonzeroHex=(x,n)=>typeof x==='string'&&x.length===n*2&&/^[0-9a-f]+$/.test(x)&&!/^0+$/.test(x);
const fail=code=>{throw new Error(code);};
const sha=b=>createHash('sha256').update(b).digest('hex');
function snapshot(doc){
 const x=snapshotStrings(doc,FIELDS);
 if(x.schema!=='climb-v4-local-successor-signed-evidence-v6'||x.chainId!=='31337'||
  x.releaseStatus!=='TESTNET_NO_GO_MAINNET_NO_GO'||x.observationScope!=='SEPARATE_SYNTHETIC_LOCAL_FIXTURES'||
  !nonzeroHex(x.checkout,20))fail('INVALID_LOCAL_DOMAIN');
 if(HASH_FIELDS.some(k=>!nonzeroHex(x[k],32)))fail('INVALID_HASH');
 if(x.prebindingExpected!==x.prebindingObserved||x.boundExpected!==x.boundObserved||
  x.ancillaryExpected!==x.ancillaryObserved)fail('EXPECTED_OBSERVED_MISMATCH');
 return x;
}
export function evidenceBytes(doc){
 const x=snapshot(doc);
 return Buffer.from(DOMAIN+'\0'+JSON.stringify(FIELDS.map(k=>x[k])),'ascii');
}
export function evidenceId(doc){return sha(evidenceBytes(doc));}
function copyFiles(files){
 return snapshotArray(files,FILES.length,FILES.length,x=>{
  if(!Buffer.isBuffer(x)||x.length===0||x.length>8_000_000)fail('INVALID_FILE');
  return Buffer.from(x);
 });
}
export function makeEvidence(checkout,files){
 const copies=copyFiles(files);
 const doc={schema:'climb-v4-local-successor-signed-evidence-v6',chainId:'31337',
  releaseStatus:'TESTNET_NO_GO_MAINNET_NO_GO',checkout,observationScope:'SEPARATE_SYNTHETIC_LOCAL_FIXTURES',
  ...Object.fromEntries(HASH_FIELDS.map((k,i)=>[k,sha(copies[i])]))};
 return snapshot(doc);
}
// Each experiment starts its own fresh local chain. Never demand globally
// unique hashes/nonces across independent reproductions of identical execution.
function verifyFreshReceiptIdentities(groups){
 let total=0;
 const inputHashes=new Map();
 const hash=v=>typeof v==='string'&&/^0x[0-9a-f]{64}$/.test(v);
 const addr=v=>typeof v==='string'&&/^0x[0-9a-f]{40}$/.test(v);
 const quantity=v=>typeof v==='string'&&/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(v);
 const need=ok=>{if(!ok)fail('FRESH_RECEIPT_IDENTITY_MISMATCH');};
 const lower=v=>typeof v==='string'?v.toLowerCase():v;
 for(const rows of groups){
  const next=new Map(),seenTx=new Set(),seenBlock=new Set();
  let prev=null;
  const deployer=lower(rows[0].transaction.from);
  const relayer=lower(rows.find(r=>r.label==='atomic-bootstrap').transaction.from);
  need(addr(deployer)&&addr(relayer)&&deployer!==relayer);
  for(const row of rows){
   const tx=row.transaction,rc=row.receipt,b=row.block,e=row.expectedTransaction;
   const sender=lower(tx.from),target=lower(tx.to??null);
   need(e&&sender===(target===null?deployer:relayer)&&sender===lower(e.from)&&
    target===lower(e.to??null)&&(target===null||addr(target))&&
    hash(row.submittedHash)&&hash(b.hash)&&row.submittedHash===tx.hash&&row.submittedHash===rc.transactionHash&&
    !seenTx.has(row.submittedHash)&&!seenBlock.has(b.hash)&&
    Array.isArray(b.transactions)&&b.transactions.length===1&&b.transactions[0]===row.submittedHash&&
    tx.transactionIndex==='0x0'&&rc.transactionIndex==='0x0'&&
    quantity(b.number)&&quantity(b.timestamp)&&tx.blockNumber===b.number&&rc.blockNumber===b.number);
   need(!prev||(b.parentHash===prev.hash&&BigInt(b.number)===BigInt(prev.number)+1n&&BigInt(b.timestamp)>BigInt(prev.timestamp)));
   const n=next.get(sender)??0n;
   need(quantity(tx.nonce)&&quantity(e.nonce)&&BigInt(tx.nonce)===n&&BigInt(e.nonce)===n&&
    tx.value==='0x0'&&e.value==='0x0'&&quantity(tx.gas)&&quantity(e.gas)&&quantity(rc.gasUsed)&&
    BigInt(tx.gas)===28000000n&&BigInt(e.gas)===28000000n&&BigInt(rc.gasUsed)>0n&&BigInt(rc.gasUsed)<=BigInt(tx.gas)&&
    typeof tx.input==='string'&&/^0x(?:[0-9a-f]{2})+$/.test(tx.input)&&lower(e.data)===tx.input&&
    hash(row.inputKeccak)&&row.inputBytes===(tx.input.length-2)/2);
   // Reject contradictory claimed digests before hashing duplicate fresh-node inputs.
   const claimed=inputHashes.get(tx.input);
   if(claimed!==undefined&&claimed!==row.inputKeccak)fail('FRESH_RECEIPT_CALLDATA_HASH_MISMATCH');
   inputHashes.set(tx.input,row.inputKeccak);
   next.set(sender,n+1n);seenTx.add(row.submittedHash);seenBlock.add(b.hash);prev=b;total++;
  }
 }
 need(total===72);
 // Recompute Ethereum Keccak over exact input bytes (including creation code).
 // Local per-call deduplication avoids hashing identical reproduction inputs twice.
 for(const [input,claimed] of inputHashes){
  if(keccak256(Buffer.from(input.slice(2),'hex'))!==claimed)fail('FRESH_RECEIPT_CALLDATA_HASH_MISMATCH');
 }
}

export function verifyEvidence(doc,rows,expectedId,pinnedKeys,files){
 const message=evidenceBytes(doc),id=sha(message);
 if(!nonzeroHex(expectedId,32)||id!==expectedId)fail('EXTERNAL_EVIDENCE_MISMATCH');
 const x=Object.freeze(Object.fromEntries(FIELDS.map((k,i)=>[k,JSON.parse(message.toString('ascii').slice(DOMAIN.length+1))[i]])));
 const copies=copyFiles(files);
 for(let i=0;i<copies.length;++i){
  if(sha(copies[i])!==x[HASH_FIELDS[i]])fail('EVIDENCE_FILE_MISMATCH');
  const json=JSON.parse(copies[i].toString('utf8'));
  if(i>=7){if(!Array.isArray(json))fail('INVALID_RECEIPT_EVIDENCE');}
  else if(json.checkout!==x.checkout||json.releaseStatus!==x.releaseStatus)fail('EVIDENCE_SCOPE_MISMATCH');
 }
 const report=JSON.parse(copies[6].toString('utf8')).isolatedBootstrapReceipts;
 const receipts=JSON.parse(copies[7].toString('utf8'));
 if(!report||report.chainId!==31337||report.checkout!==x.checkout||report.releaseStatus!==x.releaseStatus||
    report.receiptsSha256!==x.isolatedReceipts||report.transactionCount!==12||receipts.length!==12)
  fail('RECEIPT_REPORT_MISMATCH');
 const labels=['safe-singleton','witness-factory','epoch-verifier','bootstrap-factory','atomic-bootstrap',
  'V4ModularStakeFactoryLocal','V4ModularDistributionFactoryLocal','V4ModularGovernanceFactoryLocal',
  'V4ModularBurnAwareLegacyFactoryLocal','staged-provenance-factory','staged-token-construction','safe-genesis-binding'];
 for(let i=0;i<receipts.length;i++){
  const r=receipts[i];
  if(r.label!==labels[i]||r.receipt?.status!=='0x1'||r.submittedHash!==r.receipt.transactionHash||
     r.submittedHash!==r.transaction?.hash||r.receipt.blockHash!==r.block?.hash||
     r.transaction.blockHash!==r.block.hash||!r.block.transactions.includes(r.submittedHash)||
     (i>0&&r.block.parentHash!==receipts[i-1].block.hash))fail('INVALID_RECEIPT_EVIDENCE');
 }

 // The local binding receipt must include all five exact ancillary snapshots.
 // This verifies package consistency, not independent on-chain finality.
 const roles=['registry','principal','milestone','dao','attestation'];
 const exactRoles=o=>o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===roles.length&&roles.every(role=>Object.hasOwn(o,role));
 function verifyAncillaryRuntime(ancillary,last){
  if(!ancillary||ancillary.initialStateVerified!==true||
   ancillary.observationBlock!==last.receipt.blockNumber||
   !exactRoles(ancillary.addresses)||!exactRoles(ancillary.runtimeKeccak))
   fail('ANCILLARY_RECEIPT_MISMATCH');
  const addresses=roles.map(role=>ancillary.addresses[role]);
  if(new Set(addresses).size!==roles.length)fail('ANCILLARY_RECEIPT_MISMATCH');
  for(const role of roles){
   const address=ancillary.addresses[role],hash=ancillary.runtimeKeccak[role];
   if(typeof address!=='string'||!/^0x[0-9a-f]{40}$/.test(address)||
    BigInt(address)<=65535n||typeof hash!=='string'||!/^0x[0-9a-f]{64}$/.test(hash)||
    !last.runtimeSnapshots||!Object.hasOwn(last.runtimeSnapshots,address)||
    typeof last.runtimeSnapshots[address]!=='string'||!/^0x(?:[0-9a-f]{2})+$/.test(last.runtimeSnapshots[address]))
    fail('ANCILLARY_RECEIPT_MISMATCH');
   if(keccak256(Buffer.from(last.runtimeSnapshots[address].slice(2),'hex'))!==hash)
    fail('ANCILLARY_RUNTIME_HASH_MISMATCH');
  }
 }
 const ancillary=report.composition?.ancillary;
 verifyAncillaryRuntime(ancillary,receipts[11]);
 // Each fresh-node run is signed as a separate raw artifact. Compare
 // execution semantics rather than requiring identical block hashes.
 const repeat=JSON.parse(copies[8].toString('utf8')), reproduction=report.reproduction;
 if(!reproduction||reproduction.freshNodeRuns!==2||reproduction.transactionCount!==12||
    reproduction.receiptsSha256!==x.reproducedReceipts||repeat.length!==12||
    reproduction.exactExecutionMatch!==true||reproduction.blockHashEqualityRequired!==false)
  fail('REPRODUCTION_REPORT_MISMATCH');
 for(let i=0;i<repeat.length;i++){
  const r=repeat[i];
  if(r.label!==labels[i]||r.receipt?.status!=='0x1'||r.submittedHash!==r.receipt.transactionHash||
     r.submittedHash!==r.transaction?.hash||r.receipt.blockHash!==r.block?.hash||
     r.transaction.blockHash!==r.block.hash||!r.block.transactions.includes(r.submittedHash)||
     (i>0&&r.block.parentHash!==repeat[i-1].block.hash))fail('INVALID_REPRODUCED_RECEIPT');
 }
 verifyAncillaryRuntime(ancillary,repeat[11]);
 const project=rows=>rows.map(r=>({label:r.label,inputKeccak:r.inputKeccak,inputBytes:r.inputBytes,
  sender:r.transaction.from.toLowerCase(),destination:(r.transaction.to||'').toLowerCase(),
  nonce:r.transaction.nonce,value:r.transaction.value,input:r.transaction.input.toLowerCase(),
  gasLimit:r.transaction.gas,gasUsed:r.receipt.gasUsed,status:r.receipt.status,
  created:(r.receipt.contractAddress||'').toLowerCase(),blockNumber:r.block.number,timestamp:r.block.timestamp,
  runtimeSnapshots:r.runtimeSnapshots||{}}));
 const canonical=value=>Array.isArray(value)?value.map(canonical):
  value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
 const firstProjection=JSON.stringify(canonical(project(receipts)));
 const secondProjection=JSON.stringify(canonical(project(repeat)));
 if(firstProjection!==secondProjection||sha(Buffer.from(firstProjection,'utf8'))!==reproduction.executionProjectionSha256)
  fail('REPRODUCTION_EXECUTION_MISMATCH');
 const negative=JSON.parse(copies[9].toString('utf8')), neg=report.negativeExecution;
 const deniedLabels=['reject-missing-bootstrap-signature','reject-swapped-bootstrap-signatures',
  'reject-two-owner-binding','reject-wrong-record-binding'];
 const negativeLabels=[...labels.slice(0,4),...deniedLabels.slice(0,2),...labels.slice(4,11),
  ...deniedLabels.slice(2),labels[11]];
 if(!neg||neg.transactionCount!==16||neg.failedCount!==4||neg.successfulCount!==12||
    neg.receiptsSha256!==x.negativeReceipts||negative.length!==16||
    neg.rollbackVerified!==true||neg.recoveryVerified!==true||
    JSON.stringify(neg.failedLabels)!==JSON.stringify(deniedLabels))
  fail('NEGATIVE_RECEIPT_REPORT_MISMATCH');
 for(let i=0;i<negative.length;i++){
  const r=negative[i],denied=deniedLabels.includes(negativeLabels[i]);
  if(r.label!==negativeLabels[i]||r.receipt?.status!==(denied?'0x0':'0x1')||
    r.submittedHash!==r.receipt.transactionHash||r.submittedHash!==r.transaction?.hash||
    r.receipt.blockHash!==r.block?.hash||r.transaction.blockHash!==r.block.hash||
    !r.block.transactions.includes(r.submittedHash)||
    (i>0&&r.block.parentHash!==negative[i-1].block.hash))fail('INVALID_NEGATIVE_RECEIPT');
  if(denied){
   const rollback=r.rollback;
   if(!rollback||rollback.beforeBlock!==negative[i-1].block.number||
    rollback.afterBlock!==r.block.number||!rollback.before||!rollback.after||
    JSON.stringify(canonical(rollback.before))!==JSON.stringify(canonical(rollback.after))||
    r.receipt.contractAddress!==null||r.receipt.logs.length!==0)
    fail('ROLLBACK_EVIDENCE_MISMATCH');
   const s=rollback.before,zeroWord='0x'+'0'.repeat(64);
   if(i<6){
    if(s.wallet!==zeroWord||s.guard!==zeroWord||s.record!==zeroWord||
      !s.predictedCode||Object.keys(s.predictedCode).length!==4||Object.values(s.predictedCode).some(code=>code!=='0x'))
     fail('ROLLBACK_EVIDENCE_MISMATCH');
   }else{
    if(s.safeNonce!==zeroWord||s.token!==zeroWord||s.registryHash!==zeroWord||s.registryRevert!=='0x35be3ac8'||s.burnEnabled!==zeroWord||
      s.active!==zeroWord||!s.ancillaryCode||Object.keys(s.ancillaryCode).length!==5||
      Object.values(s.ancillaryCode).some(code=>code!=='0x')||!Array.isArray(s.balances)||s.balances.length!==12)
     fail('ROLLBACK_EVIDENCE_MISMATCH');
   }
  }
 }
 if(neg.recoveredComposition?.token!==report.composition.token||
    neg.recoveredComposition?.ancillary?.initialStateVerified!==true||
    neg.recoveredComposition?.bindingBlock!==negative[15].block.number)
  fail('RECOVERY_EVIDENCE_MISMATCH');
 verifyAncillaryRuntime(neg.recoveredComposition.ancillary,negative[15]);
 // No caller-selected or self-asserted public network limits are accepted.
 const operations=receipts.map((r,i)=>{
  const values=[r,repeat[i]].map(x=>{
   const raw=x.receipt.gasUsed;
   if(typeof raw!=='string'||!/^0x[0-9a-f]+$/.test(raw))fail('GAS_SENSITIVITY_MISMATCH');
   const n=BigInt(raw);
   if(n<=0n||n>28000000n)fail('GAS_SENSITIVITY_MISMATCH');
   return Number(n);
  });
  const measured=Math.max(...values);
  return {label:r.label,localGasUsed:measured,illustrativeTenPercentTarget:Math.ceil(measured*110/100)};
 });
 const scenarios=[16777216,20000000,30000000].map(cap=>({hypotheticalCap:cap,
  exceedsMeasuredGas:operations.filter(r=>r.localGasUsed>cap).map(r=>r.label),
  exceedsIllustrativeTarget:operations.filter(r=>r.illustrativeTenPercentTarget>cap).map(r=>r.label)}));
 const sensitivity={scope:'HYPOTHETICAL_LOCAL_GAS_SENSITIVITY_ONLY',baseMainnet:'UNVERIFIED_NO_GO',
  baseSepolia:'UNVERIFIED_NO_GO',authorization:false,marginPercent:10,operations,scenarios,
  limitations:'gasUsed is not a safe gas limit; no current chain rules, fee, fork or public receipt evidence'};
 if(JSON.stringify(canonical(report.gasSensitivity))!==JSON.stringify(canonical(sensitivity)))
  fail('GAS_SENSITIVITY_MISMATCH');
 // Compile-only screen: authenticate arithmetic and observed baseline sizes.
 // Alternate bytecode is never admitted by this verifier.
 const screen=JSON.parse(copies[6].toString('utf8')).constructionCompilerScreen;
 const invalid=()=>fail('CONSTRUCTION_COMPILER_SCREEN_MISMATCH');
 const typePlan=[['token',[]],['stakeRewards',[0]],['distribution',[1,2,8]],
  ['closed',[3,4]],['governance',[5,6]],['vesting',[7,9]],['legacyReserve',[10]]];
 const measured=Number(BigInt(receipts[10].receipt.gasUsed));
 if(!screen||screen.schema!=='climb-v4-local-construction-compiler-screen-v1'||
    screen.scope!=='COMPILE_ONLY_NO_SECURITY_EQUIVALENCE_OR_PUBLIC_CHAIN_QUALIFICATION'||
    screen.authorization!==false||screen.compiler!=='0.8.19'||screen.evm!=='london'||
    screen.hypotheticalCap!==16777216||screen.marginPercent!==10||
    screen.measuredConstructionGas!==measured||
    screen.requiredGasReductionWithoutMargin!==Math.max(0,measured-16777216)||
    screen.requiredGasReductionWithIllustrativeMargin!==Math.max(0,measured-Math.floor(16777216*100/110))||
    !Array.isArray(screen.variants)||screen.variants.length!==2)invalid();
 const validIdentity=r=>r&&Number.isSafeInteger(r.runtimeBytes)&&r.runtimeBytes>0&&r.runtimeBytes<=24576&&
  Number.isSafeInteger(r.creationBytes)&&r.creationBytes>0&&
  nonzeroHex(r.runtimeTemplateSha256,32)&&nonzeroHex(r.creationSha256,32);
 const validateProfile=(p,runs)=>{
  if(!p||p.optimizerRuns!==runs||!Array.isArray(p.types)||p.types.length!==7||
     !Array.isArray(p.factories)||p.factories.length!==4||!p.factories.every(validIdentity))invalid();
  let bytes=0;
  for(let i=0;i<typePlan.length;i++){
   const r=p.types[i],[role,ids]=typePlan[i];
   if(!validIdentity(r)||r.role!==role||JSON.stringify(r.reserveIds)!==JSON.stringify(ids)||
      r.instances!==(ids.length||1))invalid();
   bytes+=r.runtimeBytes*r.instances;
  }
  if(p.deployedRuntimeBytes!==bytes||p.codeDepositGasComponent!==bytes*200)invalid();
 };
 validateProfile(screen.baseline,200);
 const baseline=screen.baseline;
 for(const r of baseline.types){
  const addresses=r.reserveIds.length?r.reserveIds.map(i=>report.composition.reserveAddresses[i]):[report.composition.token];
  for(const addr of addresses){
   const code=receipts[10].runtimeSnapshots[addr];
   if(typeof code!=='string'||!/^0x(?:[0-9a-f]{2})+$/.test(code)||(code.length-2)/2!==r.runtimeBytes)invalid();
  }
 }
 if(baseline.codeDepositGasComponent>measured)invalid();
 for(let i=0;i<2;i++){
  const v=screen.variants[i];validateProfile(v,[1,50][i]);
  const delta=baseline.codeDepositGasComponent-v.codeDepositGasComponent;
  const changed=v.factories.filter((r,j)=>r.runtimeTemplateSha256!==baseline.factories[j].runtimeTemplateSha256).length;
  if(v.deploymentAuthorized!==false||v.staticCodeDepositGasDelta!==delta||
     v.factoryTemplatesChanged!==changed||v.illustrativeResidualIfAllOtherGasUnchanged!==measured-delta)invalid();
 }
 const split=JSON.parse(copies[10].toString('utf8'));
 const splitReport=JSON.parse(copies[6].toString('utf8')).splitProvenanceExperiment;
 const splitLabels=[...labels.slice(0,9),'split-provenance-factory','split-token-construction',
  'reject-split-wrong-plan','split-provenance-finalize','reject-split-construction-replay',
  'reject-split-finalization-replay','reject-split-canonical-admission'];
 const splitDenied=new Set([11,13,14,15]);
 const invalidSplit=()=>fail('SPLIT_PROVENANCE_EVIDENCE_MISMATCH');
 if(!splitReport||splitReport.schema!=='climb-v4-local-split-provenance-experiment-v1'||
    splitReport.scope!=='LOCAL_EXPERIMENT_CANONICAL_ADMISSION_DENIED'||splitReport.authorization!==false||
    splitReport.receiptsSha256!==x.splitProvenanceReceipts||splitReport.transactionCount!==16||
    splitReport.expectedReverts!==4||split.length!==16||!nonzeroHex(splitReport.sourceSha256,32)||
    splitReport.sameTokenReserveRuntimeAndAllocation!==true||splitReport.canonicalAdmissionRejected!==true||
    splitReport.allTransfersRemainGated!==true||splitReport.tokenRuntime!==report.composition.tokenRuntime||
    splitReport.tokenManifest!==report.composition.manifest||
    !/^0x[0-9a-f]{64}$/.test(splitReport.stageRuntimeKeccak)||
    splitReport.stageRuntimeKeccak==='0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199')invalidSplit();
 for(let i=0;i<split.length;i++){
  const r=split[i],denied=splitDenied.has(i);
  if(r.label!==splitLabels[i]||r.receipt?.status!==(denied?'0x0':'0x1')||
    r.submittedHash!==r.receipt.transactionHash||r.submittedHash!==r.transaction?.hash||
    r.receipt.blockHash!==r.block?.hash||r.transaction.blockHash!==r.block.hash||
    !r.block.transactions.includes(r.submittedHash)||(i>0&&r.block.parentHash!==split[i-1].block.hash)||
    (denied&&(r.receipt.contractAddress!==null||r.receipt.logs.length!==0)))invalidSplit();
 }
 for(const address of [report.composition.token,...report.composition.reserveAddresses]){
  const original=receipts[10].runtimeSnapshots[address];
  if(!original||split[10].runtimeSnapshots?.[address]!==original||
    split[15].runtimeSnapshots?.[address]!==original)invalidSplit();
 }
 const splitGas=Number(BigInt(split[10].receipt.gasUsed)),finalizeGas=Number(BigInt(split[12].receipt.gasUsed));
 if(!Number.isSafeInteger(splitGas)||splitGas<=0||!Number.isSafeInteger(finalizeGas)||finalizeGas<=0||
    splitReport.baselineConstructionGas!==measured||splitReport.splitConstructionGas!==splitGas||
    splitReport.splitFinalizeGas!==finalizeGas||splitReport.constructionGasReduction!==measured-splitGas||
    splitReport.combinedGas!==splitGas+finalizeGas||splitReport.hypotheticalCap!==16777216||
    splitReport.illustrativeMarginTarget!==15252014||
    splitReport.constructionBelowHypotheticalCap!==(splitGas<=16777216)||
    splitReport.constructionBelowIllustrativeTarget!==(splitGas<=15252014))invalidSplit();
 const governance=JSON.parse(copies[6].toString('utf8')).governanceSpecializationScreen;
 const invalidGovernance=()=>fail('GOVERNANCE_SPECIALIZATION_SCREEN_MISMATCH');
 if(!governance||governance.schema!=='climb-v4-local-governance-specialization-screen-v1'||
    governance.scope!=='COMPILE_ONLY_NO_PIN_CHANGE_OR_BEHAVIORAL_EQUIVALENCE'||
    governance.authorization!==false||governance.optimizerRuns!==200||
    !Array.isArray(governance.variants)||governance.variants.length!==2)invalidGovernance();
 const oldBytes=baseline.types.find(r=>r.role==='governance').runtimeBytes*2;
 let newBytes=0;
 for(let i=0;i<2;i++){
  const v=governance.variants[i];
  if(!validIdentity(v)||v.pool!==5+i||v.contract!=='V4GovernancePool'+(5+i)+'SizeExperiment'||
     v.abiSurfaceEqual!==true||v.deploymentAuthorized!==false||!nonzeroHex(v.sourceSha256,32))invalidGovernance();
  newBytes+=v.runtimeBytes;
 }
 const savings=200*(oldBytes-newBytes);
 if(governance.baselineCombinedRuntimeBytes!==oldBytes||governance.candidateCombinedRuntimeBytes!==newBytes||
    governance.staticCodeDepositGasDelta!==savings||
    governance.illustrativeResidualIfAllOtherGasUnchanged!==measured-savings||
    governance.requiredGasReductionWithIllustrativeMargin!==screen.requiredGasReductionWithIllustrativeMargin)invalidGovernance();
 const combined=JSON.parse(copies[11].toString('utf8'));
 const c=JSON.parse(copies[6].toString('utf8')).combinedGovernanceExperiment;
 const invalidCombined=()=>fail('COMBINED_GOVERNANCE_EVIDENCE_MISMATCH');
 const isHash=v=>typeof v==='string'&&/^0x[0-9a-f]{64}$/.test(v);
 const codeHash=v=>typeof v==='string'&&/^0x(?:[0-9a-f]{2})+$/.test(v)?sha(Buffer.from(v.slice(2),'hex')):null;
 if(!c||c.schema!=='climb-v4-local-combined-governance-experiment-v1'||
    c.scope!=='LOCAL_EXPERIMENT_CANONICAL_ADMISSION_DENIED'||c.authorization!==false||c.checkout!==x.checkout||
    c.receiptsSha256!==x.combinedGovernanceReceipts||c.transactionCount!==16||c.expectedReverts!==4||combined.length!==16||
    c.readOnlyFrozenAdmissionProbe?.positive!==1||c.readOnlyFrozenAdmissionProbe?.negative!==4||
    c.readOnlyFrozenAdmissionProbe?.authorization!==false||c.readOnlyFrozenAdmissionProbe?.stateUnchanged!==true||
    c.readOnlySuccessorConsentProbe?.positive!==1||c.readOnlySuccessorConsentProbe?.negative!==8||
    c.readOnlySuccessorConsentProbe?.requiredOwners!==5||c.readOnlySuccessorConsentProbe?.authorization!==false||
    c.readOnlySuccessorConsentProbe?.stateUnchanged!==true||
    c.readOnlySuccessorVerifierProbe?.positive!==1||c.readOnlySuccessorVerifierProbe?.negative!==5||
    c.readOnlySuccessorVerifierProbe?.authorization!==false||c.readOnlySuccessorVerifierProbe?.stateUnchanged!==true||
    !nonzeroHex(c.tokenSourceSha256,32)||!nonzeroHex(c.stageSourceSha256,32)||
    c.sameAllocation!==true||c.onlyGovernanceReserveRuntimeChanges!==true||c.canonicalAdmissionRejected!==true||
    c.allTransfersRemainGated!==true||!isHash(c.stageRuntimeKeccak)||!isHash(c.tokenRuntime)||!isHash(c.tokenManifest)||
    !isHash(c.splitRecord)||!isHash(c.alternateFactoryRuntimeKeccak)||
    c.stageRuntimeKeccak===splitReport.stageRuntimeKeccak||c.tokenRuntime===report.composition.tokenRuntime||
    c.tokenManifest===report.composition.manifest||
    c.alternateFactoryRuntimeKeccak==='0xab0ca4dc0a836c3add84c0da378e76278b894a4a500e529d81db649a39fe0459'||
    c.tokenAddress!==report.composition.token||JSON.stringify(c.reserveAddresses)!==JSON.stringify(report.composition.reserveAddresses)||
    !Array.isArray(c.reserveRuntimeKeccak)||c.reserveRuntimeKeccak.length!==11||!c.reserveRuntimeKeccak.every(isHash))invalidCombined();
 const combinedLabels=[...splitLabels];combinedLabels[7]='V4SpecializedGovernanceFactoryExperiment';
 for(let i=0;i<combined.length;i++){
  const r=combined[i],denied=splitDenied.has(i);
  if(r.label!==combinedLabels[i]||r.receipt?.status!==(denied?'0x0':'0x1')||
    r.submittedHash!==r.receipt.transactionHash||r.submittedHash!==r.transaction?.hash||
    r.receipt.blockHash!==r.block?.hash||r.transaction.blockHash!==r.block.hash||
    !r.block.transactions.includes(r.submittedHash)||(i>0&&r.block.parentHash!==combined[i-1].block.hash)||
    (denied&&(r.receipt.contractAddress!==null||r.receipt.logs.length!==0)))invalidCombined();
 }
 if(c.stageAddress!==combined[9].receipt.contractAddress?.toLowerCase()||
    c.alternateFactoryAddress!==combined[7].receipt.contractAddress?.toLowerCase()||
    c.stageAddress!==combined[10].transaction.to?.toLowerCase()||
    c.stageAddress!==combined[12].transaction.to?.toLowerCase())invalidCombined();
 const factoryCode=combined[7].runtimeSnapshots?.[c.alternateFactoryAddress];
 if(!nonzeroHex(c.alternateFactoryRuntimeSha256,32)||codeHash(factoryCode)!==c.alternateFactoryRuntimeSha256||
    (factoryCode.length-2)/2>24576||keccak256(Buffer.from(factoryCode.slice(2),'hex'))!==c.alternateFactoryRuntimeKeccak)invalidCombined();
 const candidateAddresses=[c.stageAddress,c.tokenAddress,...c.reserveAddresses];
 if(new Set(candidateAddresses).size!==13||!c.runtimeSha256||
    Object.keys(c.runtimeSha256).length!==13)invalidCombined();
 for(const address of candidateAddresses){
  const code=combined[10].runtimeSnapshots?.[address];
  if(!nonzeroHex(c.runtimeSha256[address],32)||codeHash(code)!==c.runtimeSha256[address]||
     combined[15].runtimeSnapshots?.[address]!==code)invalidCombined();
  const expectedKeccak=address===c.stageAddress?c.stageRuntimeKeccak:address===c.tokenAddress?c.tokenRuntime:c.reserveRuntimeKeccak[c.reserveAddresses.indexOf(address)];
  if(keccak256(Buffer.from(code.slice(2),'hex'))!==expectedKeccak)invalidCombined();
  if(address===c.stageAddress)continue;
  const original=receipts[10].runtimeSnapshots[address];
  const reserveId=c.reserveAddresses.indexOf(address);
  const shouldChange=address===c.tokenAddress||reserveId===5||reserveId===6;
  if(!original||(code!==original)!==shouldChange)invalidCombined();
 }
 const cg=Number(BigInt(combined[10].receipt.gasUsed)),fg=Number(BigInt(combined[12].receipt.gasUsed));
 if(!Number.isSafeInteger(cg)||cg<=0||!Number.isSafeInteger(fg)||fg<=0||
    c.baselineConstructionGas!==measured||c.splitConstructionGas!==cg||c.splitFinalizeGas!==fg||
    c.constructionGasReduction!==measured-cg||c.combinedGas!==cg+fg||
    c.hypotheticalCap!==16777216||c.illustrativeMarginTarget!==15252014||
    c.constructionBelowHypotheticalCap!==(cg<=16777216)||
    c.constructionBelowIllustrativeTarget!==(cg<=15252014))invalidCombined();
 const keys=snapshotArray(pinnedKeys,3,3,k=>{
  if(!nonzeroHex(k,32))fail('INVALID_REVIEW_KEY');
  strictEd25519Key(Buffer.from(k,'hex'));return k;
 });
 if(new Set(keys).size!==3)fail('DUPLICATE_REVIEW_KEY');
 const sigs=snapshotArray(rows,3,3,row=>{
  const r=snapshotStrings(row,['key','signature']);
  if(!nonzeroHex(r.key,32)||!nonzeroHex(r.signature,64))fail('INVALID_REVIEW_SIGNATURE');
  strictEd25519Signature(Buffer.from(r.signature,'hex'));return r;
 });
 const seen=new Set();
 for(const r of sigs){
  if(!keys.includes(r.key)||seen.has(r.key))fail('UNTRUSTED_OR_DUPLICATE_REVIEWER');
  const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(r.key,'hex')]),format:'der',type:'spki'});
  if(!verify(null,message,key,Buffer.from(r.signature,'hex')))fail('INVALID_REVIEW_SIGNATURE');
  seen.add(r.key);
 }
 verifyFreshReceiptIdentities([receipts,repeat,negative,split,combined]);
 return Object.freeze({schema:'climb-v4-local-successor-signed-evidence-result-v6',evidenceId:id,
  authorization:false,status:'LOCAL_AUTHENTICATED_EVIDENCE_ONLY_NO_GO',
  observationScope:x.observationScope,reviewers:Object.freeze([...seen].sort()),fileCount:FILES.length});
}
