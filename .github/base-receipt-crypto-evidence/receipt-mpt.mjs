// Offline path verification against an UNAUTHENTICATED reported receipt root.
import {keccak_256} from "@noble/hashes/sha3";
import {secp256k1} from "@noble/curves/secp256k1";
import {inspectReportedReceiptBloom} from "./receipt-bloom.mjs";
const MAX=2*1024*1024;
const hash=b=>Buffer.from(keccak_256(b));
function fail(){throw Error("Invalid receipt trie proof");}
function hex(s,max=MAX){
 if(typeof s!=="string"||s.length>2+2*max||!/^0x(?:[0-9a-f]{2})*$/.test(s))fail();
 return Buffer.from(s.slice(2),"hex");
}
// Canonical, bounded RLP. Each item retains its encoded span for inline children.
function decode(buf){
 let budget=1024;
 function item(i,end,depth){
  if(i>=end||depth>16||--budget<0)fail();
  const start=i,b=buf[i++];
  let n,list=false;
  if(b<128)return {bytes:buf.subarray(start,i),raw:buf.subarray(start,i),next:i};
  if(b<=183)n=b-128;
  else if(b<=191||b>=248){
   list=b>=248;
   const k=b-(list?247:183);
   if(k>3||i+k>end||buf[i]===0)fail();
   n=0;for(let j=0;j<k;j++)n=n*256+buf[i++];
   if(n<56)fail();
  }else{list=true;n=b-192;}
  if(n>end-i)fail();
  const stop=i+n,raw=buf.subarray(start,stop);
  if(!list){
   if(n===1&&buf[i]<128)fail();
   return {bytes:buf.subarray(i,stop),raw,next:stop};
  }
  const children=[];
  while(i<stop){const child=item(i,stop,depth+1);children.push(child);i=child.next;}
  return {children,raw,next:stop};
 }
 const out=item(0,buf.length,0);
 if(out.next!==buf.length)fail();
 return out;
}
const nibbles=b=>Array.from(b).flatMap(x=>[x>>>4,x&15]);
function compact(node){
 const b=node.bytes;
 if(!b||!b.length)fail();
 const path=nibbles(b),flag=path[0];
 if(flag>3||(!(flag&1)&&path[1]!==0))fail();
 return {leaf:!!(flag&2),path:path.slice(flag&1?1:2)};
}
function verifyPath(root,keyHex,valueHex,proof){
 if(!Array.isArray(proof)||proof.length===0||proof.length>70)fail();
 const nodes=[];let bytes=0;
 for(let i=0;i<proof.length;i++){
  if(!Object.hasOwn(proof,i))fail();
  const node=hex(proof[i]);
  bytes+=node.length;if(!node.length||bytes>MAX)fail();
  nodes.push(node);
 }
 const key=nibbles(hex(keyHex,34)),value=hex(valueHex);
 let index=0,pos=0,steps=0;
 function hashed(ref,root=false){
  const raw=nodes[index++];
  if(!raw||(!root&&raw.length<32)||!hash(raw).equals(ref))fail();
  return decode(raw);
 }
 function child(ref){
  if(ref.children){
   if(ref.raw.length>=32)fail();
   return ref;
  }
  if(ref.bytes?.length!==32)fail();
  return hashed(ref.bytes);
 }
 let node=hashed(hex(root,32),true),needBranch=false;
 for(;;){
  if(++steps>key.length+2||!node.children)fail();
  const parts=node.children;
  if(needBranch&&parts.length!==17)fail();
  needBranch=false;
  if(parts.length===17){
   // Reject invalid branch reference shapes, including off-path entries.
   for(const ref of parts.slice(0,16)){
    if(ref.children?ref.raw.length>=32:![0,32].includes(ref.bytes?.length))fail();
   }
   if(!parts[16].bytes)fail();
   const occupied=parts.slice(0,16).filter(x=>x.children||x.bytes.length).length+(parts[16].bytes.length?1:0);
   if(occupied<2)fail();
   if(pos===key.length){if(!parts[16].bytes.equals(value))fail();break;}
   node=child(parts[key[pos++]]);continue;
  }
  if(parts.length!==2)fail();
  const p=compact(parts[0]);
  if(pos+p.path.length>key.length||p.path.some((x,i)=>x!==key[pos+i]))fail();
  pos+=p.path.length;
  if(p.leaf){
   if(pos!==key.length||!parts[1].bytes?.equals(value))fail();
   break;
  }
  if(!p.path.length||pos>=key.length)fail();
  node=child(parts[1]);needBranch=true;
 }
 if(index!==nodes.length)fail();
}
export function inspectReportedReceiptTrieProof(expected,evidence,proof){
 const candidate=inspectReportedReceiptBloom(expected,evidence);
 verifyPath(candidate.reportedReceiptsRoot,candidate.receiptTrieKey,candidate.receiptTrieValue,proof);
 return Object.freeze({...candidate,reportedReceiptTriePathMatches:true,
  receiptHeaderAuthenticated:false,receiptInclusionProofVerified:false,
  transactionInclusionProofVerified:false,receiptFinalityVerified:false,
  executionReady:false,executable:false});
}

