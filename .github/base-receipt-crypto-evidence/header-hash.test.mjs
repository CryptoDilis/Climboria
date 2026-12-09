import test from "node:test";
import assert from "node:assert/strict";
import {inspectReportedBaseHeader} from "./header-hash.mjs";
const h=c=>"0x"+c.repeat(64),a=c=>"0x"+c.repeat(40);
// Independently generated with Python RLP and local OpenSSL KECCAK-256.
// Synthetic layout fixtures, not actual Base headers or fork evidence.
const hashes={"20-field":"0x1c94baca3005283056c702442683950d404774ef27baf2fbb16ac55d72c0e4f9","21-field":"0x8966d3307b10f5555725e53d920a25c2c8c1ac45acf15f432b3b30d73f215de0"};
function fixture(profile="20-field"){
 const blockHash=hashes[profile];
 const expected={chainId:8453,transactionHash:h("1"),from:a("2"),to:a("3"),input:"0x12345678"};
 const canonicalBlock={hash:blockHash,number:"0x10",transactions:[h("1")],
 parentHash:h("1"),sha3Uncles:h("2"),miner:a("3"),stateRoot:h("4"),transactionsRoot:h("5"),receiptsRoot:h("6"),
 logsBloom:"0x"+"00".repeat(256),difficulty:"0x0",gasLimit:"0x1c9c380",gasUsed:"0x5208",timestamp:"0x6553f100",extraData:"0x1234",
 mixHash:h("7"),nonce:"0x0000000000000000",baseFeePerGas:"0x64",withdrawalsRoot:h("8"),blobGasUsed:"0x0",excessBlobGas:"0x0",parentBeaconBlockRoot:h("9")};
 if(profile==="21-field")canonicalBlock.requestsHash=h("a");
 return {expected,evidence:{chainId:"0x2105",
 transaction:{chainId:"0x2105",hash:h("1"),from:a("2"),to:a("3"),input:"0x12345678",value:"0x0",blockHash,blockNumber:"0x10",transactionIndex:"0x0",gas:"0x10000"},
 receipt:{transactionHash:h("1"),from:a("2"),to:a("3"),status:"0x1",contractAddress:null,blockHash,blockNumber:"0x10",transactionIndex:"0x0",gasUsed:"0x5208",effectiveGasPrice:"0x1"},
 canonicalBlock,finalizedBlock:{number:"0x11",hash:h("f")}}};
}
const inspect=(f,p="20-field")=>inspectReportedBaseHeader(f.expected,f.evidence,p);
for(const profile of Object.keys(hashes))test("independent synthetic "+profile+" header hash",()=>{
 const r=inspect(fixture(profile),profile);
 assert.equal(r.computedHeaderHash,hashes[profile]);assert.equal(r.reportedHeaderHashMatches,true);
 for(const flag of ["headerForkVerified","receiptHeaderAuthenticated","receiptInclusionProofVerified","transactionInclusionProofVerified","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
});
for(const [name,mutate] of [
 ["parent",b=>b.parentHash=h("a")],["state root",b=>b.stateRoot=h("a")],["receipt root",b=>b.receiptsRoot=h("a")],["transaction root",b=>b.transactionsRoot=h("a")],
 ["timestamp",b=>b.timestamp="0x6553f101"],["missing field",b=>delete b.withdrawalsRoot],
 ["noncanonical quantity",b=>b.baseFeePerGas="0x064"],["wrong nonce width",b=>b.nonce="0x0"],
 ["excess gas",b=>b.gasUsed="0x1c9c381"],["difficulty",b=>b.difficulty="0x1"],
 ["unexpected requests hash",b=>b.requestsHash=h("a")],["extra data too long",b=>b.extraData="0x"+"00".repeat(33)]
])test("reject header "+name,()=>{const f=fixture();mutate(f.evidence.canonicalBlock);assert.throws(()=>inspect(f),/Invalid reported Base header/);});
test("no automatic fork layout selection",()=>{
 assert.throws(()=>inspect(fixture(),"auto"),/Invalid reported Base header/);
 assert.throws(()=>inspect(fixture(),"21-field"),/Invalid reported Base header/);
 assert.throws(()=>inspect(fixture("21-field"),"20-field"),/Invalid reported Base header/);
});

import {readFileSync} from "node:fs";
import {inspectReportedBaseHeaderAndReceiptProof} from "./header-hash.mjs";
const external=JSON.parse(readFileSync(new URL("./receipt-trie-vectors.json",import.meta.url),"utf8"));
function composed(){
 const f=fixture(),e=f.evidence;
 // Independent Python/OpenSSL header hash using the fixed 130-receipt trie root.
 const blockHash="0xa3401d619a8e71aa03bd2f50d8016b775c4d95c7a642c2e8775fb93b8c1c13cc";
 e.canonicalBlock.hash=e.transaction.blockHash=e.receipt.blockHash=blockHash;
 e.canonicalBlock.receiptsRoot=external.root;
 e.canonicalBlock.gasUsed="0x29a810";
 e.canonicalBlock.transactions=Array(130).fill(h("7"));
 e.canonicalBlock.transactions[0]=f.expected.transactionHash;
 e.transaction.type=e.receipt.type="0x2";
 Object.assign(e.receipt,{cumulativeGasUsed:"0x5208",logsBloom:"0x"+"00".repeat(256),logs:[]});
 return f;
}
test("bind reported header and receipt path without authentication",()=>{
 const f=composed();
 const r=inspectReportedBaseHeaderAndReceiptProof(f.expected,f.evidence,"20-field",external.vectors[0].proof);
 assert.equal(r.reportedReceiptTriePathMatches,true);
 assert.equal(r.reportedHeaderHashMatches,true);
 assert.equal(r.receiptHeaderAuthenticated,false);
 assert.equal(r.receiptInclusionProofVerified,false);
 assert.equal(r.executable,false);
});
test("reject receipt proof substitution under matching header",()=>{
 const f=composed();
 assert.throws(()=>inspectReportedBaseHeaderAndReceiptProof(f.expected,f.evidence,"20-field",external.vectors[1].proof),/Invalid receipt trie proof/);
});

import {keccak_256} from "@noble/hashes/sha3";
import {inspectReportedBaseTransactionAndReceiptProof} from "./header-hash.mjs";
const rawBytes=x=>Buffer.from(x.slice(2),"hex");
const rawHex=x=>"0x"+x.toString("hex");
const digest=x=>Buffer.from(keccak_256(x));
function qbytes(x){
 let n=BigInt(x);if(n===0n)return Buffer.alloc(0);
 let h=n.toString(16);if(h.length%2)h="0"+h;return Buffer.from(h,"hex");
}
function encPrefix(n,s,l){
 if(n<56)return Buffer.from([s+n]);
 const b=qbytes(n);return Buffer.concat([Buffer.from([l+b.length]),b]);
}
function encode(x){
 if(Array.isArray(x)){const b=Buffer.concat(x.map(encode));return Buffer.concat([encPrefix(b.length,192,247),b]);}
 if(x.length===1&&x[0]<128)return x;
 return Buffer.concat([encPrefix(x.length,128,183),x]);
}
function reseal(f){
 const e=f.evidence,b=e.canonicalBlock;
 const fields=[rawBytes(b.parentHash),rawBytes(b.sha3Uncles),rawBytes(b.miner),rawBytes(b.stateRoot),
 rawBytes(b.transactionsRoot),rawBytes(b.receiptsRoot),rawBytes(b.logsBloom),qbytes(b.difficulty),
 qbytes(b.number),qbytes(b.gasLimit),qbytes(b.gasUsed),qbytes(b.timestamp),rawBytes(b.extraData),
 rawBytes(b.mixHash),rawBytes(b.nonce),qbytes(b.baseFeePerGas),rawBytes(b.withdrawalsRoot),
 qbytes(b.blobGasUsed),qbytes(b.excessBlobGas),rawBytes(b.parentBeaconBlockRoot)];
 if(Object.hasOwn(b,"requestsHash"))fields.push(rawBytes(b.requestsHash));
 b.hash=e.transaction.blockHash=e.receipt.blockHash=rawHex(digest(encode(fields)));
}
function fullFixture(){
 const f=fixture(),e=f.evidence,b=e.canonicalBlock;
 const tx=Buffer.concat([Buffer.from([2]),encode([qbytes(8453),qbytes(0),qbytes(1),qbytes(2),
 qbytes(e.transaction.gas),rawBytes(e.transaction.to),qbytes(0),rawBytes(e.transaction.input),
 [],qbytes(0),qbytes(1),qbytes(2)])]);
 const value=Buffer.concat([Buffer.from([2]),encode([qbytes(1),qbytes(21000),Buffer.alloc(256),[]])]);
 const key=Buffer.from([0x20,0x80]);
 const tn=encode([key,tx]),rn=encode([key,value]);
 f.expected.transactionHash=e.transaction.hash=e.receipt.transactionHash=b.transactions[0]=rawHex(digest(tx));
 e.transaction.type=e.receipt.type="0x2";
 Object.assign(e.receipt,{cumulativeGasUsed:"0x5208",logsBloom:"0x"+"00".repeat(256),logs:[]});
 b.transactionsRoot=rawHex(digest(tn));b.receiptsRoot=rawHex(digest(rn));reseal(f);
 return {f,raw:rawHex(tx),tp:[rawHex(tn)],rp:[rawHex(rn)]};
}
const both=x=>inspectReportedBaseTransactionAndReceiptProof(x.f.expected,x.f.evidence,"20-field",x.raw,x.tp,x.rp);
test("compose both trie paths and reported header at one transaction position",()=>{
 const r=both(fullFixture());
 for(const flag of ["reportedHeaderHashMatches","reportedReceiptTriePathMatches","reportedTransactionTriePathMatches","reportedRawTransactionHashMatches","reportedTransactionReceiptCommitmentsMatch"])assert.equal(r[flag],true);
 for(const flag of ["transactionSignatureVerified","transactionSenderRecovered","headerForkVerified","receiptHeaderAuthenticated","receiptInclusionProofVerified","transactionInclusionProofVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing transaction proof",x=>x.tp=[]],
 ["missing receipt proof",x=>x.rp=[]],
 ["transaction proof replaced by receipt proof",x=>x.tp=x.rp],
 ["receipt proof replaced by transaction proof",x=>x.rp=x.tp],
 ["raw bytes changed",x=>x.raw=x.raw.slice(0,-2)+"03"],
 ["header transaction root changed",x=>{x.f.evidence.canonicalBlock.transactionsRoot=h("9");reseal(x.f);}],
 ["header receipt root changed",x=>{x.f.evidence.canonicalBlock.receiptsRoot=h("9");reseal(x.f);}],
 ["receipt cumulative gas exceeds reconstructed block gas",x=>{x.f.evidence.canonicalBlock.gasUsed="0x5207";reseal(x.f);}]
])test("combined diagnostic rejects "+name,()=>{
 const x=fullFixture();mutate(x);assert.throws(()=>both(x),/Invalid (receipt trie proof|reported Base header)/);
});

import {inspectReportedBaseSignedCommitments} from "./header-hash.mjs";
const signedRaw="0x02f86982210580010283010000943333333333333333333333333333333333333333808412345678c001a0c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5a06e40920e0f5455129401136b00c44d07c3237b1738a77bfc96e65616b148ee30";
const signedSender="0x7e5f4552091a69125d5dfcb7b8c2659029395bdf";
function bindRaw(x,raw){
 const e=x.f.evidence,b=e.canonicalBlock,tx=rawBytes(raw);
 x.raw=raw;
 x.f.expected.transactionHash=e.transaction.hash=e.receipt.transactionHash=b.transactions[0]=rawHex(digest(tx));
 const node=encode([Buffer.from([0x20,0x80]),tx]);
 x.tp=[rawHex(node)];b.transactionsRoot=rawHex(digest(node));reseal(x.f);
 return x;
}
function signedFixture(){
 const x=fullFixture(),e=x.f.evidence;
 x.f.expected.from=e.transaction.from=e.receipt.from=signedSender;
 return bindRaw(x,signedRaw);
}
const signed=x=>inspectReportedBaseSignedCommitments(x.f.expected,x.f.evidence,"20-field",x.raw,x.tp,x.rp);
test("compose independent signed envelope with reported header and both trie commitments",()=>{
 const x=signedFixture(),r=signed(x);
 for(const flag of ["reportedSignedCommitmentsMatch","reportedTransactionReceiptCommitmentsMatch","reportedHeaderHashMatches","reportedReceiptTriePathMatches","reportedTransactionTriePathMatches","rawTransactionSignatureValid","rawTransactionSenderMatches"])assert.equal(r[flag],true);
 assert.equal(r.recoveredSender,signedSender);
 assert.equal(r.signingDigest,"0x5d7a5c4f9f69d86da7b898bb68b6e915929f355360530bd6a62c0732e16a073d");
 for(const flag of ["transactionSignatureVerified","transactionSenderRecovered","headerForkVerified","receiptHeaderAuthenticated","receiptInclusionProofVerified","transactionInclusionProofVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
test("internally consistent reported sender cannot override recovered signer",()=>{
 const x=signedFixture(),e=x.f.evidence;
 x.f.expected.from=e.transaction.from=e.receipt.from=a("8");
 assert.equal(both(x).reportedTransactionReceiptCommitmentsMatch,true);
 assert.throws(()=>signed(x),/Invalid receipt trie proof/);
});
test("structural commitment success cannot substitute for signature recovery",()=>{
 const x=fullFixture();
 assert.equal(both(x).reportedTransactionReceiptCommitmentsMatch,true);
 assert.throws(()=>signed(x),/Invalid receipt trie proof/);
});
for(const [name,mutate] of [
 ["replaced receipt proof",x=>x.rp=x.tp],
 ["replaced transaction proof",x=>x.tp=x.rp],
 ["missing receipt proof",x=>x.rp=[]],
 ["reconstructed header mismatch",x=>x.f.evidence.canonicalBlock.stateRoot=h("9")],
 ["raw signature bytes changed",x=>x.raw=x.raw.slice(0,-2)+"31"],
 ["cumulative gas above block gas",x=>{x.f.evidence.canonicalBlock.gasUsed="0x5207";reseal(x.f);}]
])test("signed composition rejects "+name,()=>{
 const x=signedFixture();mutate(x);assert.throws(()=>signed(x),/Invalid (receipt trie proof|reported Base header)/);
});

import {inspectReportedBaseHeaderAncestry} from "./header-hash.mjs";
function chainFixture(){
 const f=fixture(),descendants=[];
 let previous=f.evidence.canonicalBlock;
 for(let i=1;i<=3;i++){
  const b={...previous,parentHash:previous.hash,number:"0x"+(16+i).toString(16),
   timestamp:"0x"+(BigInt(previous.timestamp)+2n).toString(16)};
  const temp=fixture();temp.evidence.canonicalBlock=b;reseal(temp);
  descendants.push({layout:"20-field",header:b});previous=b;
 }
 f.evidence.finalizedBlock={number:previous.number,hash:previous.hash};
 return {f,descendants};
}
const ancestry=x=>inspectReportedBaseHeaderAncestry(x.f.expected,x.f.evidence,"20-field",x.descendants);
test("contiguous reconstructed header chain reaches reported endpoint only",()=>{
 const x=chainFixture(),r=ancestry(x);
 assert.equal(r.reportedHeaderAncestryMatches,true);
 assert.equal(r.reportedAncestryDistance,3);
 assert.equal(r.reportedAncestryEndpointHash,x.f.evidence.finalizedBlock.hash);
 for(const flag of ["headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","transactionInclusionProofVerified","receiptInclusionProofVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
test("same-height endpoint requires no descendants",()=>{
 const f=fixture();f.evidence.finalizedBlock={number:f.evidence.canonicalBlock.number,hash:f.evidence.canonicalBlock.hash};
 assert.equal(ancestry({f,descendants:[]}).reportedAncestryDistance,0);
});
function resealDescendant(entry){
 const temp=fixture();temp.evidence.canonicalBlock=entry.header;reseal(temp);
}
for(const [name,mutate] of [
 ["missing descendant",x=>x.descendants.pop()],
 ["extra descendant",x=>x.descendants.push(x.descendants[2])],
 ["reordered descendants",x=>x.descendants.reverse()],
 ["sparse descendants",x=>delete x.descendants[1]],
 ["oversized ancestry",x=>x.descendants=Array(129).fill(x.descendants[0])],
 ["wrong reported endpoint hash",x=>x.f.evidence.finalizedBlock.hash=h("f")],
 ["wrong reported endpoint height",x=>x.f.evidence.finalizedBlock.number="0x14"],
 ["mutated root",x=>x.descendants[0].header.stateRoot=h("f")],
 ["resealed unrelated parent",x=>{x.descendants[0].header.parentHash=h("f");resealDescendant(x.descendants[0]);}],
 ["resealed skipped height",x=>{x.descendants[0].header.number="0x12";resealDescendant(x.descendants[0]);}],
 ["resealed nonincreasing time",x=>{x.descendants[0].header.timestamp=x.f.evidence.canonicalBlock.timestamp;resealDescendant(x.descendants[0]);}],
 ["unsupported layout",x=>x.descendants[0].layout="auto"]
])test("reported ancestry rejects "+name,()=>{
 const x=chainFixture();mutate(x);assert.throws(()=>ancestry(x),/Invalid reported Base header/);
});

import {inspectReportedBaseSignedAncestry} from "./header-hash.mjs";
function signedChainFixture(){
 const x=signedFixture(),descendants=[];
 let previous=x.f.evidence.canonicalBlock;
 for(let i=1;i<=3;i++){
  const b={...previous,parentHash:previous.hash,number:"0x"+(16+i).toString(16),
   timestamp:"0x"+(BigInt(previous.timestamp)+2n).toString(16)};
  const entry={layout:"20-field",header:b};
  resealDescendant(entry);descendants.push(entry);previous=b;
 }
 x.f.evidence.finalizedBlock={number:previous.number,hash:previous.hash};
 return {...x,descendants};
}
const signedAncestry=x=>inspectReportedBaseSignedAncestry(x.f.expected,x.f.evidence,"20-field",x.raw,x.tp,x.rp,x.descendants);
test("signed commitments and contiguous ancestry agree without authenticated checkpoint",()=>{
 const x=signedChainFixture(),r=signedAncestry(x);
 for(const flag of ["reportedSignedAncestryMatches","reportedHeaderAncestryMatches","reportedSignedCommitmentsMatch","reportedHeaderHashMatches","reportedTransactionTriePathMatches","reportedReceiptTriePathMatches","rawTransactionSignatureValid","rawTransactionSenderMatches"])assert.equal(r[flag],true);
 assert.equal(r.recoveredSender,signedSender);
 assert.equal(r.reportedAncestryDistance,3);
 assert.equal(r.reportedAncestryEndpointHash,x.f.evidence.finalizedBlock.hash);
 for(const flag of ["authenticatedCheckpointVerified","headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","transactionSignatureVerified","transactionSenderRecovered","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","providerIndependenceVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
test("signed same-height endpoint is consistency only",()=>{
 const x=signedChainFixture(),b=x.f.evidence.canonicalBlock;
 x.descendants=[];x.f.evidence.finalizedBlock={number:b.number,hash:b.hash};
 const r=signedAncestry(x);assert.equal(r.reportedAncestryDistance,0);
 assert.equal(r.authenticatedCheckpointVerified,false);
 assert.equal(r.receiptFinalityVerified,false);
});
test("independently valid ancestry cannot substitute a different base header",()=>{
 const x=signedChainFixture(),other=chainFixture();
 x.descendants=other.descendants;x.f.evidence.finalizedBlock=other.f.evidence.finalizedBlock;
 assert.equal(ancestry(other).reportedHeaderAncestryMatches,true);
 assert.throws(()=>signedAncestry(x),/Invalid reported Base header/);
});
test("matching ancestry cannot authorize a falsified sender",()=>{
 const x=signedChainFixture(),e=x.f.evidence;
 x.f.expected.from=e.transaction.from=e.receipt.from=a("8");
 assert.equal(ancestry(x).reportedHeaderAncestryMatches,true);
 assert.throws(()=>signedAncestry(x),/Invalid receipt trie proof/);
});
for(const [name,mutate] of [
 ["missing descendant",x=>x.descendants.pop()],
 ["sparse descendant",x=>delete x.descendants[1]],
 ["reordered descendants",x=>x.descendants.reverse()],
 ["endpoint substitution",x=>x.f.evidence.finalizedBlock.hash=h("f")],
 ["receipt proof substitution",x=>x.rp=x.tp],
 ["transaction proof substitution",x=>x.tp=x.rp],
 ["signature byte alteration",x=>x.raw=x.raw.slice(0,-2)+"31"],
 ["altered receipt cumulative gas",x=>x.f.evidence.receipt.cumulativeGasUsed="0x5209"]
])test("signed ancestry rejects "+name,()=>{
 const x=signedChainFixture();mutate(x);assert.throws(()=>signedAncestry(x),/Invalid (receipt trie proof|reported Base header)/);
});

import {inspectReportedBaseOutputRoot} from "./header-hash.mjs";
function outputFixture(accountMutate=()=>{},address="0x4200000000000000000000000000000000000016"){
 const x=chainFixture(),last=x.descendants.at(-1),b=last.header;
 const fields=[qbytes(1),qbytes(0),rawBytes(h("a")),rawBytes(h("b"))];
 accountMutate(fields);
 const account=encode(fields);
 const key=Buffer.concat([Buffer.from([0x20]),digest(rawBytes(address))]);
 const node=encode([key,account]);
 b.stateRoot=rawHex(digest(node));resealDescendant(last);
 x.f.evidence.finalizedBlock={number:b.number,hash:b.hash};
 const version=h("0"),storageRoot=h("a");
 const outputRoot=rawHex(digest(Buffer.concat([rawBytes(version),rawBytes(b.stateRoot),rawBytes(storageRoot),rawBytes(b.hash)])));
 return {...x,output:{version,blockNumber:b.number,blockHash:b.hash,stateRoot:b.stateRoot,
  messagePasserStorageRoot:storageRoot,outputRoot,accountRlp:rawHex(account),accountProof:[rawHex(node)]}};
}
const outputInspect=x=>inspectReportedBaseOutputRoot(x.f.expected,x.f.evidence,"20-field",x.descendants,x.output);
test("candidate v0 output root binds endpoint state and fixed message passer account",()=>{
 const x=outputFixture(),r=outputInspect(x);
 assert.equal(r.reportedOutputRootMatches,true);
 assert.equal(r.reportedMessagePasserAccountPathMatches,true);
 assert.equal(r.computedOutputRoot,x.output.outputRoot);
 assert.equal(r.reportedOutputStateRoot,x.output.stateRoot);
 assert.equal(r.reportedOutputBlockHash,x.output.blockHash);
 assert.equal(r.reportedMessagePasserStorageRoot,h("a"));
 assert.equal(r.reportedMessagePasserCodeHash,h("b"));
 for(const flag of ["outputRootVersionVerified","l1OutputCommitmentAuthenticated","messagePasserDeploymentVerified","authenticatedCheckpointVerified","headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["nonzero version",x=>x.output.version=h("1")],
 ["wrong output root",x=>x.output.outputRoot=h("f")],
 ["wrong block hash",x=>x.output.blockHash=h("f")],
 ["wrong block height",x=>x.output.blockNumber="0x12"],
 ["receipt-block state root substitution",x=>x.output.stateRoot=x.f.evidence.canonicalBlock.stateRoot],
 ["wrong message passer storage root",x=>x.output.messagePasserStorageRoot=h("f")],
 ["missing account proof",x=>x.output.accountProof=[]],
 ["extra proof node",x=>x.output.accountProof.push(x.output.accountProof[0])],
 ["altered account encoding",x=>x.output.accountRlp=x.output.accountRlp.slice(0,-2)+"ff"],
 ["wrong endpoint ancestry",x=>x.descendants.pop()]
])test("output candidate rejects "+name,()=>{
 const x=outputFixture();mutate(x);assert.throws(()=>outputInspect(x),/Invalid (receipt trie proof|reported Base header)/);
});
for(const [name,mutate] of [
 ["noncanonical nonce",f=>f[0]=Buffer.from([0])],
 ["oversized nonce",f=>f[0]=Buffer.alloc(9,1)],
 ["noncanonical balance",f=>f[1]=Buffer.from([0])],
 ["invalid storage root width",f=>f[2]=Buffer.alloc(31,1)],
 ["empty account code hash",f=>f[3]=digest(Buffer.alloc(0))],
 ["missing account field",f=>f.pop()]
])test("output candidate rejects account "+name+" under matching state root",()=>{
 assert.throws(()=>outputInspect(outputFixture(mutate)),/Invalid receipt trie proof/);
});
test("output candidate rejects proof for a different account address",()=>{
 assert.throws(()=>outputInspect(outputFixture(()=>{},"0x4200000000000000000000000000000000000017")),/Invalid receipt trie proof/);
});

import {inspectReportedBaseSignedOutput} from "./header-hash.mjs";
// Fixed independent Python RLP / OpenSSL Keccak vector for the synthetic signed
// three-descendant fixture. Not real Base execution-client or L1 evidence.
const outputVector=Object.freeze({
 baseHash:"0xc2611a830c66167ce0a68342a91d2fd3d3a1eda4665dded8be999aa219894776",
 endpointHash:"0x0a05920a62daa998af2974e25fb3383ebde2f0bba84de35e60677849f8aeb4cf",
 stateRoot:"0x12287f4fabd8612fb661ddf8a2af974ba31b669404501abdfadc0c112f2c0bba",
 accountRlp:"0xf8440180a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
 accountProof:["0xf86aa120542220b0147f4cc0e0156d993334777d699c312c2fe454f8b3fa338ed309f4a0b846f8440180a0aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa0bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"],
 outputRoot:"0x5cb2d7023858473872407df67f910465ce3bdf9f67d481149a7b21fc8d7ef6e9"
});
function signedOutputFixture(){
 const x=signedChainFixture(),last=x.descendants.at(-1),b=last.header;
 b.stateRoot=outputVector.stateRoot;resealDescendant(last);
 x.f.evidence.finalizedBlock={number:b.number,hash:b.hash};
 x.output={version:h("0"),blockNumber:b.number,blockHash:b.hash,stateRoot:b.stateRoot,
  messagePasserStorageRoot:h("a"),outputRoot:outputVector.outputRoot,
  accountRlp:outputVector.accountRlp,accountProof:[...outputVector.accountProof]};
 return x;
}
const signedOutput=x=>inspectReportedBaseSignedOutput(x.f.expected,x.f.evidence,"20-field",x.raw,x.tp,x.rp,x.descendants,x.output);
test("signed output composition matches independently generated synthetic commitments",()=>{
 const x=signedOutputFixture();
 assert.equal(x.f.evidence.canonicalBlock.hash,outputVector.baseHash);
 assert.equal(x.f.evidence.finalizedBlock.hash,outputVector.endpointHash);
 const r=signedOutput(x);
 for(const flag of ["reportedSignedOutputMatches","reportedSignedAncestryMatches","reportedSignedCommitmentsMatch","reportedHeaderAncestryMatches","reportedOutputRootMatches","reportedMessagePasserAccountPathMatches","rawTransactionSignatureValid","rawTransactionSenderMatches","reportedTransactionTriePathMatches","reportedReceiptTriePathMatches"])assert.equal(r[flag],true);
 assert.equal(r.computedOutputRoot,outputVector.outputRoot);
 assert.equal(r.reportedOutputBlockHash,outputVector.endpointHash);
 assert.equal(r.recoveredSender,signedSender);
 for(const flag of ["outputRootVersionVerified","l1OutputCommitmentAuthenticated","messagePasserDeploymentVerified","authenticatedCheckpointVerified","headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","transactionSignatureVerified","transactionSenderRecovered","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","providerIndependenceVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
test("separately consistent output cannot substitute a different chain",()=>{
 const x=signedOutputFixture(),other=outputFixture();
 assert.equal(outputInspect(other).reportedOutputRootMatches,true);
 x.descendants=other.descendants;x.f.evidence.finalizedBlock=other.f.evidence.finalizedBlock;x.output=other.output;
 assert.throws(()=>signedOutput(x),/Invalid reported Base header/);
});
test("reported output cannot override recovered signer",()=>{
 const x=signedOutputFixture(),e=x.f.evidence;
 x.f.expected.from=e.transaction.from=e.receipt.from=a("8");
 assert.equal(outputInspect(x).reportedOutputRootMatches,true);
 assert.throws(()=>signedOutput(x),/Invalid receipt trie proof/);
});
for(const [name,mutate] of [
 ["missing account path",x=>x.output.accountProof=[]],
 ["different state root",x=>x.output.stateRoot=h("f")],
 ["different output hash",x=>x.output.outputRoot=h("f")],
 ["receipt proof replaced",x=>x.rp=x.tp],
 ["transaction proof replaced",x=>x.tp=x.rp],
 ["missing descendant",x=>x.descendants.pop()],
 ["raw bytes altered",x=>x.raw=x.raw.slice(0,-2)+"31"]
])test("signed output rejects "+name,()=>{
 const x=signedOutputFixture();mutate(x);assert.throws(()=>signedOutput(x),/Invalid (receipt trie proof|reported Base header)/);
});

import {inspectReportedAccountStorageProof} from "./receipt-mpt.mjs";
function storageFixture(value="0x80",accountMutate=()=>{},keyAddress=a("3"),keySlot=h("4")){
 const address=a("3"),slot=h("4"),codeHash=h("b");
 const storageNode=encode([Buffer.concat([Buffer.from([0x20]),digest(rawBytes(keySlot))]),encode(qbytes(BigInt(value)))]);
 const storageRoot=digest(storageNode);
 const fields=[qbytes(1),qbytes(0),storageRoot,rawBytes(codeHash)];accountMutate(fields);
 const account=encode(fields);
 const accountNode=encode([Buffer.concat([Buffer.from([0x20]),digest(rawBytes(keyAddress))]),account]);
 return {expected:{stateRoot:rawHex(digest(accountNode)),address,slot,codeHash,value},
 evidence:{accountRlp:rawHex(account),accountProof:[rawHex(accountNode)],storageProof:[rawHex(storageNode)]}};
}
const storageInspect=x=>inspectReportedAccountStorageProof(x.expected,x.evidence);
for(const value of ["0x1","0x7f","0x80","0x"+"ff".repeat(32)])test("reported nonzero storage inclusion "+value,()=>{
 const x=storageFixture(value),r=storageInspect(x);
 assert.equal(r.reportedAccountPathMatches,true);assert.equal(r.reportedStoragePathMatches,true);
 assert.equal(r.reportedStorageValue,value);assert.equal(r.reportedStorageSlot,x.expected.slot);
 for(const flag of ["accountDeploymentVerified","storageSlotSemanticsVerified","l1StateRootAuthenticated","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["different state root",x=>x.expected.stateRoot=h("f")],
 ["different account",x=>x.expected.address=a("4")],
 ["different code hash",x=>x.expected.codeHash=h("f")],
 ["different slot",x=>x.expected.slot=h("5")],
 ["different value",x=>x.expected.value="0x81"],
 ["zero value unsupported",x=>x.expected.value="0x0"],
 ["leading zero",x=>x.expected.value="0x080"],
 ["value overflow",x=>x.expected.value="0x1"+"00".repeat(32)],
 ["short slot",x=>x.expected.slot="0x04"],
 ["missing account proof",x=>x.evidence.accountProof=[]],
 ["missing storage proof",x=>x.evidence.storageProof=[]],
 ["extra storage proof",x=>x.evidence.storageProof.push(x.evidence.storageProof[0])],
 ["swapped proofs",x=>{[x.evidence.accountProof,x.evidence.storageProof]=[x.evidence.storageProof,x.evidence.accountProof];}]
])test("reported storage rejects "+name,()=>{const x=storageFixture();mutate(x);assert.throws(()=>storageInspect(x),/Invalid receipt trie proof/);});
test("reported storage rejects account with invalid nonce under matching root",()=>{
 assert.throws(()=>storageInspect(storageFixture("0x80",f=>f[0]=Buffer.from([0]))),/Invalid receipt trie proof/);
});
test("reported storage rejects unrelated account path under matching root",()=>{
 assert.throws(()=>storageInspect(storageFixture("0x80",()=>{},a("4"))),/Invalid receipt trie proof/);
});
test("reported storage rejects unrelated slot under matching storage root",()=>{
 assert.throws(()=>storageInspect(storageFixture("0x80",()=>{},a("3"),h("5"))),/Invalid receipt trie proof/);
});

import {inspectReportedBaseIsthmusSignedOutput} from "./header-hash.mjs";
const emptyRequests="0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
function isthmusFixture(timestamp=1746806401,mutate=()=>{}){
 const x=signedFixture(),b=x.f.evidence.canonicalBlock;
 b.timestamp="0x"+timestamp.toString(16);
 b.requestsHash=emptyRequests;
 b.withdrawalsRoot=h("a");b.stateRoot=outputVector.stateRoot;
 mutate(b);reseal(x.f);
 x.f.evidence.finalizedBlock={number:b.number,hash:b.hash};
 const version=h("0"),storageRoot=h("a");
 x.descendants=[];
 x.output={version,blockNumber:b.number,blockHash:b.hash,stateRoot:b.stateRoot,
  messagePasserStorageRoot:storageRoot,
  outputRoot:rawHex(digest(Buffer.concat([rawBytes(version),rawBytes(b.stateRoot),rawBytes(storageRoot),rawBytes(b.hash)]))),
  accountRlp:outputVector.accountRlp,accountProof:[...outputVector.accountProof]};
 x.profile=Object.hasOwn(b,"requestsHash")?"21-field":"20-field";
 return x;
}
const isthmusInspect=x=>inspectReportedBaseIsthmusSignedOutput(x.f.expected,x.f.evidence,x.profile,x.raw,x.tp,x.rp,x.descendants,x.output);
const legacyOutput=x=>inspectReportedBaseSignedOutput(x.f.expected,x.f.evidence,x.profile,x.raw,x.tp,x.rp,x.descendants,x.output);
for(const timestamp of [1746806401,1764691200])test("pinned Isthmus source interval accepts boundary "+timestamp,()=>{
 const r=isthmusInspect(isthmusFixture(timestamp));
 assert.equal(r.reportedIsthmusHistoricalProfileMatches,true);
 assert.equal(r.reportedEndpointWithdrawalsRootMatchesAccount,true);
 assert.equal(r.reportedEmptyExecutionRequestsHashesMatch,true);
 assert.equal(r.reportedSignedOutputMatches,true);
 assert.equal(r.sourceCommit,"8ab2a3f18bfb969da43708b889d528a5669c39a5");
 for(const flag of ["outputRootVersionVerified","headerForkVerified","messagePasserDeploymentVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptHeaderAuthenticated","receiptFinalityVerified","transactionSignatureVerified","transactionSenderRecovered","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","providerIndependenceVerified","executionReady","executable"])assert.equal(r[flag],false);
});
for(const [name,timestamp,mutate] of [
 ["before Isthmus",1746806400,()=>{}],
 ["at Jovian",1764691201,()=>{}],
 ["later Base upgrade",1793901600,()=>{}],
 ["wrong requests hash",1746806401,b=>b.requestsHash=h("f")],
 ["20-field layout",1746806401,b=>delete b.requestsHash],
 ["withdrawals root disagrees with proved storage root",1746806401,b=>b.withdrawalsRoot=h("f")]
])test("source profile rejects otherwise consistent "+name,()=>{
 const x=isthmusFixture(timestamp,mutate);
 assert.equal(legacyOutput(x).reportedSignedOutputMatches,true);
 assert.throws(()=>isthmusInspect(x),/Invalid reported Base header/);
});
test("source profile rejects incorrect account proof",()=>{
 const x=isthmusFixture();x.output.accountProof=[];
 assert.throws(()=>isthmusInspect(x),/Invalid receipt trie proof/);
});

import {inspectReportedBaseJovianSignedOutput} from "./header-hash.mjs";
function jovianFixture(timestamp=1764691201,mutate=()=>{}){
 return isthmusFixture(timestamp,b=>{
  // Pinned upstream JovianExtraData::encode test vector: 8/8/257.
  b.extraData="0x0100000008000000080000000000000101";
  b.blobGasUsed="0x123";
  mutate(b);
 });
}
const jovianInspect=x=>inspectReportedBaseJovianSignedOutput(x.f.expected,x.f.evidence,x.profile,x.raw,x.tp,x.rp,x.descendants,x.output);
for(const timestamp of [1764691201,1779991199])test("pinned Jovian interval and extra data boundary "+timestamp,()=>{
 const r=jovianInspect(jovianFixture(timestamp));
 for(const flag of ["reportedJovianHistoricalProfileMatches","reportedEndpointWithdrawalsRootMatchesAccount","reportedEmptyExecutionRequestsHashesMatch","reportedJovianExtraDataShapeMatches","reportedZeroExcessBlobGas","reportedSignedOutputMatches"])assert.equal(r[flag],true);
 assert.equal(r.reportedEndpointDaFootprint,"0x123");
 assert.equal(r.reportedEndpointFeeDenominator,8);
 assert.equal(r.reportedEndpointFeeElasticity,8);
 assert.equal(r.reportedEndpointMinBaseFee,"257");
 for(const flag of ["daFootprintVerified","baseFeeTransitionVerified","headerForkVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
test("Jovian shape permits zero reported DA footprint",()=>{
 assert.equal(jovianInspect(jovianFixture(1764691201,b=>b.blobGasUsed="0x0")).reportedEndpointDaFootprint,"0x0");
});
for(const [name,timestamp,mutate] of [
 ["pre-Jovian",1764691200,()=>{}],
 ["Azul boundary",1779991200,()=>{}],
 ["extra data short",1764691201,b=>b.extraData="0x010000000800000008"],
 ["extra data long",1764691201,b=>b.extraData+="00"],
 ["extra data version",1764691201,b=>b.extraData="0x00"+b.extraData.slice(4)],
 ["nonzero excess blob gas",1764691201,b=>b.excessBlobGas="0x1"],
 ["wrong requests hash",1764691201,b=>b.requestsHash=h("f")],
 ["missing requests hash",1764691201,b=>delete b.requestsHash],
 ["wrong withdrawals root",1764691201,b=>b.withdrawalsRoot=h("f")],
 ["unsupported access list commitment",1764691201,b=>b.blockAccessListHash=h("f")],
 ["unsupported slot number",1764691201,b=>b.slotNumber="0x1"]
])test("Jovian diagnostic rejects otherwise consistent "+name,()=>{
 const x=jovianFixture(timestamp,mutate);
 assert.equal(legacyOutput(x).reportedSignedOutputMatches,true);
 assert.throws(()=>jovianInspect(x),/Invalid reported Base header/);
});
test("Jovian diagnostic rejects missing endpoint account proof",()=>{
 const x=jovianFixture();x.output.accountProof=[];
 assert.throws(()=>jovianInspect(x),/Invalid receipt trie proof/);
});

import {describePinnedBaseTimestamp,inspectReportedBaseStaticPreDenimSignedOutput} from "./header-hash.mjs";
const genesisTime=1686789347,denimHeight=53556127;
const quantityHex=n=>"0x"+n.toString(16);
test("static Base schedule derives genesis and Denim activation height",()=>{
 const r=describePinnedBaseTimestamp("0x0");
 assert.equal(r.staticExpectedTimestamp,quantityHex(genesisTime));
 assert.equal(r.staticExpectedMillisPart,0);
 assert.equal(r.staticDenimHeight,quantityHex(denimHeight));
 assert.equal(r.staticSubsecondSchedule,false);
 assert.equal(r.effectiveForkActivationVerified,false);
});
for(const [height,time,part,subsecond] of [
 [denimHeight-1,1793901599,0,false],
 [denimHeight,1793901601,0,true],
 [denimHeight+1,1793901601,200,true],
 [denimHeight+4,1793901601,800,true],
 [denimHeight+5,1793901602,0,true]
])test("static Denim timestamp boundary at height "+height,()=>{
 const r=describePinnedBaseTimestamp(quantityHex(height));
 assert.equal(r.staticExpectedTimestamp,quantityHex(time));
 assert.equal(r.staticExpectedMillisPart,part);
 assert.equal(r.staticSubsecondSchedule,subsecond);
 assert.equal(r.headerForkVerified,false);
});
for(const bad of ["0x00","0xA","0x10000000000000000","0xffffffffffffffff"])test("static timestamp rejects "+bad,()=>assert.throws(()=>describePinnedBaseTimestamp(bad),/Invalid reported Base header/));
function staticFixture(timestamp,mutate=()=>{}){
 const x=isthmusFixture(timestamp,b=>{
  const jovian=timestamp>=1764691201;
  b.extraData=jovian?"0x0100000008000000080000000000000101":"0x00000000fa00000006";
  b.blobGasUsed=jovian?"0x123":"0x0";
  b.number=quantityHex(Math.floor((timestamp-genesisTime)/2));
  mutate(b);
 });
 x.f.evidence.transaction.blockNumber=x.f.evidence.receipt.blockNumber=x.f.evidence.canonicalBlock.number;
 return x;
}
const staticInspect=x=>inspectReportedBaseStaticPreDenimSignedOutput(x.f.expected,x.f.evidence,x.profile,x.raw,x.tp,x.rp,x.descendants,x.output);
for(const [timestamp,expectedFork] of [[1746806401,"isthmus"],[1764691201,"jovian"],[1779991201,"azul"],[1782410401,"beryl"],[1790791201,"cobalt"],[1793901599,"cobalt"]])test("static selected header rules match "+expectedFork+" at "+timestamp,()=>{
 const r=staticInspect(staticFixture(timestamp));
 assert.equal(r.staticEndpointForkLabel,expectedFork);
 assert.equal(r.reportedStaticPreDenimSelectedRulesMatch,true);
 assert.equal(r.reportedStaticTimestampScheduleMatches,true);
 for(const flag of ["effectiveForkActivationVerified","daFootprintVerified","baseFeeTransitionVerified","headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,timestamp,mutate] of [
 ["pre-Isthmus",1746806399,()=>{}],
 ["off-schedule second",1790791202,()=>{}],
 ["wrong height",1790791201,b=>b.number=quantityHex(BigInt(b.number)+1n)],
 ["post-Denim height with pre-Denim timestamp",1793901599,b=>b.number=quantityHex(denimHeight)],
 ["Denim activation",1793901601,()=>{}],
 ["Isthmus nonzero blob gas",1746806401,b=>b.blobGasUsed="0x1"],
 ["Isthmus wrong extraData version",1746806401,b=>b.extraData="0x01000000fa00000006"],
 ["zero denominator",1790791201,b=>b.extraData="0x0100000000000000080000000000000101"],
 ["zero elasticity",1790791201,b=>b.extraData="0x0100000008000000000000000000000101"],
 ["nonzero excess blob gas",1790791201,b=>b.excessBlobGas="0x1"],
 ["wrong requests hash",1790791201,b=>b.requestsHash=h("f")],
 ["wrong endpoint withdrawals root",1790791201,b=>b.withdrawalsRoot=h("f")],
 ["unsupported slot number",1790791201,b=>b.slotNumber="0x1"]
])test("static profile rejects otherwise consistent "+name,()=>{
 const x=staticFixture(timestamp,mutate);
 assert.equal(legacyOutput(x).reportedSignedOutputMatches,true);
 assert.throws(()=>staticInspect(x),/Invalid reported Base header/);
});

import {inspectReportedBaseStaticDenimHeader} from "./header-hash.mjs";
function denimFixture(offset=0,mutate=()=>{},position=1){
 const f=fixture("21-field"),b=f.evidence.canonicalBlock;
 const height=denimHeight+offset,schedule=describePinnedBaseTimestamp(quantityHex(height));
 b.number=quantityHex(height);b.timestamp=schedule.staticExpectedTimestamp;
 b.requestsHash=emptyRequests;b.extraData="0x0100000008000000080000000000000101";
 const word=Buffer.alloc(32);word.writeBigUInt64BE(BigInt(height),24);
 const domain=Buffer.alloc(32);domain[31]=3;
 const source=digest(Buffer.concat([domain,digest(word)]));
 const calldata=Buffer.alloc(36);rawBytes("0x86bdf394").copy(calldata);calldata.writeUInt16BE(schedule.staticExpectedMillisPart,34);
 const fields=[source,rawBytes("0xdeaddeaddeaddeaddeaddeaddeaddeaddead0001"),
 rawBytes("0x4200000000000000000000000000000000000030"),qbytes(0),qbytes(0),qbytes(1000000),qbytes(0),calldata];
 mutate(fields,b);
 const raw=Buffer.concat([Buffer.from([0x7e]),encode(fields)]);
 // Two synthetic transaction leaves at indices 0 and 1, with exact trie paths.
 // The other transaction is opaque synthetic bytes, not execution evidence.
 const leaf=encode([Buffer.from([position===1?0x31:0x30]),raw]);
 const other=encode([Buffer.from([position===1?0x30:0x31]),Buffer.alloc(40,42)]);
 const branch=Array.from({length:17},()=>Buffer.alloc(0));
 branch[position===1?0:8]=digest(leaf);branch[position===1?8:0]=digest(other);
 const root=encode(branch);b.transactionsRoot=rawHex(digest(root));reseal(f);
 return {b,raw:rawHex(raw),proof:[rawHex(root),rawHex(leaf)]};
}
const denimInspect=x=>inspectReportedBaseStaticDenimHeader(x.b,x.raw,x.proof);
for(const [offset,part] of [[0,0],[1,200],[2,400],[3,600],[4,800],[5,0]])test("static Denim metadata matches slot "+offset,()=>{
 const x=denimFixture(offset),r=denimInspect(x);
 assert.equal(r.reportedStaticDenimMetadataMatches,true);
 assert.equal(r.reportedBaseTimeDepositPathMatches,true);
 assert.equal(r.reportedBaseTimeMillisPart,part);
 assert.equal(r.reportedBaseTimeTransactionIndex,"0x1");
 assert.equal(r.computedHeaderHash,x.b.hash);
 for(const flag of ["effectiveForkActivationVerified","headerForkVerified","baseTimeExecutionVerified","receiptHeaderAuthenticated","transactionInclusionProofVerified","receiptInclusionProofVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["source hash",f=>f[0]=Buffer.alloc(32,1)],
 ["sender",f=>f[1]=Buffer.alloc(20,1)],
 ["recipient",f=>f[2]=Buffer.alloc(20,1)],
 ["mint",f=>f[3]=qbytes(1)],
 ["noncanonical zero",f=>f[4]=Buffer.from([0])],
 ["value",f=>f[4]=qbytes(1)],
 ["gas",f=>f[5]=qbytes(999999)],
 ["system flag",f=>f[6]=qbytes(1)],
 ["selector",f=>f[7][0]^=1],
 ["padding",f=>f[7][4]=1],
 ["wrong slot",f=>f[7].writeUInt16BE(400,34)],
 ["unaligned millis",f=>f[7].writeUInt16BE(201,34)],
 ["extra field",f=>f.push(Buffer.alloc(0))]
])test("Denim metadata rejects resealed invalid "+name,()=>assert.throws(()=>denimInspect(denimFixture(1,mutate)),/Invalid receipt trie proof/));
test("Denim metadata at index zero cannot substitute index one",()=>assert.throws(()=>denimInspect(denimFixture(1,()=>{},0)),/Invalid receipt trie proof/));
for(const [name,mutate] of [
 ["missing proof",x=>x.proof=[]],
 ["extra proof",x=>x.proof.push(x.proof[1])],
 ["wrong header hash",x=>x.b.hash=h("f")],
 ["wrong typed envelope",x=>x.raw="0x02"+x.raw.slice(4)]
])test("Denim metadata rejects "+name,()=>{const x=denimFixture(1);mutate(x);assert.throws(()=>denimInspect(x),/Invalid (receipt trie proof|reported Base header)/);});
test("Denim metadata rejects resealed off-schedule timestamp",()=>assert.throws(()=>denimInspect(denimFixture(1,(_,b)=>b.timestamp=quantityHex(BigInt(b.timestamp)+1n))),/Invalid reported Base header/));

import {inspectReportedBaseStaticDenimAncestry} from "./header-hash.mjs";
function denimChain(offset=0,count=6){
 const entries=[];
 for(let i=0;i<count;i++){
  const x=denimFixture(offset+i,(_,b)=>{if(i)b.parentHash=entries[i-1].header.hash;});
  entries.push({header:x.b,rawTransaction:x.raw,proof:x.proof});
 }
 const b=entries.at(-1).header;
 return {entries,endpoint:{hash:b.hash,number:b.number}};
}
const denimAncestry=x=>inspectReportedBaseStaticDenimAncestry(x.entries,x.endpoint);
test("Denim ancestry accepts same-second blocks and second rollover",()=>{
 const x=denimChain(),r=denimAncestry(x);
 assert.equal(r.reportedStaticDenimAncestryMatches,true);
 assert.equal(r.reportedAncestryDistance,5);
 assert.equal(r.reportedAncestryStartHash,x.entries[0].header.hash);
 assert.equal(r.reportedAncestryEndpointHash,x.endpoint.hash);
 for(const flag of ["effectiveForkActivationVerified","headerForkVerified","baseTimeExecutionVerified","receiptHeaderAuthenticated","transactionInclusionProofVerified","receiptInclusionProofVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
test("Denim ancestry accepts zero-distance reported endpoint",()=>assert.equal(denimAncestry(denimChain(2,1)).reportedAncestryDistance,0));
for(const [name,mutate] of [
 ["missing intermediate",x=>x.entries.splice(1,1)],
 ["reordered headers",x=>[x.entries[1],x.entries[2]]=[x.entries[2],x.entries[1]]],
 ["missing metadata proof",x=>x.entries[2].proof=[]],
 ["substituted metadata",x=>x.entries[2].rawTransaction=x.entries[1].rawTransaction],
 ["wrong endpoint hash",x=>x.endpoint.hash=h("f")],
 ["wrong endpoint height",x=>x.endpoint.number=x.entries[0].header.number],
 ["sparse entries",x=>delete x.entries[1]],
 ["empty entries",x=>x.entries=[]],
 ["over limit",x=>x.entries=Array(130).fill(x.entries[0])],
 ["individually valid unlinked header",x=>{const y=denimFixture(1);x.entries[1]={header:y.b,rawTransaction:y.raw,proof:y.proof};}]
])test("Denim ancestry rejects "+name,()=>{const x=denimChain();mutate(x);assert.throws(()=>denimAncestry(x),/Invalid (receipt trie proof|reported Base header)/);});

import {inspectReportedBaseStaticDenimSignedOutput} from "./header-hash.mjs";
function denimSignedOutputFixture(count=6,userIndex=2){
 const x=signedFixture(),e=x.f.evidence,b=e.canonicalBlock;
 const entries=[];
 const first=denimFixture(0);
 const metadata=rawBytes(first.raw),raw=rawBytes(x.raw);
 // Index 0 is opaque synthetic protocol bytes, not validated L1-info execution.
 // Index 1 is BaseTime; index 2 is the signed user transaction.
 const branch=Array.from({length:17},()=>Buffer.alloc(0));
 let txProof,metadataProof;
 if(userIndex===0){
  const txLeaf=encode([Buffer.from([0x30]),raw]);
  const metadataLeaf=encode([Buffer.from([0x31]),metadata]);
  branch[8]=digest(txLeaf);branch[0]=digest(metadataLeaf);
  const root=encode(branch);
  txProof=[rawHex(root),rawHex(txLeaf)];metadataProof=[rawHex(root),rawHex(metadataLeaf)];
  b.transactions=[rawHex(digest(raw)),rawHex(digest(metadata))];
 }else{
  const protocol=Buffer.alloc(40,42);
  const protocolLeaf=encode([Buffer.from([0x30]),protocol]);
  const txLeaf=encode([Buffer.from([0x20]),raw]);
  const metadataLeaf=encode([Buffer.from([0x20]),metadata]);
  const inner=Array.from({length:17},()=>Buffer.alloc(0));
  inner[1]=digest(metadataLeaf);inner[2]=digest(txLeaf);
  const node=encode(inner);
  branch[8]=digest(protocolLeaf);branch[0]=digest(node);
  const root=encode(branch);
  txProof=[rawHex(root),rawHex(node),rawHex(txLeaf)];
  metadataProof=[rawHex(root),rawHex(node),rawHex(metadataLeaf)];
  b.transactions=[rawHex(digest(protocol)),rawHex(digest(metadata)),rawHex(digest(raw))];
  // Rebuild the synthetic receipt trie at the matching user index.
  const receiptValue=Buffer.concat([Buffer.from([2]),encode([qbytes(1),qbytes(21000),Buffer.alloc(256),[]])]);
  const receiptNode=encode([Buffer.from([0x20,0x02]),receiptValue]);
  b.receiptsRoot=rawHex(digest(receiptNode));x.rp=[rawHex(receiptNode)];
 }
 b.number=first.b.number;b.timestamp=first.b.timestamp;b.requestsHash=emptyRequests;b.extraData=first.b.extraData;
 b.transactionsRoot=rawHex(digest(rawBytes(txProof[0])));
 e.transaction.transactionIndex=e.receipt.transactionIndex=quantityHex(userIndex);
 e.transaction.blockNumber=e.receipt.blockNumber=b.number;
 b.stateRoot=outputVector.stateRoot;b.withdrawalsRoot=h("a");reseal(x.f);
 x.tp=txProof;
 entries.push({header:b,rawTransaction:first.raw,proof:metadataProof});
 for(let i=1;i<count;i++){
  const y=denimFixture(i,(_,header)=>{
   header.parentHash=entries[i-1].header.hash;
   header.stateRoot=outputVector.stateRoot;header.withdrawalsRoot=h("a");
  });
  entries.push({header:y.b,rawTransaction:y.raw,proof:y.proof});
 }
 const last=entries.at(-1).header;
 e.finalizedBlock={hash:last.hash,number:last.number};
 x.entries=entries;
 x.output={version:h("0"),blockNumber:last.number,blockHash:last.hash,stateRoot:last.stateRoot,
  messagePasserStorageRoot:h("a"),accountRlp:outputVector.accountRlp,accountProof:[...outputVector.accountProof],
  outputRoot:rawHex(digest(Buffer.concat([rawBytes(h("0")),rawBytes(last.stateRoot),rawBytes(h("a")),rawBytes(last.hash)])))};
 return x;
}
const denimSignedOutput=x=>inspectReportedBaseStaticDenimSignedOutput(x.f.expected,x.f.evidence,x.raw,x.tp,x.rp,x.entries,x.output);
for(const count of [1,6])test("Denim signed output binds metadata and receipt across "+count+" headers",()=>{
 const x=denimSignedOutputFixture(count),r=denimSignedOutput(x);
 for(const flag of ["reportedStaticDenimSignedOutputMatches","reportedStaticDenimAncestryMatches","reportedSignedCommitmentsMatch","reportedOutputRootMatches","reportedMessagePasserAccountPathMatches","reportedEndpointWithdrawalsRootMatchesAccount"])assert.equal(r[flag],true);
 assert.equal(r.computedOutputRoot,x.output.outputRoot);
 assert.equal(r.reportedAncestryDistance,count-1);
 for(const flag of ["effectiveForkActivationVerified","baseTimeExecutionVerified","headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing metadata proof",x=>x.entries[0].proof=[]],
 ["missing receipt proof",x=>x.rp=[]],
 ["missing transaction proof",x=>x.tp=[]],
 ["missing endpoint account proof",x=>x.output.accountProof=[]],
 ["wrong output root",x=>x.output.outputRoot=h("f")],
 ["wrong output block",x=>x.output.blockHash=h("f")],
 ["wrong output version",x=>x.output.version=h("1")],
 ["wrong storage root",x=>x.output.messagePasserStorageRoot=h("f")],
 ["different reported endpoint",x=>x.f.evidence.finalizedBlock.hash=h("f")],
 ["missing intermediate",x=>x.entries.splice(2,1)],
 ["unrelated valid metadata chain",x=>{const y=denimChain();x.entries=y.entries;x.f.evidence.finalizedBlock=y.endpoint;}]
])test("Denim signed output rejects "+name,()=>{
 const x=denimSignedOutputFixture();mutate(x);assert.throws(()=>denimSignedOutput(x),/Invalid (receipt trie proof|reported Base header)/);
});

import {inspectReportedDenimFixtureJson} from "./header-hash.mjs";
function denimFixtureBundle(kind="synthetic"){
 const x=denimSignedOutputFixture();
 return {schema:"climboria-denim-fixture-v1",provenance:{kind,clientRevision:"a".repeat(40),configurationSha256:"b".repeat(64)},
 commitments:{expected:x.f.expected,evidence:x.f.evidence,rawTransaction:x.raw,transactionProof:x.tp,receiptProof:x.rp,entries:x.entries,output:x.output}};
}
for(const kind of ["synthetic","client-devnet","client-mainnet-reported"])test("Denim imported fixture provenance remains untrusted: "+kind,()=>{
 const f=denimFixtureBundle(kind);
 f.provenance.authenticated=true;f.actualExecutionEvidenceVerified=true;f.commitments.executionReady=true;
 const r=inspectReportedDenimFixtureJson(JSON.stringify(f));
 assert.equal(r.reportedStaticDenimSignedOutputMatches,true);
 assert.equal(r.reportedFixtureKind,kind);
 for(const flag of ["fixtureProvenanceAuthenticated","executionClientReplayVerified","actualExecutionEvidenceVerified","effectiveForkActivationVerified","baseTimeExecutionVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["wrong schema",f=>f.schema="v2"],
 ["missing provenance",f=>delete f.provenance],
 ["unsupported provenance kind",f=>f.provenance.kind="authenticated"],
 ["invalid revision",f=>f.provenance.clientRevision="latest"],
 ["invalid config digest",f=>f.provenance.configurationSha256="unknown"],
 ["missing commitments",f=>delete f.commitments],
 ["missing metadata",f=>f.commitments.entries[0].proof=[]],
 ["wrong output",f=>f.commitments.output.outputRoot=h("f")]
])test("Denim fixture import rejects "+name,()=>{
 const f=denimFixtureBundle();mutate(f);assert.throws(()=>inspectReportedDenimFixtureJson(JSON.stringify(f)));
});
test("Denim fixture import rejects malformed JSON and oversized input",()=>{
 assert.throws(()=>inspectReportedDenimFixtureJson("{"));
 assert.throws(()=>inspectReportedDenimFixtureJson(" ".repeat(8*1024*1024+1)));
 assert.throws(()=>inspectReportedDenimFixtureJson(null));
});

test("Denim signed output rejects otherwise consistent user transaction at reserved index zero",()=>{
 const x=denimSignedOutputFixture(1,0);
 assert.equal(inspectReportedBaseSignedCommitments(x.f.expected,x.f.evidence,"21-field",x.raw,x.tp,x.rp).reportedSignedCommitmentsMatch,true);
 assert.equal(inspectReportedBaseStaticDenimAncestry(x.entries,x.f.evidence.finalizedBlock).reportedStaticDenimAncestryMatches,true);
 assert.throws(()=>denimSignedOutput(x),/Invalid reported Base header/);
});

import {inspectReportedJovianL1InfoDeposit} from "./receipt-mpt.mjs";
function l1InfoFixture(mutate=()=>{},index=0){
 const calldata=Buffer.alloc(178);rawBytes("0x3db6be2b").copy(calldata);
 calldata.writeBigUInt64BE(5n,12);calldata.writeBigUInt64BE(2n,20);calldata.writeBigUInt64BE(1n,28);
 Buffer.alloc(32,4).copy(calldata,100);
 const word=Buffer.alloc(32);word.writeBigUInt64BE(5n,24);
 const domain=Buffer.alloc(32);domain[31]=1;
 const source=digest(Buffer.concat([domain,digest(Buffer.concat([Buffer.alloc(32,4),word]))]));
 const fields=[source,rawBytes("0xdeaddeaddeaddeaddeaddeaddeaddead0001"),rawBytes("0x4200000000000000000000000000000000000015"),
 qbytes(0),qbytes(0),qbytes(1000000),qbytes(0),calldata];
 mutate(fields);
 const raw=Buffer.concat([Buffer.from([0x7e]),encode(fields)]);
 const node=encode([Buffer.from([0x20,index===0?0x80:0x01]),raw]);
 return {root:rawHex(digest(node)),raw:rawHex(raw),proof:[rawHex(node)]};
}
const l1InfoInspect=x=>inspectReportedJovianL1InfoDeposit(x.root,x.raw,x.proof);
test("reported Jovian L1-info deposit matches source hash and index zero",()=>{
 const r=l1InfoInspect(l1InfoFixture());
 assert.equal(r.reportedL1InfoDepositPathMatches,true);
 assert.equal(r.reportedL1OriginHash,"0x"+"04".repeat(32));
 assert.equal(r.reportedL1OriginNumber,"0x1");
 assert.equal(r.reportedL1OriginTimestamp,"0x2");
 assert.equal(r.reportedL1SequenceNumber,"0x5");
 for(const flag of ["l1OriginAuthenticated","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","transactionInclusionProofVerified","receiptHeaderAuthenticated","receiptFinalityVerified","authenticatedCheckpointVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["source",f=>f[0]=Buffer.alloc(32,1)],
 ["sender",f=>f[1]=Buffer.alloc(20,1)],
 ["recipient",f=>f[2]=Buffer.alloc(20,1)],
 ["mint",f=>f[3]=qbytes(1)],
 ["value",f=>f[4]=qbytes(1)],
 ["gas",f=>f[5]=qbytes(999999)],
 ["system flag",f=>f[6]=qbytes(1)],
 ["selector",f=>f[7][0]^=1],
 ["length",f=>f[7]=f[7].subarray(0,177)],
 ["sequence",f=>f[7].writeBigUInt64BE(6n,12)],
 ["origin hash",f=>f[7][100]^=1],
 ["extra field",f=>f.push(Buffer.alloc(0))]
])test("reported L1-info rejects resealed invalid "+name,()=>assert.throws(()=>l1InfoInspect(l1InfoFixture(mutate)),/Invalid receipt trie proof/));
test("L1-info deposit at index one cannot substitute index zero",()=>assert.throws(()=>l1InfoInspect(l1InfoFixture(()=>{},1)),/Invalid receipt trie proof/));
test("L1-info rejects missing path",()=>{const x=l1InfoFixture();x.proof=[];assert.throws(()=>l1InfoInspect(x),/Invalid receipt trie proof/);});

import {inspectReportedBaseStaticDenimProtocolDeposits} from "./header-hash.mjs";
function denimProtocolFixture(offset=0,mutateL1=()=>{}){
 const metadata=denimFixture(offset),origin=l1InfoFixture(mutateL1),b=metadata.b;
 const l1Leaf=encode([Buffer.from([0x30]),rawBytes(origin.raw)]);
 const timeLeaf=encode([Buffer.from([0x31]),rawBytes(metadata.raw)]);
 const branch=Array.from({length:17},()=>Buffer.alloc(0));
 branch[8]=digest(l1Leaf);branch[0]=digest(timeLeaf);
 const root=encode(branch);
 b.transactionsRoot=rawHex(digest(root));
 const f=fixture("21-field");f.evidence.canonicalBlock=b;reseal(f);
 return {header:b,l1Raw:origin.raw,l1Proof:[rawHex(root),rawHex(l1Leaf)],
  timeRaw:metadata.raw,timeProof:[rawHex(root),rawHex(timeLeaf)]};
}
const protocolInspect=x=>inspectReportedBaseStaticDenimProtocolDeposits(x.header,x.l1Raw,x.l1Proof,x.timeRaw,x.timeProof);
for(const offset of [0,1,4,5])test("Denim same-header protocol deposit commitments offset "+offset,()=>{
 const x=denimProtocolFixture(offset),r=protocolInspect(x);
 for(const flag of ["reportedStaticDenimProtocolDepositsMatch","reportedL1InfoDepositPathMatches","reportedBaseTimeDepositPathMatches","reportedHeaderHashMatches"])assert.equal(r[flag],true);
 assert.equal(r.computedHeaderHash,x.header.hash);
 assert.equal(r.reportedL1InfoTransactionIndex,"0x0");assert.equal(r.reportedBaseTimeTransactionIndex,"0x1");
 assert.equal(r.reportedBaseTimeMillisPart,(offset%5)*200);
 for(const flag of ["l1OriginAuthenticated","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","baseTimeExecutionVerified","headerForkVerified","receiptHeaderAuthenticated","transactionInclusionProofVerified","receiptInclusionProofVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing L1-info path",x=>x.l1Proof=[]],
 ["missing BaseTime path",x=>x.timeProof=[]],
 ["swapped protocol paths",x=>[x.l1Proof,x.timeProof]=[x.timeProof,x.l1Proof]],
 ["unrelated L1-info proof",x=>x.l1Proof=l1InfoFixture().proof],
 ["different header hash",x=>x.header.hash=h("f")],
 ["different transaction root",x=>x.header.transactionsRoot=h("f")],
 ["other valid block BaseTime",x=>{const y=denimProtocolFixture(2);x.timeRaw=y.timeRaw;x.timeProof=y.timeProof;}]
])test("Denim protocol composition rejects "+name,()=>{
 const x=denimProtocolFixture();mutate(x);assert.throws(()=>protocolInspect(x),/Invalid (receipt trie proof|reported Base header)/);
});
test("Denim protocol composition rejects future L1 origin timestamp under resealed root",()=>{
 const x=denimProtocolFixture(0,f=>f[7].writeBigUInt64BE(0xffffffffffffffffn,20));
 assert.equal(inspectReportedJovianL1InfoDeposit(x.header.transactionsRoot,x.l1Raw,x.l1Proof).reportedL1InfoDepositPathMatches,true);
 assert.equal(inspectReportedBaseStaticDenimHeader(x.header,x.timeRaw,x.timeProof).reportedStaticDenimMetadataMatches,true);
 assert.throws(()=>protocolInspect(x),/Invalid reported Base header/);
});

import {inspectReportedBaseStaticDenimProtocolAncestry} from "./header-hash.mjs";
function denimProtocolChain(count=6){
 const entries=[];
 for(let i=0;i<count;i++){
  const x=denimProtocolFixture(i),b=x.header;
  if(i){
   b.parentHash=entries[i-1].header.hash;
   const f=fixture("21-field");f.evidence.canonicalBlock=b;reseal(f);
  }
  entries.push({header:b,rawTransaction:x.timeRaw,proof:x.timeProof,l1InfoRaw:x.l1Raw,l1InfoProof:x.l1Proof});
 }
 const last=entries.at(-1).header;
 return {entries,endpoint:{hash:last.hash,number:last.number}};
}
const protocolAncestry=x=>inspectReportedBaseStaticDenimProtocolAncestry(x.entries,x.endpoint);
for(const count of [1,6])test("Denim protocol ancestry binds both proofs for "+count+" headers",()=>{
 const x=denimProtocolChain(count),r=protocolAncestry(x);
 assert.equal(r.reportedStaticDenimProtocolAncestryMatches,true);
 assert.equal(r.reportedProtocolHeaderCount,count);
 assert.equal(r.reportedAncestryDistance,count-1);
 assert.equal(r.reportedAncestryStartHash,x.entries[0].header.hash);
 assert.equal(r.reportedAncestryEndpointHash,x.endpoint.hash);
 assert.equal(r.reportedEndpointL1OriginHash,"0x"+"04".repeat(32));
 for(const flag of ["l1OriginAuthenticated","l1InfoExecutionVerified","l1DerivationVerified","l1OriginTransitionsVerified","effectiveForkActivationVerified","headerForkVerified","baseTimeExecutionVerified","receiptHeaderAuthenticated","transactionInclusionProofVerified","receiptInclusionProofVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing first origin",x=>delete x.entries[0].l1InfoRaw],
 ["missing intermediate origin proof",x=>x.entries[2].l1InfoProof=[]],
 ["missing endpoint origin proof",x=>delete x.entries.at(-1).l1InfoProof],
 ["swapped origin proofs across roots",x=>x.entries[2].l1InfoProof=x.entries[1].l1InfoProof],
 ["swapped protocol proof kinds",x=>x.entries[2].l1InfoProof=x.entries[2].proof],
 ["missing BaseTime proof",x=>x.entries[2].proof=[]],
 ["missing intermediate header",x=>x.entries.splice(2,1)],
 ["reordered headers",x=>[x.entries[1],x.entries[2]]=[x.entries[2],x.entries[1]]],
 ["wrong endpoint",x=>x.endpoint.hash=h("f")],
 ["empty chain",x=>x.entries=[]],
 ["sparse chain",x=>delete x.entries[1]],
 ["oversized chain",x=>x.entries=Array(130).fill(x.entries[0])]
])test("Denim protocol ancestry rejects "+name,()=>{
 const x=denimProtocolChain();mutate(x);assert.throws(()=>protocolAncestry(x));
});
test("metadata-only ancestry cannot substitute for strict protocol ancestry",()=>{
 const x=denimProtocolChain();delete x.entries[3].l1InfoProof;
 assert.equal(inspectReportedBaseStaticDenimAncestry(x.entries,x.endpoint).reportedStaticDenimAncestryMatches,true);
 assert.throws(()=>protocolAncestry(x));
});

import {inspectReportedBaseStaticDenimProtocolSignedOutput} from "./header-hash.mjs";
function denimStrictSignedFixture(count=6){
 const x=denimSignedOutputFixture(count),e=x.f.evidence;
 const origin=l1InfoFixture(),protocol=rawBytes(origin.raw),user=rawBytes(x.raw);
 const first=x.entries[0],metadata=rawBytes(first.rawTransaction),b=first.header;
 const protocolLeaf=encode([Buffer.from([0x30]),protocol]);
 const txLeaf=encode([Buffer.from([0x20]),user]);
 const metadataLeaf=encode([Buffer.from([0x20]),metadata]);
 const inner=Array.from({length:17},()=>Buffer.alloc(0));
 inner[1]=digest(metadataLeaf);inner[2]=digest(txLeaf);
 const node=encode(inner),branch=Array.from({length:17},()=>Buffer.alloc(0));
 branch[8]=digest(protocolLeaf);branch[0]=digest(node);
 const root=encode(branch);
 b.transactionsRoot=rawHex(digest(root));
 b.transactions=[rawHex(digest(protocol)),rawHex(digest(metadata)),rawHex(digest(user))];
 reseal(x.f);
 x.tp=[rawHex(root),rawHex(node),rawHex(txLeaf)];
 first.proof=[rawHex(root),rawHex(node),rawHex(metadataLeaf)];
 first.l1InfoRaw=origin.raw;first.l1InfoProof=[rawHex(root),rawHex(protocolLeaf)];
 for(let i=1;i<count;i++){
  const y=denimProtocolFixture(i),header=y.header;
  header.parentHash=x.entries[i-1].header.hash;
  header.stateRoot=outputVector.stateRoot;header.withdrawalsRoot=h("a");
  const f=fixture("21-field");f.evidence.canonicalBlock=header;reseal(f);
  x.entries[i]={header,rawTransaction:y.timeRaw,proof:y.timeProof,l1InfoRaw:y.l1Raw,l1InfoProof:y.l1Proof};
 }
 const last=x.entries.at(-1).header;
 e.finalizedBlock={hash:last.hash,number:last.number};
 Object.assign(x.output,{blockHash:last.hash,blockNumber:last.number,stateRoot:last.stateRoot,
  outputRoot:rawHex(digest(Buffer.concat([rawBytes(h("0")),rawBytes(last.stateRoot),rawBytes(h("a")),rawBytes(last.hash)])))});
 return x;
}
const strictSigned=x=>inspectReportedBaseStaticDenimProtocolSignedOutput(x.f.expected,x.f.evidence,x.raw,x.tp,x.rp,x.entries,x.output);
for(const count of [1,6])test("strict Denim signed output binds all protocol proofs across "+count+" headers",()=>{
 const x=denimStrictSignedFixture(count),r=strictSigned(x);
 for(const flag of ["reportedStaticDenimProtocolSignedOutputMatches","reportedStaticDenimProtocolAncestryMatches","reportedSignedCommitmentsMatch","reportedOutputRootMatches","reportedMessagePasserAccountPathMatches"])assert.equal(r[flag],true);
 assert.equal(r.reportedProtocolHeaderCount,count);
 assert.equal(r.reportedOutputBlockHash,x.output.blockHash);
 assert.equal(r.computedOutputRoot,x.output.outputRoot);
 for(const flag of ["l1OriginAuthenticated","l1OriginTransitionsVerified","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","baseTimeExecutionVerified","headerForkVerified","receiptHeaderAuthenticated","receiptFinalityVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","transactionSignatureVerified","transactionSenderRecovered","transactionInclusionProofVerified","receiptInclusionProofVerified","tokenSettlementVerified","walletAuthorizationVerified","providerIndependenceVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing start L1-info proof",x=>x.entries[0].l1InfoProof=[]],
 ["missing intermediate L1-info proof",x=>delete x.entries[2].l1InfoProof],
 ["missing endpoint L1-info proof",x=>delete x.entries.at(-1).l1InfoProof],
 ["wrong L1-info path",x=>x.entries[2].l1InfoProof=x.entries[2].proof],
 ["wrong signed transaction path",x=>x.tp=x.entries[0].l1InfoProof],
 ["missing user receipt proof",x=>x.rp=[]],
 ["missing account proof",x=>x.output.accountProof=[]],
 ["wrong output root",x=>x.output.outputRoot=h("f")],
 ["unrelated valid protocol chain",x=>{const y=denimProtocolChain();x.entries=y.entries;x.f.evidence.finalizedBlock=y.endpoint;}]
])test("strict Denim signed output rejects "+name,()=>{
 const x=denimStrictSignedFixture();mutate(x);assert.throws(()=>strictSigned(x));
});
test("metadata-only signed output cannot satisfy strict protocol output diagnostic",()=>{
 const x=denimSignedOutputFixture();
 assert.equal(denimSignedOutput(x).reportedStaticDenimSignedOutputMatches,true);
 assert.throws(()=>strictSigned(x));
});

import {inspectReportedBaseStaticDenimOriginAncestry} from "./header-hash.mjs";
function originConsistencyFixture(origins){
 const entries=[];
 for(let i=0;i<origins.length;i++){
  const [number,hashByte,timestamp,sequence]=origins[i];
  const x=denimProtocolFixture(i,fields=>{
   const hash=Buffer.alloc(32,hashByte),word=Buffer.alloc(32),domain=Buffer.alloc(32);
   word.writeBigUInt64BE(BigInt(sequence),24);domain[31]=1;
   fields[0]=digest(Buffer.concat([domain,digest(Buffer.concat([hash,word]))]));
   hash.copy(fields[7],100);
   fields[7].writeBigUInt64BE(BigInt(sequence),12);
   fields[7].writeBigUInt64BE(BigInt(timestamp),20);
   fields[7].writeBigUInt64BE(BigInt(number),28);
  });
  const b=x.header;
  if(i){
   b.parentHash=entries[i-1].header.hash;
   const f=fixture("21-field");f.evidence.canonicalBlock=b;reseal(f);
  }
  entries.push({header:b,rawTransaction:x.timeRaw,proof:x.timeProof,l1InfoRaw:x.l1Raw,l1InfoProof:x.l1Proof});
 }
 const b=entries.at(-1).header;
 return {entries,endpoint:{hash:b.hash,number:b.number}};
}
const originInspect=x=>inspectReportedBaseStaticDenimOriginAncestry(x.entries,x.endpoint);
const originStart=[1,4,2,5];
for(const [name,origins,transitions] of [
 ["single header",[originStart],0],
 ["same epoch",[originStart,[1,4,2,6],[1,4,2,7]],0],
 ["new epoch",[originStart,[1,4,2,6],[2,5,14,0],[2,5,14,1]],1],
 ["second rollover",[originStart,[1,4,2,6],[1,4,2,7],[1,4,2,8],[1,4,2,9],[1,4,2,10]],0]
])test("reported origin consistency accepts "+name,()=>{
 const r=originInspect(originConsistencyFixture(origins));
 assert.equal(r.reportedL1OriginTransitionsConsistent,true);
 assert.equal(r.reportedL1OriginTransitionCount,transitions);
 assert.equal(r.reportedL1AdjacentPairsChecked,origins.length-1);
 for(const flag of ["l1OriginParentLinkAuthenticated","l1OriginAuthenticated","l1OriginTransitionsVerified","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,next] of [
 ["same height different hash",[1,5,2,6]],
 ["same height different timestamp",[1,4,3,6]],
 ["repeated sequence",[1,4,2,5]],
 ["skipped sequence",[1,4,2,7]],
 ["backward origin",[0,5,1,0]],
 ["skipped origin",[3,5,14,0]],
 ["reused hash at new height",[2,4,14,0]],
 ["new origin nonzero sequence",[2,5,14,1]],
 ["new origin nonincreasing timestamp",[2,5,2,0]]
])test("reported origin consistency rejects resealed "+name,()=>{
 const x=originConsistencyFixture([originStart,next]);
 assert.equal(protocolAncestry(x).reportedStaticDenimProtocolAncestryMatches,true);
 assert.throws(()=>originInspect(x),/Invalid reported Base header/);
});

import {inspectReportedBaseStaticDenimOriginSignedOutput} from "./header-hash.mjs";
function originSignedFixture(origins){
 const x=denimStrictSignedFixture(origins.length),e=x.f.evidence;
 // First origin matches the existing signed fixture; reconstruct descendants.
 const chain=originConsistencyFixture(origins);
 for(let i=1;i<origins.length;i++){
  const entry=chain.entries[i],b=entry.header;
  b.parentHash=x.entries[i-1].header.hash;
  b.stateRoot=outputVector.stateRoot;b.withdrawalsRoot=h("a");
  const f=fixture("21-field");f.evidence.canonicalBlock=b;reseal(f);
  x.entries[i]=entry;
 }
 const last=x.entries.at(-1).header;
 e.finalizedBlock={hash:last.hash,number:last.number};
 Object.assign(x.output,{blockHash:last.hash,blockNumber:last.number,stateRoot:last.stateRoot,
  outputRoot:rawHex(digest(Buffer.concat([rawBytes(h("0")),rawBytes(last.stateRoot),rawBytes(h("a")),rawBytes(last.hash)])))});
 return x;
}
const originSigned=x=>inspectReportedBaseStaticDenimOriginSignedOutput(x.f.expected,x.f.evidence,x.raw,x.tp,x.rp,x.entries,x.output);
for(const [name,origins,transitions] of [
 ["single header",[originStart],0],
 ["same origin",[originStart,[1,4,2,6],[1,4,2,7]],0],
 ["new epoch",[originStart,[1,4,2,6],[2,5,14,0],[2,5,14,1]],1]
])test("origin-consistent signed output accepts "+name,()=>{
 const x=originSignedFixture(origins),r=originSigned(x);
 for(const flag of ["reportedStaticDenimOriginSignedOutputMatches","reportedStaticDenimProtocolSignedOutputMatches","reportedL1OriginTransitionsConsistent","reportedOutputRootMatches"])assert.equal(r[flag],true);
 assert.equal(r.reportedL1OriginTransitionCount,transitions);
 assert.equal(r.reportedL1AdjacentPairsChecked,origins.length-1);
 assert.equal(r.computedOutputRoot,x.output.outputRoot);
 for(const flag of ["l1OriginParentLinkAuthenticated","l1OriginAuthenticated","l1OriginTransitionsVerified","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","baseTimeExecutionVerified","authenticatedCheckpointVerified","l1OutputCommitmentAuthenticated","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,next] of [
 ["repeated sequence",[1,4,2,5]],
 ["same origin hash change",[1,5,2,6]],
 ["skipped origin",[3,5,14,0]],
 ["new epoch nonzero sequence",[2,5,14,1]]
])test("origin-consistent signed output rejects resealed "+name,()=>{
 const x=originSignedFixture([originStart,next]);
 assert.equal(strictSigned(x).reportedStaticDenimProtocolSignedOutputMatches,true);
 assert.throws(()=>originSigned(x),/Invalid reported Base header/);
});
for(const [name,mutate] of [
 ["missing origin proof",x=>x.entries[1].l1InfoProof=[]],
 ["missing receipt proof",x=>x.rp=[]],
 ["wrong output root",x=>x.output.outputRoot=h("f")]
])test("origin-consistent signed output rejects "+name,()=>{
 const x=originSignedFixture([originStart,[1,4,2,6]]);mutate(x);assert.throws(()=>originSigned(x));
});

import {inspectReportedEthereumL1Header,inspectReportedDenimL1OriginHeader} from "./header-hash.mjs";
function ethereumL1Fixture(layout="21-field"){
 const f=fixture(layout),b=f.evidence.canonicalBlock;
 b.sha3Uncles="0x1dcc4de8dec75d7aab85b567b6ccd41ad312451b948a7413f0a142fd40d49347";
 reseal(f);return b;
}
function l1OriginHeaderFixture(layout="21-field",mutateOrigin=()=>{}){
 const l1Header=ethereumL1Fixture(layout);
 const x=denimProtocolFixture(0,fields=>{
  const origin={hash:rawBytes(l1Header.hash),number:BigInt(l1Header.number),timestamp:BigInt(l1Header.timestamp)};
  mutateOrigin(origin);
  const word=Buffer.alloc(32),domain=Buffer.alloc(32);
  word.writeBigUInt64BE(5n,24);domain[31]=1;
  fields[0]=digest(Buffer.concat([domain,digest(Buffer.concat([origin.hash,word]))]));
  origin.hash.copy(fields[7],100);
  fields[7].writeBigUInt64BE(origin.timestamp,20);fields[7].writeBigUInt64BE(origin.number,28);
 });
 return {entry:{header:x.header,l1InfoRaw:x.l1Raw,l1InfoProof:x.l1Proof,rawTransaction:x.timeRaw,proof:x.timeProof},l1Header,layout};
}
const l1OriginHeaderInspect=x=>inspectReportedDenimL1OriginHeader(x.entry,x.l1Header,x.layout);
for(const layout of ["20-field","21-field"])test("reported Ethereum origin header binds "+layout+" layout",()=>{
 const x=l1OriginHeaderFixture(layout),r=l1OriginHeaderInspect(x);
 assert.equal(r.reportedEthereumL1HeaderHashMatches,true);
 assert.equal(r.reportedDenimL1OriginHeaderMatches,true);
 assert.equal(r.reportedEthereumL1HeaderHash,x.l1Header.hash);
 assert.equal(r.reportedEthereumL1Number,x.l1Header.number);
 assert.equal(r.reportedEthereumL1Timestamp,x.l1Header.timestamp);
 for(const flag of ["l1HeaderForkVerified","l1HeaderAuthenticated","l1OriginAuthenticated","l1OriginParentLinkAuthenticated","l1StateRootAuthenticated","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["different hash",b=>b.hash=h("f")],
 ["different parent",b=>b.parentHash=h("f")],
 ["unknown access list field",b=>b.blockAccessListHash=h("f")],
 ["unknown slot field",b=>b.slotNumber="0x1"],
 ["missing requests hash",b=>delete b.requestsHash],
 ["nonempty ommers",b=>b.sha3Uncles=h("f")],
 ["noncanonical quantity",b=>b.number="0x010"],
 ["gas used above limit",b=>b.gasUsed="0xffffffffffffffff"]
])test("reported Ethereum header rejects "+name,()=>{
 const b=ethereumL1Fixture();mutate(b);assert.throws(()=>inspectReportedEthereumL1Header(b,"21-field"),/Invalid reported Base header/);
});
test("reported Ethereum header rejects mismatched explicit layout",()=>assert.throws(()=>inspectReportedEthereumL1Header(ethereumL1Fixture(),"20-field")));
for(const [name,mutate] of [
 ["origin hash",o=>o.hash=Buffer.alloc(32,4)],
 ["origin number",o=>o.number++],
 ["origin timestamp",o=>o.timestamp++]
])test("reported Ethereum origin binding rejects resealed different "+name,()=>{
 const x=l1OriginHeaderFixture("21-field",mutate);
 assert.equal(inspectReportedEthereumL1Header(x.l1Header,x.layout).reportedEthereumL1HeaderHashMatches,true);
 assert.equal(inspectReportedBaseStaticDenimProtocolDeposits(x.entry.header,x.entry.l1InfoRaw,x.entry.l1InfoProof,x.entry.rawTransaction,x.entry.proof).reportedStaticDenimProtocolDepositsMatch,true);
 assert.throws(()=>l1OriginHeaderInspect(x),/Invalid reported Base header/);
});

import {inspectReportedDenimL1OriginHeaderAncestry} from "./header-hash.mjs";
function l1HeaderAncestryFixture(counts=[2,3],badParent=false){
 const entries=[],l1Headers=[];
 for(let epoch=0;epoch<counts.length;epoch++){
  const f=fixture("21-field"),b=f.evidence.canonicalBlock;
  b.sha3Uncles="0x1dcc4de8dec75d7aab85b567b6ccd41ad312451b948a7413f0a142fd40d49347";
  b.number="0x"+(16+epoch).toString(16);
  b.timestamp="0x"+(1700000000+12*epoch).toString(16);
  if(epoch)b.parentHash=badParent?h("f"):l1Headers[epoch-1].header.hash;
  reseal(f);l1Headers.push({header:b,layout:"21-field"});
  for(let seq=0;seq<counts[epoch];seq++){
   const x=denimProtocolFixture(entries.length,fields=>{
    const origin=rawBytes(b.hash),word=Buffer.alloc(32),domain=Buffer.alloc(32);
    word.writeBigUInt64BE(BigInt(seq),24);domain[31]=1;
    fields[0]=digest(Buffer.concat([domain,digest(Buffer.concat([origin,word]))]));
    origin.copy(fields[7],100);
    fields[7].writeBigUInt64BE(BigInt(seq),12);
    fields[7].writeBigUInt64BE(BigInt(b.timestamp),20);
    fields[7].writeBigUInt64BE(BigInt(b.number),28);
   });
   if(entries.length){
    x.header.parentHash=entries.at(-1).header.hash;
    const f=fixture("21-field");f.evidence.canonicalBlock=x.header;reseal(f);
   }
   entries.push({header:x.header,rawTransaction:x.timeRaw,proof:x.timeProof,l1InfoRaw:x.l1Raw,l1InfoProof:x.l1Proof});
  }
 }
 const last=entries.at(-1).header;
 return {entries,l1Headers,endpoint:{hash:last.hash,number:last.number}};
}
const l1HeaderAncestryInspect=x=>inspectReportedDenimL1OriginHeaderAncestry(x.entries,x.endpoint,x.l1Headers);
for(const counts of [[1],[4],[2,3],[1,1,4]])test("reported L1 header ancestry accepts epoch coverage "+counts.join("-"),()=>{
 const x=l1HeaderAncestryFixture(counts),r=l1HeaderAncestryInspect(x);
 assert.equal(r.reportedDenimL1OriginHeaderAncestryMatches,true);
 assert.equal(r.reportedL1OriginHeaderCount,counts.length);
 assert.equal(r.reportedL1ParentLinksChecked,counts.length-1);
 assert.equal(r.reportedL1ParentLinksConsistent,true);
 for(const flag of ["l1HeaderForkVerified","l1HeaderAuthenticated","l1StateRootAuthenticated","l1OriginParentLinkAuthenticated","l1OriginAuthenticated","l1OriginTransitionsVerified","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing epoch header",x=>x.l1Headers.pop()],
 ["duplicate epoch header",x=>x.l1Headers[1]=x.l1Headers[0]],
 ["reordered epoch headers",x=>x.l1Headers.reverse()],
 ["extra header",x=>x.l1Headers.push(x.l1Headers[0])],
 ["sparse header list",x=>delete x.l1Headers[0]],
 ["invalid layout",x=>x.l1Headers[1].layout="20-field"],
 ["missing origin proof",x=>x.entries[1].l1InfoProof=[]],
 ["different endpoint",x=>x.endpoint.hash=h("f")]
])test("reported L1 header ancestry rejects "+name,()=>{
 const x=l1HeaderAncestryFixture();mutate(x);assert.throws(()=>l1HeaderAncestryInspect(x));
});
test("reported L1 header ancestry rejects internally resealed unrelated L1 parent",()=>{
 const x=l1HeaderAncestryFixture([2,3],true);
 assert.equal(originInspect(x).reportedL1OriginTransitionsConsistent,true);
 assert.equal(inspectReportedEthereumL1Header(x.l1Headers[1].header,"21-field").reportedEthereumL1HeaderHashMatches,true);
 assert.throws(()=>l1HeaderAncestryInspect(x),/Invalid reported Base header/);
});

import {inspectReportedDenimL1HeaderSignedOutput} from "./header-hash.mjs";
function l1HeaderSignedFixture(counts=[2,3],badParent=false){
 const chain=l1HeaderAncestryFixture(counts,badParent),x=denimStrictSignedFixture(chain.entries.length),e=x.f.evidence;
 const first=chain.entries[0],b=x.entries[0].header,protocol=rawBytes(first.l1InfoRaw),metadata=rawBytes(first.rawTransaction),user=rawBytes(x.raw);
 const protocolLeaf=encode([Buffer.from([0x30]),protocol]);
 const txLeaf=encode([Buffer.from([0x20]),user]);
 const metadataLeaf=encode([Buffer.from([0x20]),metadata]);
 const inner=Array.from({length:17},()=>Buffer.alloc(0));
 inner[1]=digest(metadataLeaf);inner[2]=digest(txLeaf);
 const node=encode(inner),branch=Array.from({length:17},()=>Buffer.alloc(0));
 branch[8]=digest(protocolLeaf);branch[0]=digest(node);
 const root=encode(branch);
 b.transactionsRoot=rawHex(digest(root));
 b.transactions=[rawHex(digest(protocol)),rawHex(digest(metadata)),rawHex(digest(user))];
 reseal(x.f);
 x.tp=[rawHex(root),rawHex(node),rawHex(txLeaf)];
 x.entries[0]={header:b,rawTransaction:first.rawTransaction,proof:[rawHex(root),rawHex(node),rawHex(metadataLeaf)],l1InfoRaw:first.l1InfoRaw,l1InfoProof:[rawHex(root),rawHex(protocolLeaf)]};
 for(let i=1;i<chain.entries.length;i++){
  const entry=chain.entries[i],header=entry.header;
  header.parentHash=x.entries[i-1].header.hash;
  header.stateRoot=outputVector.stateRoot;header.withdrawalsRoot=h("a");
  const f=fixture("21-field");f.evidence.canonicalBlock=header;reseal(f);
  x.entries[i]=entry;
 }
 const last=x.entries.at(-1).header;
 e.finalizedBlock={hash:last.hash,number:last.number};
 Object.assign(x.output,{blockHash:last.hash,blockNumber:last.number,stateRoot:last.stateRoot,
  outputRoot:rawHex(digest(Buffer.concat([rawBytes(h("0")),rawBytes(last.stateRoot),rawBytes(h("a")),rawBytes(last.hash)])))});
 x.l1Headers=chain.l1Headers;
 return x;
}
const l1HeaderSigned=x=>inspectReportedDenimL1HeaderSignedOutput(x.f.expected,x.f.evidence,x.raw,x.tp,x.rp,x.entries,x.output,x.l1Headers);
for(const counts of [[1],[4],[2,3],[1,1,4]])test("L1-header signed output accepts reported epoch coverage "+counts.join("-"),()=>{
 const x=l1HeaderSignedFixture(counts),r=l1HeaderSigned(x);
 for(const flag of ["reportedDenimL1HeaderSignedOutputMatches","reportedDenimL1OriginHeaderAncestryMatches","reportedStaticDenimOriginSignedOutputMatches","reportedOutputRootMatches"])assert.equal(r[flag],true);
 assert.equal(r.reportedL1OriginHeaderCount,counts.length);
 assert.equal(r.reportedL1ParentLinksChecked,counts.length-1);
 assert.equal(r.computedOutputRoot,x.output.outputRoot);
 for(const flag of ["l1HeaderForkVerified","l1HeaderAuthenticated","l1StateRootAuthenticated","l1OriginParentLinkAuthenticated","l1OriginAuthenticated","l1OriginTransitionsVerified","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","baseTimeExecutionVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["missing epoch",x=>x.l1Headers.pop()],
 ["duplicate epoch",x=>x.l1Headers[1]=x.l1Headers[0]],
 ["reordered epochs",x=>x.l1Headers.reverse()],
 ["missing receipt",x=>x.rp=[]],
 ["wrong output root",x=>x.output.outputRoot=h("f")],
 ["missing intermediate deposit proof",x=>x.entries[1].l1InfoProof=[]]
])test("L1-header signed output rejects "+name,()=>{
 const x=l1HeaderSignedFixture();mutate(x);assert.throws(()=>l1HeaderSigned(x));
});
test("L1-header signed output rejects resealed unrelated parent despite consistent reported origin sequence",()=>{
 const x=l1HeaderSignedFixture([2,3],true);
 assert.equal(originSigned(x).reportedStaticDenimOriginSignedOutputMatches,true);
 assert.throws(()=>l1HeaderSigned(x),/Invalid reported Base header/);
});

test("L1-header signed output rejects independently valid different origin header at same height and timestamp",()=>{
 const x=l1HeaderSignedFixture(),original=x.l1Headers[0].header;
 const f=fixture("21-field"),alternate=structuredClone(original);
 alternate.stateRoot=h("e");
 f.evidence.canonicalBlock=alternate;reseal(f);
 assert.notEqual(alternate.hash,original.hash);
 assert.equal(alternate.number,original.number);
 assert.equal(alternate.timestamp,original.timestamp);
 assert.equal(inspectReportedEthereumL1Header(alternate,"21-field").reportedEthereumL1HeaderHashMatches,true);
 assert.equal(l1HeaderSigned(x).reportedDenimL1HeaderSignedOutputMatches,true);
 x.l1Headers[0].header=alternate;
 assert.throws(()=>l1HeaderSigned(x),/Invalid reported Base header/);
});

import {inspectReportedDenimL1HeaderFixtureJson} from "./header-hash.mjs";
function denimL1HeaderFixtureBundle(kind="synthetic"){
 const x=l1HeaderSignedFixture();
 return {schema:"climboria-denim-fixture-v2",provenance:{kind,clientRevision:"a".repeat(40),configurationSha256:"b".repeat(64)},
 commitments:{expected:x.f.expected,evidence:x.f.evidence,rawTransaction:x.raw,transactionProof:x.tp,receiptProof:x.rp,entries:x.entries,output:x.output,l1Headers:x.l1Headers}};
}
const inspectV2=f=>inspectReportedDenimL1HeaderFixtureJson(JSON.stringify(f));
for(const kind of ["synthetic","client-devnet","client-mainnet-reported"])test("strict v2 fixture retains untrusted provenance "+kind,()=>{
 const f=denimL1HeaderFixtureBundle(kind);
 f.executionReady=true;f.provenance.authenticated=true;f.commitments.l1HeaderAuthenticated=true;
 const r=inspectV2(f);
 assert.equal(r.reportedDenimL1HeaderSignedOutputMatches,true);
 assert.equal(r.reportedFixtureSchema,f.schema);
 assert.equal(r.reportedFixtureKind,kind);
 assert.equal(r.reportedClientRevision,f.provenance.clientRevision);
 assert.equal(r.reportedConfigurationSha256,f.provenance.configurationSha256);
 assert.equal(r.reportedL1OriginHeaderCount,2);
 for(const flag of ["fixtureProvenanceAuthenticated","executionClientReplayVerified","actualExecutionEvidenceVerified","l1HeaderForkVerified","l1HeaderAuthenticated","l1StateRootAuthenticated","l1OriginParentLinkAuthenticated","l1OriginAuthenticated","l1OriginTransitionsVerified","l1InfoExecutionVerified","l1DerivationVerified","effectiveForkActivationVerified","baseTimeExecutionVerified","l1OutputCommitmentAuthenticated","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
});
for(const [name,mutate] of [
 ["v1 schema",f=>f.schema="climboria-denim-fixture-v1"],
 ["unknown version",f=>f.schema="climboria-denim-fixture-v3"],
 ["missing provenance",f=>delete f.provenance],
 ["invalid provenance kind",f=>f.provenance.kind="authenticated"],
 ["invalid client revision",f=>f.provenance.clientRevision="latest"],
 ["invalid configuration digest",f=>f.provenance.configurationSha256="unknown"],
 ["missing commitments",f=>delete f.commitments],
 ["missing L1 headers",f=>delete f.commitments.l1Headers],
 ["missing epoch header",f=>f.commitments.l1Headers.pop()],
 ["reordered L1 headers",f=>f.commitments.l1Headers.reverse()],
 ["missing intermediate origin proof",f=>delete f.commitments.entries[1].l1InfoProof],
 ["missing receipt proof",f=>f.commitments.receiptProof=[]],
 ["incorrect output root",f=>f.commitments.output.outputRoot=h("f")]
])test("strict v2 fixture rejects "+name,()=>{
 const f=denimL1HeaderFixtureBundle();mutate(f);assert.throws(()=>inspectV2(f));
});
test("strict fixture versions cannot substitute for one another",()=>{
 const legacy=denimFixtureBundle();
 assert.equal(inspectReportedDenimFixtureJson(JSON.stringify(legacy)).reportedStaticDenimSignedOutputMatches,true);
 assert.throws(()=>inspectV2(legacy));
 legacy.schema="climboria-denim-fixture-v2";
 assert.throws(()=>inspectV2(legacy));
 assert.throws(()=>inspectReportedDenimFixtureJson(JSON.stringify(denimL1HeaderFixtureBundle())));
});
test("strict v2 fixture rejects malformed JSON, nonstring and oversized input",()=>{
 assert.throws(()=>inspectReportedDenimL1HeaderFixtureJson("{"));
 assert.throws(()=>inspectReportedDenimL1HeaderFixtureJson(null));
 assert.throws(()=>inspectReportedDenimL1HeaderFixtureJson(" ".repeat(8*1024*1024+1)));
});

import {computeReportedOrderedTransactionRoot,inspectReportedDenimBlockTransactions} from "./header-hash.mjs";
test("ordered root reconstructs empty and single-value canonical RLP keys",()=>{
 assert.equal(computeReportedOrderedTransactionRoot([]),rawHex(digest(encode(Buffer.alloc(0)))));
 const value=Buffer.from([2,3,4]);
 assert.equal(computeReportedOrderedTransactionRoot([rawHex(value)]),rawHex(digest(encode([Buffer.from([0x20,0x80]),value]))));
});
test("ordered root embeds short child nodes as RLP lists, not byte strings",()=>{
 const branch=Array.from({length:17},()=>Buffer.alloc(0));
 branch[8]=[Buffer.from([0x30]),Buffer.from([2])];
 branch[0]=[Buffer.from([0x31]),Buffer.from([3])];
 assert.equal(computeReportedOrderedTransactionRoot(["0x02","0x03"]),rawHex(digest(encode(branch))));
});
test("ordered root matches independent two-deposit and three-transaction fixtures",()=>{
 const x=l1HeaderSignedFixture(),first=x.entries[0];
 const raw=[first.l1InfoRaw,first.rawTransaction,x.raw];
 const r=inspectReportedDenimBlockTransactions(first,raw);
 assert.equal(r.reportedCompleteOrderedTransactionRootMatches,true);
 assert.equal(r.computedOrderedTransactionRoot,first.header.transactionsRoot);
 assert.equal(r.reportedOrderedTransactionCount,3);
 for(const flag of ["fixtureProvenanceAuthenticated","executionClientReplayVerified","actualExecutionEvidenceVerified","transactionExecutionVerified","transactionInclusionProofVerified","l1OriginAuthenticated","baseTimeExecutionVerified","effectiveForkActivationVerified","authenticatedCheckpointVerified","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","executionReady","executable"])assert.equal(r[flag],false);
 assert.equal(Object.isFrozen(r),true);
 const second=x.entries[1];
 assert.equal(inspectReportedDenimBlockTransactions(second,[second.l1InfoRaw,second.rawTransaction]).reportedOrderedTransactionCount,2);
});
for(const [name,mutate] of [
 ["missing user transaction",a=>a.pop()],
 ["extra transaction",a=>a.push("0x01")],
 ["swapped reserved deposits",a=>[a[0],a[1]]=[a[1],a[0]]],
 ["different user bytes",a=>a[2]="0x01"],
 ["sparse list",a=>delete a[2]]
])test("ordered Denim export rejects "+name,()=>{
 const x=l1HeaderSignedFixture(),e=x.entries[0],raw=[e.l1InfoRaw,e.rawTransaction,x.raw];mutate(raw);
 assert.throws(()=>inspectReportedDenimBlockTransactions(e,raw),/Invalid reported Base header/);
});
test("ordered transaction root rejects invalid and oversized opaque values",()=>{
 for(const raw of [null,["0x"],["0x0"],["0xAB"],Array(4097).fill("0x01"),["0x"+"ab".repeat(1024*1024+1)],Array(9).fill("0x"+"ab".repeat(1024*1024))])assert.throws(()=>computeReportedOrderedTransactionRoot(raw),/Invalid reported Base header/);
});
