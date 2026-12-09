// Separate companion to V6: authenticates synthetic compact execution, never release authority.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {snapshotStrings,snapshotArray,strictEd25519Key,strictEd25519Signature} from './legacy_strict_input.mjs';
import {keccak256} from './local_evidence_keccak.mjs';
import {verifyPolicyEvidence} from './successor_compact_policy_evidence.mjs';
export const FILES=Object.freeze(['compact-bootstrap-execution.json','compact-bootstrap-receipts.json','compact-genesis-receipts.json','compact-binding-receipts.json','compact-holder-receipts.json','compact-rotation-execution.json','compact-rotation-receipts.json','compact-governance-execution.json','compact-governance-receipts.json','compact-staking-execution.json','compact-staking-receipts.json','compact-vesting-execution.json','compact-vesting-receipts.json']);
const FIELDS=['schema','checkout','chainId','releaseStatus','report','bootstrap','genesis','binding','holder','rotationReport','rotationReceipts','governanceReport','governanceReceipts','stakingReport','stakingReceipts','vestingReport','vestingReceipts'];
const DOMAIN='CLIMB_V4_LOCAL_COMPACT_EXECUTION_EVIDENCE_V3';
const sha=x=>createHash('sha256').update(x).digest('hex');
const hex=(x,n)=>typeof x==='string'&&x.length===n*2&&/^[0-9a-f]+$/.test(x)&&!/^0+$/.test(x);
const addr=x=>typeof x==='string'&&/^0x[0-9a-f]{40}$/.test(x)&&BigInt(x)>65535n;
const word=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const need=(ok,why='COMPACT_SEMANTIC_MISMATCH')=>{if(!ok)throw new Error(why);};
const codeHash=x=>{need(typeof x==='string'&&/^0x(?:[0-9a-f]{2})+$/.test(x));return keccak256(Buffer.from(x.slice(2),'hex'));};
const selector=s=>codeHash('0x'+Buffer.from(s,'ascii').toString('hex')).slice(0,10);
const call=(sig,...args)=>selector(sig)+args.map(v=>word(BigInt(v)).slice(2)).join('');
const lower=v=>typeof v==='string'?v.toLowerCase():v;
const copy=files=>snapshotArray(files,13,13,b=>{need(Buffer.isBuffer(b)&&b.length>0&&b.length<=8_000_000,'INVALID_FILE');return Buffer.from(b);});
function snapshot(doc){
 const x=snapshotStrings(doc,FIELDS);
 need(x.schema==='climb-v4-local-compact-signed-evidence-v3'&&hex(x.checkout,20)&&x.chainId==='31337'&&x.releaseStatus==='TESTNET_NO_GO_MAINNET_NO_GO'&&FIELDS.slice(4).every(k=>hex(x[k],32)),'INVALID_LOCAL_DOMAIN');
 return x;
}
export function evidenceBytes(doc){const x=snapshot(doc);return Buffer.from(DOMAIN+'\0'+JSON.stringify(FIELDS.map(k=>x[k])),'ascii');}
export function evidenceId(doc){return sha(evidenceBytes(doc));}
export function makeEvidence(checkout,files){const c=copy(files);return snapshot({schema:'climb-v4-local-compact-signed-evidence-v3',checkout,chainId:'31337',releaseStatus:'TESTNET_NO_GO_MAINNET_NO_GO',...Object.fromEntries(FIELDS.slice(4).map((k,i)=>[k,sha(c[i])]))});}
const labels=[
 ['compact-safe-singleton','compact-witness-factory','compact-epoch-verifier','compact-stage-verifier','compact-bootstrap-factory','reject-compact-missing-owner','reject-compact-swapped-owners','reject-compact-altered-initcode','compact-atomic-bootstrap','reject-compact-bootstrap-replay'],
 ['compact-genesis-V4ModularStakeFactoryLocal','compact-genesis-V4ModularDistributionFactoryLocal','compact-genesis-V4SpecializedGovernanceFactoryExperiment','compact-genesis-V4ModularBurnAwareLegacyFactoryLocal','compact-genesis-stage','compact-genesis-construction','reject-compact-genesis-wrong-finalization','compact-genesis-finalization','reject-compact-genesis-deploy-replay','reject-compact-genesis-finalize-replay'],
 ['reject-compact-binding-two-safe-signers','reject-compact-binding-missing-consent','reject-compact-binding-swapped-consent','reject-compact-binding-wrong-record','reject-compact-binding-wrong-epoch','reject-compact-binding-wrong-nonce','reject-compact-binding-wrong-marketing','reject-compact-binding-trailing-calldata','reject-compact-binding-direct-call','reject-compact-binding-late-witness-pin','compact-unanimous-genesis-binding','reject-compact-binding-replay'],
 ['reject-compact-holder-unapproved-spend','compact-holder-transfer','compact-holder-approve','compact-holder-transfer-from','compact-holder-burn','reject-compact-holder-overdraw','reject-compact-holder-zero-burn','reject-compact-holder-enable-replay']];