// This narrow diagnostic binds a raw type-2 transaction to the reported transaction
// root at the receipt index. It does not recover the sender or validate signatures.
export function inspectReportedTransactionTrieProof(expected,evidence,rawTransaction,proof){
 const s=structuredClone({expected,evidence});
 const candidate=inspectReportedReceiptBloom(s.expected,s.evidence);
 const tx=s.evidence.transaction;
 const raw=hex(rawTransaction,65536);
 if(raw[0]!==2||raw.length<2||"0x"+hash(raw).toString("hex")!==candidate.transactionHash)fail();
 const fields=decode(raw.subarray(1)).children;
 if(!fields||fields.length!==12||!fields[8].children||fields[8].children.length!==0)fail();
 function scalar(i){
  const b=fields[i].bytes;
  if(!b||b.length>32||(b.length&&b[0]===0))fail();
  return b.length?BigInt("0x"+b.toString("hex")):0n;
 }
 // Restrict this diagnostic to empty access lists and zero-value Base contract calls.
 if(scalar(0)!==8453n||scalar(4)!==BigInt(tx.gas)||scalar(6)!==0n||
    !fields[5].bytes?.equals(hex(tx.to,20))||!fields[7].bytes?.equals(hex(tx.input,32768)))fail();
 scalar(1);
 if(scalar(2)>scalar(3)||scalar(9)>1n||scalar(10)===0n||scalar(11)===0n)fail();
 const root=s.evidence.canonicalBlock.transactionsRoot;
 if(hex(root,32).length!==32||/^0x0{64}$/.test(root))fail();
 verifyPath(root,candidate.receiptTrieKey,rawTransaction,proof);
 return Object.freeze({...candidate,reportedTransactionsRoot:root,reportedTransactionTriePathMatches:true,
  reportedRawTransactionHashMatches:true,transactionSignatureVerified:false,transactionSenderRecovered:false,
  transactionInclusionProofVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  executionReady:false,executable:false});
}

// Local signature validation for the exact raw envelope already correlated with
// the reported trie. This does not authenticate the block or wallet authorization.
export function inspectReportedTransactionSignature(expected,evidence,rawTransaction,proof){
 const s=structuredClone({expected,evidence,rawTransaction,proof});
 const candidate=inspectReportedTransactionTrieProof(s.expected,s.evidence,s.rawTransaction,s.proof);
 const fields=decode(hex(s.rawTransaction,65536).subarray(1)).children;
 const N=0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
 const int=b=>b.length?BigInt("0x"+b.toString("hex")):0n;
 const r=int(fields[10].bytes),ss=int(fields[11].bytes),parity=Number(int(fields[9].bytes));
 if(r<=0n||r>=N||ss<=0n||ss>N/2n||parity>1)fail();
 // Preserve exact canonical encoded unsigned fields, including the access list.
 const body=Buffer.concat(fields.slice(0,9).map(x=>x.raw));
 let prefix;
 if(body.length<56)prefix=Buffer.from([192+body.length]);
 else{
  let h=body.length.toString(16);if(h.length%2)h="0"+h;
  const b=Buffer.from(h,"hex");prefix=Buffer.concat([Buffer.from([247+b.length]),b]);
 }
 const digest=hash(Buffer.concat([Buffer.from([2]),prefix,body]));
 const compact=Buffer.from(r.toString(16).padStart(64,"0")+ss.toString(16).padStart(64,"0"),"hex");
 let pub;
 try{
  pub=secp256k1.Signature.fromCompact(compact).addRecoveryBit(parity).recoverPublicKey(digest).toRawBytes(false);
  if(!secp256k1.verify(compact,digest,pub,{lowS:true,prehash:false}))fail();
 }catch{fail();}
 const sender="0x"+hash(Buffer.from(pub).subarray(1)).subarray(12).toString("hex");
 if(sender!==s.expected.from||sender!==s.evidence.transaction.from||sender!==s.evidence.receipt.from)fail();
 return Object.freeze({...candidate,rawTransactionSignatureValid:true,rawTransactionSenderMatches:true,
  recoveredSender:sender,signingDigest:"0x"+digest.toString("hex"),
  transactionSignatureVerified:false,transactionSenderRecovered:false,
  walletAuthorizationVerified:false,receiptHeaderAuthenticated:false,
  transactionInclusionProofVerified:false,receiptFinalityVerified:false,executionReady:false,executable:false});
}

