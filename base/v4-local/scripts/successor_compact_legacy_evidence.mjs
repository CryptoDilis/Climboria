// Separate authenticated synthetic legacy branch; never production migration authority.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {snapshotStrings,snapshotArray,strictEd25519Key,strictEd25519Signature} from './legacy_strict_input.mjs';
import {keccak256} from './local_evidence_keccak.mjs';
import {verifyEvidence as verifyV3} from './successor_compact_signed_evidence.mjs';
const DOMAIN='CLIMB_V4_LOCAL_COMPACT_LEGACY_BRANCH_EVIDENCE_V1';
const FIELDS=['schema','checkout','chainId','releaseStatus','compactV3Id','reportHash','receiptsHash'];
export const FILES=Object.freeze(['compact-legacy-execution.json','compact-legacy-receipts.json']);
const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(v,e='LEGACY_SEMANTIC_MISMATCH')=>{if(!v)throw Error(e);};
const hex=(x,n)=>typeof x==='string'&&x.length===2*n&&/^[0-9a-f]+$/.test(x)&&!/^0+$/.test(x);
const word=x=>'0x'+BigInt(x).toString(16).padStart(64,'0');
const abi=(...xs)=>'0x'+xs.map(x=>word(x).slice(2)).join('');
const hash=x=>{need(typeof x==='string'&&/^0x(?:[0-9a-f]{2})+$/.test(x));return keccak256(Buffer.from(x.slice(2),'hex'));};
const selector=s=>hash('0x'+Buffer.from(s).toString('hex')).slice(0,10);
const call=(s,...xs)=>selector(s)+abi(...xs).slice(2);
const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,canon(x[k])])):x;
const equal=(a,b)=>JSON.stringify(canon(a))===JSON.stringify(canon(b));
const lower=x=>typeof x==='string'?x.toLowerCase():x;
const sum=a=>a.reduce((x,y)=>x+y,0);
const raw=(d,i)=>{const w=d.slice(10+64*i,74+64*i);need(/^[0-9a-f]{64}$/.test(w));return '0x'+w;};
function dynamic(d,i){
 const off=Number(BigInt(raw(d,i)));need(Number.isSafeInteger(off)&&off>=0&&off%32===0&&10+off*2+64<=d.length);
 const p=10+off*2,n=Number(BigInt('0x'+d.slice(p,p+64)));
 need(Number.isSafeInteger(n)&&n>=0&&p+64+Math.ceil(n/32)*64<=d.length);
 const end=p+64+Math.ceil(n/32)*64;
 need(/^0*$/.test(d.slice(p+64+n*2,end)));
 return {off,n,data:'0x'+d.slice(p+64,p+64+n*2),end};
}
function snapshot(d){
 const x=snapshotStrings(d,FIELDS);
 need(x.schema==='climb-v4-local-compact-legacy-signed-evidence-v1'&&hex(x.checkout,20)&&x.chainId==='31337'&&
  x.releaseStatus==='TESTNET_NO_GO_MAINNET_NO_GO'&&FIELDS.slice(4).every(k=>hex(x[k],32)),'INVALID_LOCAL_DOMAIN');
 return x;
}
function copies(files,n){return snapshotArray(files,n,n,b=>{need(Buffer.isBuffer(b)&&b.length>0&&b.length<=8_000_000,'INVALID_FILE');return Buffer.from(b);});}
export function evidenceBytes(d){const x=snapshot(d);return Buffer.from(DOMAIN+'\0'+JSON.stringify(FIELDS.map(k=>x[k])),'ascii');}
export function evidenceId(d){return sha(evidenceBytes(d));}
export function makeEvidence(checkout,compactV3Id,files){
 const c=copies(files,2);
 return snapshot({schema:'climb-v4-local-compact-legacy-signed-evidence-v1',checkout,chainId:'31337',
  releaseStatus:'TESTNET_NO_GO_MAINNET_NO_GO',compactV3Id,reportHash:sha(c[0]),receiptsHash:sha(c[1])});
}
function semantic(x,c,v3){
 const [b,br,gr,ar,hr,rotation,rr,governance,gov,staking,sr,vesting,vr]=v3.map(v=>JSON.parse(v.toString('utf8')));
 const [r,rows]=c.map(v=>JSON.parse(v.toString('utf8')));
 const g=b.genesisExecution,asset=g.token,reserves=g.reserveAddresses,guard=b.guard,wallet=b.wallet,reserve=reserves[10];
 const attestation=b.bindingExecution.ancillaryAddresses.attestation,relayer=lower(br[8].transaction.from);
 const anchor=gov[gov.length-1].block,stamp=b=>Number(BigInt(b.timestamp));
 const z=word(0),epoch=2,opens=8640000+8*86400,closes=8640000+20*86400,dest='0x'+(0x20001).toString(16).padStart(40,'0');
 const C='(bytes32,uint64,address,uint256)',T='(bytes32,bytes32,bytes32,uint64,uint256,uint256,uint256)';
 const claim=[1,99,dest,100],root=hash(hash(abi(31337,reserve,asset,7,100,...claim))),terms=[root,7,8,100,opens,closes,100];
 const stringHash=(str,...args)=>{
  const bytes=Buffer.from(str,'utf8'),data=bytes.toString('hex').padEnd(Math.ceil(bytes.length/32)*64,'0');
  return hash(abi((args.length+1)*32,...args,bytes.length)+data);
 };
 const textHash=s=>hash('0x'+Buffer.from(s,'utf8').toString('hex'));
 const commitment=stringHash('CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1',31337,reserve,asset,...terms);
 const context=stringHash('CLIMB_V4_LOCAL_WITNESS_CONTEXT_V1',11,12,13,14);
 const domain=hash(abi(textHash('EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)'),
  textHash('CLIMB V4 Local Burn Aware Witness'),textHash('1'),31337,attestation));
 const typed=inner=>hash('0x1901'+domain.slice(2)+inner.slice(2));
 const digest=typed(hash(abi(textHash('LegacyAttestation(bytes32 contextHash,bytes32 commitment,bytes32 sealId,address controller,address asset,address reserve)'),
  context,commitment,8,guard,asset,reserve)));
 need(raw(gr[5].transaction.input,7)===commitment);
 need(r.schema==='climb-v4-local-compact-legacy-execution-v1'&&r.scope==='LOCAL_SYNTHETIC_POSTGOVERNANCE_SNAPSHOT_BRANCH_ONLY'&&
  r.authorization===false&&r.releaseStatus===x.releaseStatus&&r.snapshotRestored===true&&r.receiptsSha256===x.receiptsHash&&
  r.transactionCount===19&&r.expectedReverts===16&&r.epoch===epoch&&r.claimBudget===100&&r.paidBaseUnits===100&&
  r.initialSafeNonce===10&&r.finalSafeNonce===12&&r.commitment===commitment&&r.root===root&&r.attestationDigest===digest&&
  r.opensAt===opens&&r.closesAt===closes&&r.destination===dest&&r.syntheticWitnessOnly===true);
 need(equal(r.branchAnchor,{blockHash:anchor.hash,blockNumber:anchor.number,stateRoot:anchor.stateRoot,timestamp:anchor.timestamp})&&
  sr[0].block.parentHash===anchor.hash&&Array.isArray(rows)&&rows.length===19&&rows[0].block.parentHash===anchor.hash&&
  rows[0].block.hash!==sr[0].block.hash);
 const base=governance.finalState;
 let last={nonce:base.nonce,supply:base.supply,burned:base.burned,holders:base.holders,reserves:base.reserves,
  destination:0,active:z,paid:0,consumed:z,terms:'0x'+'0'.repeat(448),tokenHash:z,schedule:abi(0,0,0)};
 need(equal(last,r.initialState));
 // All legacy transactions, including mined reverts, use the same relayer.
 // Anchor its account nonce to the final authenticated governance receipt.
 const anchorTx=gov[gov.length-1].transaction;
 need(lower(anchorTx.from)===relayer);
 let nextRelayerNonce=BigInt(anchorTx.nonce)+1n;
 const seenTx=new Set([anchorTx.hash]),seenBlock=new Set([anchor.hash]);
 let prev=anchor,i=0,denied=0;
 const now=()=>stamp(prev),exec=selector('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)');
 const act='legacyAction('+T+',uint256,uint256,uint256,bool,bytes32[9])';
 function inner(row){return dynamic(row.transaction.input,2).data;}
 // Capture the successful witness pack from the exact activation receipt; verify
 // structural mutations independently. ECDSA recovery is enforced by the mined fixture,
 // not independently established by this offline evidence checker.
 const success=inner(rows[9]),good=Array.from({length:9},(_,j)=>raw(success,11+j));
 for(let j=0;j<3;j++){
  need(BigInt(good[3*j])>0n&&BigInt(good[3*j+1])>0n&&[word(27),word(28)].includes(good[3*j+2]));
 }
 need(new Set([good[0],good[3],good[6]]).size===3);
 const stale=Array.from({length:9},(_,j)=>raw(inner(rows[8]),11+j));
 need(stale.some((v,j)=>v!==good[j])&&[2,5,8].every(j=>[word(27),word(28)].includes(stale[j])));
 function step(label,target,data,ok=true,safe=false,at=now()+1,change=null,count=3){
  const row=rows[i++],tx=row?.transaction,rc=row?.receipt,block=row?.block,e=row?.expectedTransaction;
  need(row&&tx&&rc&&block&&e&&row.label===label&&rc.status===(ok?'0x1':'0x0')&&row.submittedHash===rc.transactionHash&&
   row.submittedHash===tx.hash&&rc.blockHash===block.hash&&tx.blockHash===block.hash&&rc.blockNumber===block.number&&
   tx.blockNumber===block.number&&block.transactions.includes(row.submittedHash)&&block.parentHash===prev.hash&&
   BigInt(block.number)===BigInt(prev.number)+1n&&stamp(block)===at&&at>now()&&at<=now()+9*86400);
  need(lower(tx.from)===relayer&&lower(e.from)===relayer&&lower(tx.to)===(safe?wallet:target)&&lower(e.to)===lower(tx.to)&&
   tx.input===e.data&&BigInt(tx.nonce)===BigInt(e.nonce)&&BigInt(tx.value)===0n&&BigInt(e.value)===0n&&
   BigInt(tx.gas)===28000000n&&BigInt(e.gas)===28000000n&&BigInt(rc.gasUsed)>0n&&BigInt(rc.gasUsed)<=BigInt(tx.gas)&&
   row.inputKeccak===hash(tx.input)&&row.inputBytes===(tx.input.length-2)/2);
  need(BigInt(tx.nonce)===nextRelayerNonce&&Array.isArray(block.transactions)&&
   block.transactions.length===1&&block.transactions[0]===row.submittedHash&&
   BigInt(tx.transactionIndex)===0n&&BigInt(rc.transactionIndex)===0n&&
   /^0x[0-9a-f]{64}$/.test(row.submittedHash)&&/^0x[0-9a-f]{64}$/.test(block.hash)&&
   !seenTx.has(row.submittedHash)&&!seenBlock.has(block.hash));
  nextRelayerNonce++;seenTx.add(row.submittedHash);seenBlock.add(block.hash);
  if(safe){
   need(tx.input.startsWith(exec)&&raw(tx.input,0)===word(guard)&&[1,3,4,5,6,7,8].every(k=>raw(tx.input,k)===z));
   const payload=dynamic(tx.input,2),sigs=dynamic(tx.input,9);
   need(payload.off===320&&payload.data===data&&sigs.off===352+Math.ceil(payload.n/32)*32&&sigs.n===65*count&&sigs.end===tx.input.length);
   for(let j=0;j<count;j++)need(['1b','1c'].includes(sigs.data.slice(130*j+130,130*j+132)));
  }else need(tx.input===data);
  const {before,after}=row.legacyState;need(equal(before,last));
  const expected=JSON.parse(JSON.stringify(last));
  if(ok){if(safe)expected.nonce++;if(change)change(expected,at);}
  else{denied++;need(rc.contractAddress===null&&rc.logs.length===0);}
  need(equal(after,expected)&&sum(after.holders)+sum(after.reserves)+after.destination===after.supply&&after.supply+after.burned===888888888000000);
  last=after;prev=block;
 }
 const claimCall=(v=claim,proof=[])=>call('claim('+C+',bytes32[])',...v,160,proof.length,...proof);
 const boundary=r.claimWindowBoundaryChecks,activationBlock=rows[9].block;
 need(boundary?.scope==='LOCAL_READ_ONLY_UNSPENT_CLAIM'&&boundary.authorization===false&&boundary.snapshotRestored===true&&
  equal(boundary.anchor,{blockHash:activationBlock.hash,blockNumber:activationBlock.number,stateRoot:activationBlock.stateRoot,timestamp:activationBlock.timestamp})&&
  boundary.inputKeccak===hash(claimCall())&&Array.isArray(boundary.observations)&&boundary.observations.length===4);
 const boundaryCases=[[opens-1,false],[opens,true],[closes-1,true],[closes,false]];
 const boundaryHashes=new Set();
 for(let j=0;j<4;j++){
  const o=boundary.observations[j],[t,allowed]=boundaryCases[j];
  need(o.timestamp===t&&o.allowed===allowed&&o.output===(allowed?'0x':selector('Denied()'))&&
   o.parentHash===activationBlock.hash&&o.stateRoot===activationBlock.stateRoot&&
   typeof o.blockHash==='string'&&/^0x[0-9a-f]{64}$/.test(o.blockHash)&&o.blockHash!==activationBlock.hash&&!boundaryHashes.has(o.blockHash));
  boundaryHashes.add(o.blockHash);
 }

 const action=(t,execute,packed,from,until)=>call(act,...t,epoch,from,until,execute?1:0,...packed);
 const zeros=Array(9).fill(z),bad=[...terms.slice(0,6),101];
 step('reject-compact-legacy-inactive-claim',reserve,claimCall(),false);
 step('reject-compact-legacy-direct-activation',reserve,call('activate('+T+')',...terms),false);
 step('reject-compact-legacy-wrong-terms',guard,action(bad,false,zeros,now(),now()+3600),false,true);
 step('reject-compact-legacy-schedule-two-owners',guard,action(terms,false,zeros,now(),now()+3600),false,true,now()+1,null,2);
 step('compact-legacy-schedule',guard,action(terms,false,zeros,now(),now()+3600),true,true,now()+1,(s,t)=>s.schedule=abi(epoch,t+2*86400,1));
 const ready=Number(BigInt('0x'+last.schedule.slice(66,130)));
 need(ready<opens&&ready>now());
 const activate=packed=>action(terms,true,packed,ready,ready+3600);
 step('reject-compact-legacy-early-activation',guard,activate(good),false,true);
 const missing=[...good];missing[8]=z;
 step('reject-compact-legacy-missing-witness',guard,activate(missing),false,true,ready);
 step('reject-compact-legacy-swapped-witness',guard,activate([...good.slice(3,6),...good.slice(0,3),...good.slice(6)]),false,true);
 step('reject-compact-legacy-stale-epoch-witness',guard,activate(stale),false,true);
 step('compact-legacy-activate',guard,activate(good),true,true,now()+1,s=>{
  s.active=word(1);s.terms=abi(...terms);s.tokenHash=g.tokenRuntimeKeccak;s.schedule=abi(epoch,ready,3);
 });
 step('reject-compact-legacy-activation-replay',guard,activate(good),false,true);
 need(now()+1<opens);
 step('reject-compact-legacy-before-open',reserve,claimCall(),false);
 step('reject-compact-legacy-wrong-proof',reserve,claimCall(claim,[42]),false,false,opens);
 step('reject-compact-legacy-wrong-destination',reserve,claimCall([1,99,relayer,100]),false);
 step('reject-compact-legacy-after-cutoff',reserve,claimCall([1,101,dest,100]),false);
 step('compact-legacy-claim',reserve,claimCall(),true,false,now()+1,s=>{
  s.paid=100;s.consumed=word(1);s.destination=100;s.reserves[10]-=100;
 });
 step('reject-compact-legacy-claim-replay',reserve,claimCall(),false);
 step('reject-compact-legacy-clock-advance',reserve,claimCall(),false,false,now()+9*86400);
 step('reject-compact-legacy-closed-window',reserve,claimCall([2,99,dest,1]),false,false,closes);
 need(i===19&&denied===16&&last.nonce===12&&last.paid===100&&last.destination===100&&equal(last,r.finalState));
}
export function verifyEvidence(d,rows,expectedId,pinnedKeys,files,v3){
 const x=snapshot(d),msg=evidenceBytes(x),id=sha(msg);
 need(hex(expectedId,32)&&id===expectedId,'EXTERNAL_EVIDENCE_MISMATCH');
 const c=copies(files,2);
 need(sha(c[0])===x.reportHash&&sha(c[1])===x.receiptsHash,'EVIDENCE_FILE_MISMATCH');
 const keys=snapshotArray(pinnedKeys,3,3,k=>{need(hex(k,32),'INVALID_REVIEW_KEY');strictEd25519Key(Buffer.from(k,'hex'));return k;});
 need(new Set(keys).size===3,'DUPLICATE_REVIEW_KEY');
 const sigs=snapshotArray(rows,3,3,s=>snapshotStrings(s,['key','signature'])),seen=new Set();
 for(const s of sigs){
  need(keys.includes(s.key)&&!seen.has(s.key)&&hex(s.signature,64),'INVALID_REVIEW_SIGNATURE');
  strictEd25519Signature(Buffer.from(s.signature,'hex'));
  const key=createPublicKey({key:Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),Buffer.from(s.key,'hex')]),format:'der',type:'spki'});
  need(verify(null,msg,key,Buffer.from(s.signature,'hex')),'INVALID_REVIEW_SIGNATURE');seen.add(s.key);
 }
 // Reverify the full V3 package using its independently pinned trust inputs.
 const vc=copies(v3.files,13),result=verifyV3(v3.doc,v3.rows,v3.expectedId,v3.pinnedKeys,vc);
 need(result.authorization===false&&result.evidenceId===x.compactV3Id&&v3.doc.checkout===x.checkout,'V3_ANCHOR_MISMATCH');
 semantic(x,c,vc);
 return Object.freeze({evidenceId:id,compactV3Id:x.compactV3Id,authorization:false,
  status:'LOCAL_AUTHENTICATED_LEGACY_SNAPSHOT_BRANCH_ONLY_NO_GO',fileCount:2,transactionCount:19,expectedReverts:16});
}
