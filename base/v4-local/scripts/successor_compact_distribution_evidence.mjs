// Separate authenticated distribution branch; never a continuous V3 chain or release authority.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {snapshotStrings,snapshotArray,strictEd25519Key,strictEd25519Signature} from './legacy_strict_input.mjs';
import {keccak256} from './local_evidence_keccak.mjs';
import {verifyEvidence as verifyV3} from './successor_compact_signed_evidence.mjs';
const DOMAIN='CLIMB_V4_LOCAL_COMPACT_DISTRIBUTION_BRANCH_EVIDENCE_V1';
const FIELDS=['schema','checkout','chainId','releaseStatus','compactV3Id','reportHash','receiptsHash'];
export const FILES=Object.freeze(['compact-distribution-execution.json','compact-distribution-receipts.json']);
const sha=x=>createHash('sha256').update(x).digest('hex');
const need=(v,e='DISTRIBUTION_SEMANTIC_MISMATCH')=>{if(!v)throw Error(e);};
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
 need(x.schema==='climb-v4-local-compact-distribution-signed-evidence-v1'&&hex(x.checkout,20)&&x.chainId==='31337'&&
  x.releaseStatus==='TESTNET_NO_GO_MAINNET_NO_GO'&&FIELDS.slice(4).every(k=>hex(x[k],32)),'INVALID_LOCAL_DOMAIN');
 return x;
}
function copies(files,n){return snapshotArray(files,n,n,b=>{need(Buffer.isBuffer(b)&&b.length>0&&b.length<=8_000_000,'INVALID_FILE');return Buffer.from(b);});}
export function evidenceBytes(d){const x=snapshot(d);return Buffer.from(DOMAIN+'\0'+JSON.stringify(FIELDS.map(k=>x[k])),'ascii');}
export function evidenceId(d){return sha(evidenceBytes(d));}
export function makeEvidence(checkout,compactV3Id,files){
 const c=copies(files,2);
 return snapshot({schema:'climb-v4-local-compact-distribution-signed-evidence-v1',checkout,chainId:'31337',
  releaseStatus:'TESTNET_NO_GO_MAINNET_NO_GO',compactV3Id,reportHash:sha(c[0]),receiptsHash:sha(c[1])});
}
function semantic(x,c,v3){
 const [b,br,gr,ar,hr,rotation,rr,governance,gov,staking,sr,vesting,vr]=v3.map(v=>JSON.parse(v.toString('utf8')));
 const [r,rows]=c.map(v=>JSON.parse(v.toString('utf8')));
 const g=b.genesisExecution,asset=g.token,reserves=g.reserveAddresses,guard=b.guard,wallet=b.wallet;
 const deployer=lower(br[0].transaction.from),relayer=lower(br[8].transaction.from),marketing='0x0000000000000000000000000000000000100001';
 const anchor=sr[sr.length-1].block;
 const start=Number(BigInt(gr[5].block.timestamp)),stamp=b=>Number(BigInt(b.timestamp)),month=2,epoch=2;
 need(r.schema==='climb-v4-local-compact-distribution-execution-v1'&&r.scope==='LOCAL_SYNTHETIC_POSTSTAKING_SNAPSHOT_BRANCH_ONLY'&&
  r.authorization===false&&r.releaseStatus===x.releaseStatus&&r.snapshotRestored===true&&r.receiptsSha256===x.receiptsHash&&
  r.transactionCount===21&&r.expectedReverts===10&&r.epoch===epoch&&r.month===month&&equal(r.poolIds,[1,2,8])&&
  equal(r.paidBaseUnits,[100,200,300])&&r.initialSafeNonce===12&&r.finalSafeNonce===20&&
  r.crossPoolEvidenceRollbackVerified===true&&r.governanceEvidenceRejected===true&&r.marketingCreditLimitVerified===true&&r.legacyReserveInactive===true);
 need(equal(r.branchAnchor,{blockHash:anchor.hash,blockNumber:anchor.number,stateRoot:anchor.stateRoot,timestamp:anchor.timestamp})&&
  vr[0].block.parentHash===anchor.hash&&Array.isArray(rows)&&rows.length===21&&
  rows[0].block.parentHash===anchor.hash&&rows[0].block.hash!==vr[0].block.hash&&
  Math.floor((stamp(anchor)-start)/(30*86400))===month);
 const z=word(0),pools=[1,2,8],caps=[71111111040000/48,53333333280000/48,2*3111111108000];
 const tag=s=>hash('0x'+Buffer.from('CLIMB_V4_LOCAL_COMPACT_DISTRIBUTION_'+s).toString('hex'));
 const ev=['shared','distinct','marketing','over','cancelled'].map(tag);
 const [shared,distinct,mkt,over,cancelled]=ev;
 const specs=[[1,relayer,100,shared,tag('p1')],[2,deployer,200,shared,tag('collision')],
  [2,deployer,200,distinct,tag('p2')],[8,relayer,300,mkt,tag('p8')],[8,deployer,caps[2],over,tag('over')],
  [1,deployer,50,cancelled,tag('cancel')]];
 const ids=specs.map(([p,a,n,e,s])=>hash(abi(31337,reserves[p],asset,epoch,a,n,e,month,s,0)));
 need(equal(r.proposalIds,ids)&&equal(r.evidence,ev));
 const base=staking.finalState;
 let last={nonce:base.nonce,supply:base.supply,burned:base.burned,holders:base.holders,reserves:base.reserves,
  budgets:[abi(0,caps[0]),abi(0,caps[1]),abi(3111111108000,caps[2])],
  proposals:Array(6).fill('0x'+'0'.repeat(9*64)),registry:Array(5).fill(abi(0,0)),proposalEvidence:Array(6).fill(z)};
 need(equal(last,r.initialState));
 // The distribution snapshot starts immediately after the last staking relayer transaction.
 const anchorTx=sr[sr.length-1].transaction;
 need(lower(anchorTx.from)===relayer);
 let nextRelayerNonce=BigInt(anchorTx.nonce)+1n;
 const seenTx=new Set([anchorTx.hash]),seenBlock=new Set([anchor.hash]);
 let prev=anchor,i=0,denied=0;
 const now=()=>stamp(prev);
 const exec=selector('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)');
 function step(label,target,data,ok=true,safe=false,at=now()+1,change=null){
  const row=rows[i++],tx=row?.transaction,rc=row?.receipt,block=row?.block,e=row?.expectedTransaction;
  need(row&&tx&&rc&&block&&e&&row.label===label&&rc.status===(ok?'0x1':'0x0')&&row.submittedHash===rc.transactionHash&&
   row.submittedHash===tx.hash&&rc.blockHash===block.hash&&tx.blockHash===block.hash&&rc.blockNumber===block.number&&
   tx.blockNumber===block.number&&block.transactions.includes(row.submittedHash)&&block.parentHash===prev.hash&&
   BigInt(block.number)===BigInt(prev.number)+1n&&stamp(block)===at&&at>now()&&at<=now()+9*86400&&
   Math.floor((at-start)/(30*86400))===month);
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
   const inner=dynamic(tx.input,2),sigs=dynamic(tx.input,9);
   need(inner.off===320&&inner.data===data&&sigs.off===352+Math.ceil(inner.n/32)*32&&sigs.n===195&&sigs.end===tx.input.length);
   for(let j=0;j<3;j++)need(['1b','1c'].includes(sigs.data.slice(130*j+130,130*j+132)));
  }else need(tx.input===data);
  const {before,after}=row.distributionState;
  need(equal(before,last));
  const expected=JSON.parse(JSON.stringify(last));
  if(ok){if(safe)expected.nonce++;if(change)change(expected,at);}
  else{denied++;need(rc.contractAddress===null&&rc.logs.length===0);}
  need(equal(after,expected)&&sum(after.holders)+sum(after.reserves)===after.supply);
  last=after;prev=block;
 }
 const prop=(p,a,n,e,s,context=0)=>call('proposeDistribution(uint256,address,uint256,bytes32,uint256,bytes32,uint256,uint256,uint256,uint256)',p,a,n,e,month,s,context,epoch,now(),now()+3600);
 step('reject-compact-distribution-direct-proposal',reserves[1],call('propose(address,uint256,bytes32,uint256,bytes32,uint256)',relayer,100,shared,month,tag('direct'),0),false);
 step('reject-compact-distribution-over-community-cap',guard,prop(1,relayer,caps[0]+1,tag('cap'),tag('cap-salt')),false,true);
 step('reject-compact-distribution-ineligible-recipient',guard,prop(2,marketing,1,tag('role'),tag('role-salt')),false,true);
 step('reject-compact-distribution-stale-context',guard,prop(2,relayer,1,tag('context'),tag('context-salt'),2),false,true);
 step('reject-compact-distribution-governance-evidence',guard,prop(1,relayer,1,governance.sharedEvidence,tag('prior')),false,true);
 for(let j=0;j<6;j++){
  const [p,a,n,e,s]=specs[j];
  step('compact-distribution-propose-'+j,guard,prop(p,a,n,e,s),true,true,now()+1,(x,t)=>x.proposals[j]=abi(a,n,e,month,epoch,0,t+2*86400,0,0));
 }
 function cancel(j){step('compact-distribution-cancel-'+j,guard,call('cancelDistribution(uint256,bytes32,uint256,uint256,uint256)',
  specs[j][0],ids[j],epoch,now(),now()+3600),true,true,now()+1,x=>x.proposals[j]=x.proposals[j].slice(0,-64)+word(1).slice(2));}
 function pay(j,ok=true,at=now()+1,label='compact-distribution-execute-'+j){
  const [p,a,n,e]=specs[j];
  step(label,reserves[p],call('execute(bytes32)',ids[j]),ok,false,at,x=>{
   const k=pools.indexOf(p),spent=BigInt('0x'+x.budgets[k].slice(2,66)),capacity=BigInt('0x'+x.budgets[k].slice(66,130));
   x.budgets[k]=abi(spent+BigInt(n),capacity-BigInt(n));x.reserves[p]-=n;x.holders[a===relayer?1:2]+=n;
   x.proposals[j]=x.proposals[j].slice(0,-128)+word(1).slice(2)+z.slice(2);
   x.registry[ev.indexOf(e)]=abi(reserves[p],ids[j]);x.proposalEvidence[j]=e;
  });
 }
 pay(0,false,now()+1,'reject-compact-distribution-early');cancel(5);
 const ready=Math.max(...last.proposals.map(p=>Number(BigInt('0x'+p.slice(386,450)))));
 need(ready>now());
 pay(0,true,ready);pay(1,false,now()+1,'reject-compact-distribution-cross-pool-evidence');pay(2);pay(3);
 pay(4,false,now()+1,'reject-compact-distribution-marketing-credit');pay(5,false,now()+1,'reject-compact-distribution-cancelled');
 pay(0,false,now()+1,'reject-compact-distribution-replay');cancel(4);
 need(i===21&&denied===10&&last.nonce===20&&equal(last,r.finalState));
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
  status:'LOCAL_AUTHENTICATED_DISTRIBUTION_SNAPSHOT_BRANCH_ONLY_NO_GO',fileCount:2,transactionCount:21,expectedReverts:10});
}