// Candidate OP Stack message-passer account commitment only. The fixed address
// and output-root version require independent fork/deployment review before use.
export function inspectReportedMessagePasserAccount(stateRoot,accountRlp,proof){
 const root=hex(stateRoot,32),raw=hex(accountRlp,160);
 if(root.length!==32||root.equals(Buffer.alloc(32)))fail();
 const fields=decode(raw).children;
 if(!fields||fields.length!==4)fail();
 for(const i of [0,1]){
  const b=fields[i].bytes;
  if(!b||b.length>(i===0?8:32)||(b.length&&b[0]===0))fail();
 }
 const storageRoot=fields[2].bytes,codeHash=fields[3].bytes;
 if(storageRoot?.length!==32||codeHash?.length!==32||
    storageRoot.equals(Buffer.alloc(32))||codeHash.equals(Buffer.alloc(32))||
    codeHash.equals(hash(Buffer.alloc(0))))fail();
 const address="0x4200000000000000000000000000000000000016";
 const key="0x"+hash(hex(address,20)).toString("hex");
 verifyPath(stateRoot,key,accountRlp,proof);
 return Object.freeze({reportedMessagePasserAccountPathMatches:true,
  messagePasserAddress:address,reportedMessagePasserStorageRoot:"0x"+storageRoot.toString("hex"),
  reportedMessagePasserCodeHash:"0x"+codeHash.toString("hex"),
  messagePasserDeploymentVerified:false,authenticatedCheckpointVerified:false,executable:false});
}