const allocations=[106666666560000,71111111040000,53333333280000,35555555520000,177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
const roles=['registry','principal','milestone','dao','attestation'];
function semantic(x,c){
 const [b,br,gr,ar,hr,rotation,rr]=c.map(v=>JSON.parse(v.toString('utf8')));
 const g=b.genesisExecution,a=b.bindingExecution,h=b.holderExecution;
 const reports=[b,g,a,h],groups=[br,gr,ar,hr];
 const scopes=['LOCAL_SYNTHETIC_BOOTSTRAP_ONLY_NO_TOKEN_BINDING','LOCAL_SYNTHETIC_CONSTRUCTION_AND_FINALIZATION_ONLY','LOCAL_SYNTHETIC_BINDING_AND_READ_ONLY_MOVEMENT_CHECKS','LOCAL_SYNTHETIC_HOLDER_MOVEMENT_ONLY'];
 const schemas=['bootstrap','genesis','binding','holder'].map(s=>'climb-v4-local-compact-'+s+'-execution-v1');
 let prev=null;let failures=0;
 for(let j=0;j<4;j++){
  const r=reports[j],rows=groups[j];
  need(r?.schema===schemas[j]&&r.scope===scopes[j]&&r.authorization===false&&r.releaseStatus===x.releaseStatus&&r.receiptsSha256===x[FIELDS[5+j]]&&r.transactionCount===labels[j].length&&r.expectedReverts===[4,3,11,4][j]);
  need(Array.isArray(rows)&&rows.length===labels[j].length);
  for(let i=0;i<rows.length;i++){
   const t=rows[i],rejected=labels[j][i].startsWith('reject-'),tx=t.transaction,rc=t.receipt,block=t.block;
   need(t.label===labels[j][i]&&rc.status===(rejected?'0x0':'0x1')&&t.submittedHash===rc.transactionHash&&t.submittedHash===tx.hash&&rc.blockHash===block.hash&&tx.blockHash===block.hash&&rc.blockNumber===block.number&&tx.blockNumber===block.number&&block.transactions.includes(t.submittedHash));
   need(!prev||(block.parentHash===prev.hash&&BigInt(block.number)===BigInt(prev.number)+1n));
   need(t.inputKeccak===codeHash(tx.input)&&t.inputBytes===(tx.input.length-2)/2&&BigInt(rc.gasUsed)>0n&&BigInt(rc.gasUsed)<=BigInt(tx.gas)&&BigInt(tx.gas)===28000000n);
   const e=t.expectedTransaction;
   need(e&&lower(tx.from)===lower(e.from)&&lower(tx.to??null)===lower(e.to??null)&&
    lower(tx.input)===lower(e.data)&&BigInt(tx.nonce)===BigInt(e.nonce)&&BigInt(tx.value)===0n&&BigInt(e.value)===0n&&BigInt(tx.gas)===BigInt(e.gas));
   if(rejected){failures++;need(rc.contractAddress===null&&rc.logs.length===0);}
   if(rejected&&(j===0&&i<9||j===2)){need(t.rollback&&equal(t.rollback.before,t.rollback.after));}
   if(j===3){need(t.holderState?.before&&t.holderState?.after&&(!rejected||equal(t.holderState.before,t.holderState.after)));}
   prev=block;
  }
 }
 need(b.checkout===x.checkout&&failures===22&&b.ownerCount===5&&b.threshold===3&&b.safeNonce===0&&b.tokenUnbound===true);
 need(addr(b.guard)&&addr(b.wallet)&&addr(g.token)&&addr(g.stage)&&new Set([b.guard,b.wallet,g.token,g.stage,...g.reserveAddresses]).size===15);
 // Independently anchor the phase destinations and exact fixed holder calldata.
 const deployer=lower(br[0].transaction.from),relayer=lower(br[8].transaction.from);
 const marketing='0x0000000000000000000000000000000000100001';
 need(addr(deployer)&&addr(relayer)&&deployer!==relayer&&br[4].receipt.contractAddress?.toLowerCase()===b.factory&&gr[4].receipt.contractAddress?.toLowerCase()===g.stage);
 for(const [rows,count,target] of [[br,5,b.factory],[gr,5,g.stage]]){
  for(let i=0;i<rows.length;i++){
   const t=rows[i].transaction;
   need(lower(t.from)===(i<count?deployer:relayer)&&lower(t.to??null)===(i<count?null:target));
  }
 }
 const exec=selector('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)');
 const bind=selector('bindGenesis((address,bytes32,bytes32,address,uint256,uint256,uint256,uint256),bytes32[15])');
 for(let i=0;i<ar.length;i++){
  const tx=ar[i].transaction;
  need(lower(tx.from)===relayer&&lower(tx.to)===(i===8?b.guard:b.wallet));
  if(i===8){need(tx.input.startsWith(bind));continue;}
  need(tx.input.startsWith(exec)&&tx.input.slice(10,74)===word(BigInt(b.guard)).slice(2));
  const offset=Number(BigInt('0x'+tx.input.slice(138,202)));
  need(offset===320&&tx.input.slice(10+offset*2+64,10+offset*2+72)===bind.slice(2));
 }
 const holderCalls=[call('transferFrom(address,address,uint256)',marketing,deployer,1),
  call('transfer(address,uint256)',relayer,1000),call('approve(address,uint256)',relayer,200),
  call('transferFrom(address,address,uint256)',marketing,deployer,200),call('burn(uint256)',100),
  call('transfer(address,uint256)',deployer,901),call('burn(uint256)',0),call('enableBurn()')];
 for(let i=0;i<hr.length;i++){const tx=hr[i].transaction;need(lower(tx.to)===g.token&&lower(tx.from)===(i===1||i===2?marketing:relayer)&&tx.input===holderCalls[i]);}
 need(b.guardRuntimeBytes===24548&&codeHash(br[8].runtimeSnapshots[b.guard])===b.guardRuntimeKeccak&&b.stageVerifierRuntimeKeccak==='0x6049a875af6b84645ddd409bdc09dfb02b60faae658333704249137bb7870c50');
 need(b.bootstrapReceiptGasUsed===Number(BigInt(br[8].receipt.gasUsed))&&g.constructionGas===Number(BigInt(gr[5].receipt.gasUsed))&&g.finalizationGas===Number(BigInt(gr[7].receipt.gasUsed))&&a.bindingGas===Number(BigInt(ar[10].receipt.gasUsed)));
 need(g.stageRuntimeKeccak==='0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e'&&g.tokenUnbound===true&&g.burnEnabled===false&&g.safeNonce===0&&g.transferLockChecks===6&&equal(g.installedVerifierChecks,{positive:15,negative:4,authorization:false}));
 need(g.reserveAddresses.length===11&&g.reserveRuntimeKeccak.length===11&&g.reserveAddresses.every(addr));
 for(const [address,hash] of [[g.stage,g.stageRuntimeKeccak],[g.token,g.tokenRuntimeKeccak],...g.reserveAddresses.map((r,i)=>[r,g.reserveRuntimeKeccak[i]])]){
  const code=gr[5].runtimeSnapshots[address];need(codeHash(code)===hash&&ar[10].runtimeSnapshots[address]===code);
 }
 need(a.token===g.token&&a.record===g.record&&a.safeNonce===1&&a.burnEnabled===true&&a.legacyReserveInactive===true&&a.lateWitnessPinRollbackVerified===true&&a.holderTransferSimulationPassed===true&&a.holderBurnSimulationPassed===true&&a.bindingBlock===ar[10].block.number);
 need(Object.keys(a.ancillaryAddresses).length===5&&Object.keys(a.ancillaryRuntimeKeccak).length===5&&new Set(Object.values(a.ancillaryAddresses)).size===5);
 for(const role of roles){const address=a.ancillaryAddresses[role];need(addr(address)&&codeHash(ar[10].runtimeSnapshots[address])===a.ancillaryRuntimeKeccak[role]);}
 const fault=ar[9].localFaultInjection,pre=ar[9].rollback.before;
 need(fault?.kind==='APPENDED_UNREACHABLE_BYTE_WITNESS_PIN'&&fault.controllerRevertSelector===codeHash('0x'+Buffer.from('InvalidConfig()').toString('hex')).slice(0,10)&&
  equal(fault.createdBeforeRollback,roles.filter(k=>k!=='attestation').map(k=>a.ancillaryAddresses[k]).sort())&&fault.originalRuntimeKeccak!==fault.alteredRuntimeKeccak&&pre.nonce===word(0)&&pre.burnEnabled===word(0)&&pre.token===word(0)&&Object.keys(pre.children).length===5&&Object.values(pre.children).every(v=>v==='0x'));
 // Re-derive fault evidence from the signed raw call tree, not the summary.
 const raw=ar[9].rawFaultTrace,failedTx=ar[9].transaction,goodTx=ar[10].transaction;
 need(raw&&raw.type==='CALL'&&lower(raw.from)===lower(failedTx.from)&&lower(raw.to)===b.wallet&&
  lower(raw.input)===lower(failedTx.input)&&typeof raw.error==='string'&&raw.error.length>0);
 function flatten(root){
  const pending=[root],frames=[];
  while(pending.length){
   const f=pending.pop();need(f&&typeof f==='object'&&!Array.isArray(f)&&typeof f.type==='string'&&frames.length<4096);
   frames.push(f);const calls=f.calls??[];need(Array.isArray(calls));
   for(let i=calls.length-1;i>=0;i--)pending.push(calls[i]);
  }
  return frames;
 }
 const expectedBind='0x'+goodTx.input.slice(10+320*2+64,10+320*2+64+740*2);
 need(expectedBind.startsWith(bind)&&failedTx.input===goodTx.input);
 const guardFrames=flatten(raw).filter(f=>f.type==='CALL'&&lower(f.to)===b.guard&&lower(f.input)===expectedBind&&
  typeof f.error==='string'&&f.error.length>0&&lower(f.output)===fault.controllerRevertSelector);
 need(guardFrames.length===1&&lower(guardFrames[0].from)===b.wallet);
 const created=flatten(guardFrames[0]).filter(f=>f.type==='CREATE'&&!f.error);
 const verifierAddress=br[3].receipt.contractAddress.toLowerCase();
 const expectedCreates={registry:verifierAddress,principal:verifierAddress,milestone:g.reserveAddresses[5],dao:g.reserveAddresses[6]};
 need(created.length===4);
 for(const [role,parent] of Object.entries(expectedCreates)){
  const matching=created.filter(f=>lower(f.to)===a.ancillaryAddresses[role]&&lower(f.from)===parent);
  need(matching.length===1&&codeHash(lower(matching[0].output))===a.ancillaryRuntimeKeccak[role]);
 }
 const policyCode=br[8].runtimeSnapshots[fault.target];
 need(addr(fault.target)&&codeHash(policyCode)===fault.originalRuntimeKeccak&&
  codeHash(policyCode+'00')===fault.alteredRuntimeKeccak);
 const initial=888888888000000,m=3111111108000;
 const states=[[m,0,0,0,0],[m-1000,1000,0,0,0],[m-1000,1000,0,0,200],[m-1200,1000,200,0,0],[m-1200,900,200,100,0]];
 let last=null;
 for(let i=0;i<hr.length;i++){
  const {before,after}=hr[i].holderState;
  if(last)need(equal(before,last));
  const [v,w,z,burn,allowance]=states[Math.min(i,4)];
  need(equal(after.balances,[v,w,z])&&after.burned===burn&&after.allowance===allowance&&after.supply===initial-burn&&equal(after.reserveBalances,allocations)&&after.reserveBalances.reduce((u,v)=>u+v,0)+v+w+z===after.supply&&after.safeNonce===word(1)&&after.enabled===word(1)&&after.guardToken===word(BigInt(g.token))&&after.legacyActive===word(0)&&after.legacyPaid===word(0));
  last=after;
 }
 need(h.initialSupply===initial&&h.finalSupply===initial-100&&h.burnedBaseUnits===100&&h.reserveBalancesUnchanged===true&&h.syntheticMarketingImpersonation===true&&h.safeNonce===1&&equal(h.finalState,last));
 // Rotation must continue the same fixture after the signed holder phase.
 verifyRotation(x,b,g,h,br,hr,rotation,rr);

}

const rotationLabels=['reject-compact-rotation-marketing','reject-compact-rotation-reviewer',
 'reject-compact-rotation-witness','compact-rotation-nominate','reject-compact-rotation-early',
 'compact-rotation-invalidate','reject-compact-rotation-stale-consent','reject-compact-rotation-wrong-consent',
 'compact-rotation-execute','reject-compact-rotation-former-owner-quorum','reject-compact-rotation-stale-epoch',
 'compact-rotation-fresh-quorum'];
const rawWord=(data,i)=>{const s=data.slice(10+64*i,74+64*i);need(/^[0-9a-f]{64}$/.test(s));return '0x'+s;};
const asAddress=w=>{need(/^0x0{24}[0-9a-f]{40}$/.test(w));return '0x'+w.slice(-40);};
function dynamicBytes(data,index){
 const offset=Number(BigInt(rawWord(data,index)));
 need(Number.isSafeInteger(offset)&&offset>=0&&offset%32===0&&offset*2+74<=data.length);
 const start=10+offset*2,length=Number(BigInt('0x'+data.slice(start,start+64)));
 need(Number.isSafeInteger(length)&&length>=0&&start+64+Math.ceil(length/32)*64<=data.length);
 const end=start+64+length*2,padEnd=start+64+Math.ceil(length/32)*64;
 need(/^0*$/.test(data.slice(end,padEnd)));
 return {offset,length,data:'0x'+data.slice(start+64,end),padEnd};
}
function verifyRotation(x,b,g,h,br,hr,r,rows){
 need(r?.schema==='climb-v4-local-compact-rotation-execution-v1'&&r.scope==='LOCAL_SYNTHETIC_POSTBINDING_ROTATION_ONLY'&&
  r.authorization===false&&r.releaseStatus===x.releaseStatus&&r.receiptsSha256===x.rotationReceipts&&
  r.transactionCount===12&&r.expectedReverts===8&&r.initialEpoch===1&&r.finalEpoch===2&&
  r.initialSafeNonce===1&&r.finalSafeNonce===5&&r.replacementConsentVerified===true&&
  r.reserveBalancesUnchanged===true&&r.legacyReserveInactive===true&&Array.isArray(rows)&&rows.length===12);
 const zero=word(0),empty='0x'+'0'.repeat(320),marketing='0x0000000000000000000000000000000000100001';
 // Anchor initial owner order and excluded roles to the successful bootstrap input.
 const boot=br[8].transaction.input,owners=Array.from({length:5},(_,i)=>asAddress(rawWord(boot,2+i)));
 need(owners.every(addr)&&new Set(owners).size===5);
 const initcode=dynamicBytes(boot,7).data,suffix='0x00000000'+initcode.slice(-896);
 const reviewer=asAddress(rawWord(suffix,2)),witness=asAddress(rawWord(suffix,5));
 const old=[...owners].sort()[0],index=owners.indexOf(old),previous=index===0?'0x'+'0'.repeat(39)+'1':owners[index-1];
 const ownerEncoding=xs=>'0x'+word(32).slice(2)+word(5).slice(2)+xs.map(a=>word(BigInt(a)).slice(2)).join('');
 const initial=r.initialState,holder=h.finalState;
 need(initial&&initial.nonce===1&&initial.epoch===1&&initial.serial===0&&initial.pending===empty&&
  initial.owners===ownerEncoding(owners)&&initial.oldOwner===word(1)&&initial.newOwner===zero&&equal(initial.contexts,[0,0]));
 const fixed={threshold:word(3),active:zero,token:word(BigInt(g.token)),enabled:word(1),supply:holder.supply,
  burned:holder.burned,holderBalances:holder.balances,reserveBalances:holder.reserveBalances,legacyActive:zero,legacyPaid:zero};
 const checkState=s=>need(s&&Object.entries(fixed).every(([k,v])=>equal(s[k],v)));
 checkState(initial);
 const exec=selector('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)');
 const nom='scheduleRotation(uint256,address,address,address,uint256,uint256)',invalidate='invalidateAuthorization(uint256,uint256)';
 const relayer=lower(br[8].transaction.from);
 let last=initial,prev=hr[7].block,replacement,prefix,pending,ready,expiry;
 for(let i=0;i<rows.length;i++){
  const t=rows[i],tx=t.transaction,rc=t.receipt,block=t.block,e=t.expectedTransaction,rejected=rotationLabels[i].startsWith('reject-');
  need(t.label===rotationLabels[i]&&rc.status===(rejected?'0x0':'0x1')&&t.submittedHash===rc.transactionHash&&t.submittedHash===tx.hash&&
   rc.blockHash===block.hash&&tx.blockHash===block.hash&&rc.blockNumber===block.number&&tx.blockNumber===block.number&&
   block.transactions.includes(t.submittedHash)&&block.parentHash===prev.hash&&BigInt(block.number)===BigInt(prev.number)+1n);
  const stamp=Number(BigInt(block.timestamp)),previousTime=Number(BigInt(prev.timestamp));
  need(stamp===(i===5?ready:previousTime+1)&&stamp>previousTime&&stamp<=previousTime+9*86400);
  need(e&&lower(tx.from)===relayer&&lower(e.from)===relayer&&lower(tx.to)===b.wallet&&lower(e.to)===b.wallet&&
   tx.input===e.data&&BigInt(tx.nonce)===BigInt(e.nonce)&&BigInt(tx.value)===0n&&BigInt(e.value)===0n&&
   BigInt(tx.gas)===28000000n&&BigInt(e.gas)===28000000n&&BigInt(rc.gasUsed)>0n&&BigInt(rc.gasUsed)<=BigInt(tx.gas)&&
   t.inputKeccak===codeHash(tx.input)&&t.inputBytes===(tx.input.length-2)/2);
  if(rejected)need(rc.contractAddress===null&&rc.logs.length===0);
  need(tx.input.startsWith(exec)&&[1,3,4,5,6,7,8].every(k=>rawWord(tx.input,k)===zero));
  const swap=[4,6,7,8].includes(i),target=swap?b.wallet:b.guard;
  need(asAddress(rawWord(tx.input,0))===target);
  const data=dynamicBytes(tx.input,2),sigs=dynamicBytes(tx.input,9);
  need(data.offset===320&&sigs.offset===320+32+Math.ceil(data.length/32)*32&&sigs.length===195&&sigs.padEnd===tx.input.length);
  for(let j=0;j<3;j++)need(['1b','1c'].includes(sigs.data.slice(2+130*j+128,2+130*j+130)));
  const {before,after}=t.rotationState;
  need(equal(before,last));checkState(before);checkState(after);
  let expected=before;
  if(i<=3){
   const candidate=i===0?marketing:i===1?reviewer:i===2?witness:asAddress(rawWord(data.data,3));
   need(data.data===call(nom,1,previous,old,candidate,previousTime,previousTime+3600));
   if(i===3){
    replacement=candidate;need(addr(replacement)&&!owners.includes(replacement)&&![marketing,reviewer,witness,b.wallet,b.guard,g.token].includes(replacement));
    prefix=call('swapOwner(address,address,address)',previous,old,replacement)+word(1).slice(2);
    ready=stamp+2*86400;expiry=ready+7*86400;
    pending=codeHash(prefix)+word(BigInt(old)).slice(2)+word(BigInt(replacement)).slice(2)+word(ready).slice(2)+word(expiry).slice(2);
    expected={...before,nonce:2,serial:1,contexts:[1,1],pending};
   }
  }else if(swap){
   need(data.length===261&&data.data.startsWith(prefix));
   const from=Number(BigInt('0x'+data.data.slice(266,330))),until=Number(BigInt('0x'+data.data.slice(330,394)));
   need(until===from+3600&&from===(i===6?ready:previousTime)&&from<=stamp&&stamp<until&&until<=expiry&&
    ['1b','1c'].includes(data.data.slice(-2))&&(i===4?stamp<ready:stamp>=ready));
   if(i===8)expected={...before,nonce:4,epoch:2,pending:empty,owners:ownerEncoding(owners.map(a=>a===old?replacement:a)),oldOwner:zero,newOwner:word(1)};
  }else{
   const epoch=i===5||i===10?1:2;
   need(data.data===call(invalidate,epoch,before.nonce));
   if(i===5||i===11)expected={...before,nonce:before.nonce+1};
  }
  need(equal(after,expected));last=after;prev=block;
 }
 need(equal(r.finalState,last)&&last.nonce===5&&last.epoch===2&&last.pending===empty);
}

// The eight receipt groups form one fresh-node history. Snapshot side branches
// are separately verified and restored, never appended to this nonce ledger.
function verifyLinearReceiptIdentities(c){
 const next=new Map(),seenTx=new Set(),seenBlock=new Set();
 let count=0;
 for(const index of [1,2,3,4,6,8,10,12]){
  const rows=JSON.parse(c[index].toString('utf8'));
  need(Array.isArray(rows));
  for(const row of rows){
   const tx=row.transaction,rc=row.receipt,block=row.block,e=row.expectedTransaction;
   const sender=lower(tx.from);
   need(addr(sender)&&sender===lower(e.from)&&
    /^0x[0-9a-f]{64}$/.test(row.submittedHash)&&/^0x[0-9a-f]{64}$/.test(block.hash)&&
    row.submittedHash===tx.hash&&row.submittedHash===rc.transactionHash&&
    !seenTx.has(row.submittedHash)&&!seenBlock.has(block.hash)&&
    Array.isArray(block.transactions)&&block.transactions.length===1&&block.transactions[0]===row.submittedHash&&
    BigInt(tx.transactionIndex)===0n&&BigInt(rc.transactionIndex)===0n);
   // Fresh fixture accounts begin at zero, including impersonated actors.
   const nonce=next.get(sender)??0n;
   need(BigInt(tx.nonce)===nonce&&BigInt(e.nonce)===nonce);
   next.set(sender,nonce+1n);seenTx.add(row.submittedHash);seenBlock.add(block.hash);count++;
  }
 }
 need(count===107);
}

export function verifyEvidence(doc,rows,expectedId,pinnedKeys,files){
 const x=snapshot(doc),message=evidenceBytes(x),id=sha(message);
 need(hex(expectedId,32)&&id===expectedId,'EXTERNAL_EVIDENCE_MISMATCH');
 const c=copy(files);for(let i=0;i<c.length;i++)need(sha(c[i])===x[FIELDS[i+4]],'EVIDENCE_FILE_MISMATCH');
 const keys=snapshotArray(pinnedKeys,3,3,k=>{need(hex(k,32),'INVALID_REVIEW_KEY');strictEd25519Key(Buffer.from(k,'hex'));return k;});
 need(new Set(keys).size===3,'DUPLICATE_REVIEW_KEY');
 const sigs=snapshotArray(rows,3,3,r=>snapshotStrings(r,['key','signature'])),seen=new Set();
 for(const s of sigs){need(keys.includes(s.key)&&!seen.has(s.key)&&hex(s.signature,64),'INVALID_REVIEW_SIGNATURE');strictEd25519Signature(Buffer.from(s.signature,'hex'));const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(s.key,'hex')]),format:'der',type:'spki'});need(verify(null,message,key,Buffer.from(s.signature,'hex')),'INVALID_REVIEW_SIGNATURE');seen.add(s.key);}
 semantic(x,c);
 verifyPolicyEvidence(x,c,{need,equal,word,codeHash,call,lower,rawWord,asAddress,dynamicBytes});
 verifyLinearReceiptIdentities(c);
 return Object.freeze({evidenceId:id,authorization:false,status:'LOCAL_AUTHENTICATED_COMPACT_EVIDENCE_ONLY_NO_GO',fileCount:13,transactionCount:107,expectedReverts:58});
}