// Generic nonzero storage inclusion under a caller-reported state root.
// No deployment, proxy implementation, slot semantics, or L1 finality is inferred.
export function inspectReportedAccountStorageProof(expected,evidence){
 const s=structuredClone({expected,evidence}),e=s.expected,p=s.evidence;
 if(!e||!p||typeof e!=="object"||typeof p!=="object"||Array.isArray(e)||Array.isArray(p))fail();
 const root=hex(e.stateRoot,32),address=hex(e.address,20),code=hex(e.codeHash,32),slot=hex(e.slot,32);
 if(root.length!==32||address.length!==20||code.length!==32||slot.length!==32||
    root.equals(Buffer.alloc(32))||address.equals(Buffer.alloc(20))||code.equals(Buffer.alloc(32))||
    code.equals(hash(Buffer.alloc(0))))fail();
 if(typeof e.value!=="string"||!/^0x[1-9a-f][0-9a-f]{0,63}$/.test(e.value))fail();
 let scalar=e.value.slice(2);if(scalar.length%2)scalar="0"+scalar;
 const bytes=Buffer.from(scalar,"hex");
 const encodedValue=bytes.length===1&&bytes[0]<128?bytes:Buffer.concat([Buffer.from([128+bytes.length]),bytes]);
 const fields=decode(hex(p.accountRlp,160)).children;
 if(!fields||fields.length!==4)fail();
 for(const i of [0,1]){
  const b=fields[i].bytes;
  if(!b||b.length>(i===0?8:32)||(b.length&&b[0]===0))fail();
 }
 const storageRoot=fields[2].bytes,codeHash=fields[3].bytes;
 if(storageRoot?.length!==32||storageRoot.equals(Buffer.alloc(32))||!codeHash?.equals(code))fail();
 const hx=b=>"0x"+b.toString("hex");
 verifyPath(e.stateRoot,hx(hash(address)),p.accountRlp,p.accountProof);
 verifyPath(hx(storageRoot),hx(hash(slot)),hx(encodedValue),p.storageProof);
 return Object.freeze({reportedAccountPathMatches:true,reportedStoragePathMatches:true,
  reportedStateRoot:e.stateRoot,reportedAccountAddress:e.address,reportedAccountCodeHash:e.codeHash,
  reportedStorageRoot:hx(storageRoot),reportedStorageSlot:e.slot,reportedStorageValue:e.value,
  accountDeploymentVerified:false,storageSlotSemanticsVerified:false,l1StateRootAuthenticated:false,
  l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,receiptFinalityVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Source-pinned BaseTime deposit envelope and trie index 1, not execution proof.
// base/base@8ab2a3f18bfb969da43708b889d528a5669c39a5
export function inspectReportedBaseTimeDeposit(transactionsRoot,blockNumber,millisPart,rawTransaction,proof){
 const root=hex(transactionsRoot,32);
 if(root.length!==32||root.equals(Buffer.alloc(32))||
    typeof blockNumber!=="string"||!/^0x(?:0|[1-9a-f][0-9a-f]{0,15})$/.test(blockNumber)||
    ![0,200,400,600,800].includes(millisPart))fail();
 const raw=hex(rawTransaction,512);
 if(raw[0]!==0x7e)fail();
 const fields=decode(raw.subarray(1)).children;
 if(!fields||fields.length!==8||fields.some(x=>!x.bytes))fail();
 const word=Buffer.alloc(32);word.writeBigUInt64BE(BigInt(blockNumber),24);
 const domain=Buffer.alloc(32);domain[31]=3;
 const source=hash(Buffer.concat([domain,hash(word)]));
 const sender=hex("0xdeaddeaddeaddeaddeaddeaddeaddeaddead0001",20);
 const recipient=hex("0x4200000000000000000000000000000000000030",20);
 const calldata=Buffer.alloc(36);Buffer.from("86bdf394","hex").copy(calldata);calldata.writeUInt16BE(millisPart,34);
 const expected=[source,sender,recipient,Buffer.alloc(0),Buffer.alloc(0),Buffer.from("0f4240","hex"),Buffer.alloc(0),calldata];
 if(fields.some((x,i)=>!x.bytes.equals(expected[i])))fail();
 verifyPath(transactionsRoot,"0x01",rawTransaction,proof);
 return Object.freeze({reportedBaseTimeDepositPathMatches:true,reportedBaseTimeDepositEnvelopeMatches:true,
  reportedBaseTimeTransactionHash:"0x"+hash(raw).toString("hex"),reportedBaseTimeSourceHash:"0x"+source.toString("hex"),
  reportedBaseTimeMillisPart:millisPart,reportedBaseTimeTransactionIndex:"0x1",
  reportedTransactionsRoot:transactionsRoot,blockNumber,
  effectiveForkActivationVerified:false,baseTimeExecutionVerified:false,transactionInclusionProofVerified:false,
  receiptHeaderAuthenticated:false,receiptFinalityVerified:false,authenticatedCheckpointVerified:false,
  executionReady:false,executable:false});
}

// Narrow source-pinned Jovian-format L1-info deposit at index zero.
// This proves consistency with a reported root, not Ethereum L1 origin validity.
// base/base@8ab2a3f18bfb969da43708b889d528a5669c39a5
export function inspectReportedJovianL1InfoDeposit(transactionsRoot,rawTransaction,proof){
 const root=hex(transactionsRoot,32),raw=hex(rawTransaction,512);
 if(root.length!==32||root.equals(Buffer.alloc(32))||raw[0]!==0x7e)fail();
 const fields=decode(raw.subarray(1)).children;
 if(!fields||fields.length!==8||fields.some(x=>!x.bytes))fail();
 const calldata=fields[7].bytes;
 if(calldata.length!==178||!calldata.subarray(0,4).equals(Buffer.from("3db6be2b","hex")))fail();
 const originHash=calldata.subarray(100,132),sequence=calldata.readBigUInt64BE(12);
 if(originHash.equals(Buffer.alloc(32)))fail();
 const word=Buffer.alloc(32);word.writeBigUInt64BE(sequence,24);
 const domain=Buffer.alloc(32);domain[31]=1;
 const source=hash(Buffer.concat([domain,hash(Buffer.concat([originHash,word]))]));
 const expected=[source,hex("0xdeaddeaddeaddeaddeaddeaddeaddead0001",20),
  hex("0x4200000000000000000000000000000000000015",20),Buffer.alloc(0),Buffer.alloc(0),
  Buffer.from("0f4240","hex"),Buffer.alloc(0),calldata];
 if(fields.some((x,i)=>!x.bytes.equals(expected[i])))fail();
 verifyPath(transactionsRoot,"0x80",rawTransaction,proof);
 const hx=b=>"0x"+b.toString("hex"),q=n=>"0x"+n.toString(16);
 return Object.freeze({reportedL1InfoDepositPathMatches:true,reportedL1InfoDepositEnvelopeMatches:true,
  reportedL1InfoTransactionIndex:"0x0",reportedL1InfoTransactionHash:hx(hash(raw)),reportedL1InfoSourceHash:hx(source),
  reportedL1OriginHash:hx(originHash),reportedL1OriginNumber:q(calldata.readBigUInt64BE(28)),
  reportedL1OriginTimestamp:q(calldata.readBigUInt64BE(20)),reportedL1SequenceNumber:q(sequence),
  reportedTransactionsRoot:transactionsRoot,
  l1OriginAuthenticated:false,l1InfoExecutionVerified:false,l1DerivationVerified:false,
  effectiveForkActivationVerified:false,transactionInclusionProofVerified:false,
  receiptHeaderAuthenticated:false,receiptFinalityVerified:false,authenticatedCheckpointVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}
