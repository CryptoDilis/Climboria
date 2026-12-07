import test from "node:test";
import assert from "node:assert/strict";
import {keccak_256} from "@noble/hashes/sha3";
import {inspectReportedReceiptBloom} from "./receipt-bloom.mjs";
import {inspectReportedReceiptTrieProof} from "./receipt-mpt.mjs";
const h=c=>"0x"+c.repeat(64),a=c=>"0x"+c.repeat(40);
const hex=b=>"0x"+b.toString("hex"),hash=b=>Buffer.from(keccak_256(b));
const bytes=h=>Buffer.from(h.slice(2),"hex");
function prefix(n,s,l){
 if(n<56)return Buffer.from([s+n]);
 let x=n.toString(16);if(x.length%2)x="0"+x;
 const b=Buffer.from(x,"hex");return Buffer.concat([Buffer.from([l+b.length]),b]);
}
// Fixture encoder, separate from the decoder under test.
function rlp(x){
 if(Array.isArray(x)){const b=Buffer.concat(x.map(rlp));return Buffer.concat([prefix(b.length,192,247),b]);}
 if(x.length===1&&x[0]<128)return x;
 return Buffer.concat([prefix(x.length,128,183),x]);
}
function fixture(index=0){
 const expected={chainId:8453,transactionHash:h("1"),from:a("2"),to:a("3"),input:"0x12345678"};
 const i="0x"+index.toString(16),txs=Array(index+1).fill(h("7"));txs[index]=h("1");
 const evidence={chainId:"0x2105",
 transaction:{chainId:"0x2105",hash:h("1"),from:a("2"),to:a("3"),input:"0x12345678",value:"0x0",blockHash:h("4"),blockNumber:"0x10",transactionIndex:i,gas:"0x10000",type:"0x2"},
 receipt:{transactionHash:h("1"),from:a("2"),to:a("3"),status:"0x1",contractAddress:null,blockHash:h("4"),blockNumber:"0x10",transactionIndex:i,gasUsed:"0x5208",effectiveGasPrice:"0x1",type:"0x2",cumulativeGasUsed:"0x5208",logsBloom:"0x"+"00".repeat(256),logs:[]},
 canonicalBlock:{number:"0x10",hash:h("4"),transactions:txs,receiptsRoot:h("8")},
 finalizedBlock:{number:"0x11",hash:h("5")}};
 const value=bytes(inspectReportedReceiptBloom(expected,evidence).receiptTrieValue);
 return {expected,evidence,value};
}
const set=(f,nodes)=>{f.evidence.canonicalBlock.receiptsRoot=hex(hash(nodes[0]));return nodes.map(hex);};
const inspect=(f,p)=>inspectReportedReceiptTrieProof(f.expected,f.evidence,p);
function leaf(f){return rlp([Buffer.from([0x20,0x80]),f.value]);}
function branchFixture(){
 const f=fixture(128); // key 0x8180, extension nibble 8, branch nibble 1, leaf 80
 const terminal=rlp([Buffer.from([0x20,0x80]),f.value]);
 const branch=Array.from({length:17},()=>Buffer.alloc(0));
 branch[1]=hash(terminal);branch[2]=[Buffer.from([0x30]),Buffer.from([0x01])];
 const middle=rlp(branch),root=rlp([Buffer.from([0x18]),hash(middle)]);
 return {f,nodes:[root,middle,terminal]};
}
test("single leaf inclusion matches reported root only",()=>{
 const f=fixture(),p=set(f,[leaf(f)]),r=inspect(f,p);
 assert.equal(r.reportedReceiptTriePathMatches,true);
 for(const flag of ["receiptHeaderAuthenticated","receiptInclusionProofVerified","transactionInclusionProofVerified","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
});
test("extension and branch hashed path with inline sibling",()=>{
 const {f,nodes}=branchFixture();assert.equal(inspect(f,set(f,nodes)).reportedReceiptTriePathMatches,true);
});
for(const [name,change] of [
 ["wrong root",(f,p)=>{f.evidence.canonicalBlock.receiptsRoot=h("9");return p;}],
 ["missing node",(f,p)=>p.slice(0,2)],
 ["reordered nodes",(f,p)=>[p[0],p[2],p[1]]],
 ["extra node",(f,p)=>[...p,p[2]]],
 ["changed receipt",(f,p)=>{f.evidence.receipt.cumulativeGasUsed="0x5209";return p;}],
 ["sparse proof",(f,p)=>[p[0],,p[2]]],
 ["malformed hex",(f,p)=>[p[0],"0x0",p[2]]],
 ["oversize proof",(f,p)=>Array(71).fill(p[0])]
])test("reject "+name,()=>{const {f,nodes}=branchFixture();assert.throws(()=>inspect(f,change(f,set(f,nodes))),/Invalid receipt trie proof/);});
for(const [name,make] of [
 ["wrong leaf key",f=>rlp([Buffer.from([0x20,0x81]),f.value])],
 ["bad compact padding",f=>rlp([Buffer.from([0x21,0x80]),f.value])],
 ["noncanonical short RLP",f=>Buffer.from("c28101","hex")],
 ["trailing bytes",f=>Buffer.concat([leaf(f),Buffer.from([0])])],
 ["zero length extension",f=>rlp([Buffer.from([0]),hash(leaf(f))])]
])test("reject "+name+" even when root matches",()=>{const f=fixture();assert.throws(()=>inspect(f,set(f,[make(f)])),/Invalid receipt trie proof/);});

import {readFileSync} from "node:fs";
const externalVectors=JSON.parse(readFileSync(new URL("./receipt-trie-vectors.json",import.meta.url),"utf8"));
for(const vector of externalVectors.vectors){
 function externalFixture(){
  const f=fixture(vector.index);
  f.evidence.receipt.cumulativeGasUsed=vector.cumulativeGasUsed;
  f.evidence.canonicalBlock.receiptsRoot=externalVectors.root;
  return f;
 }
 test("independent Python/OpenSSL synthetic receipt path at "+vector.index,()=>{
  const r=inspect(externalFixture(),vector.proof);
  assert.equal(r.reportedReceiptTriePathMatches,true);
  for(const flag of ["receiptHeaderAuthenticated","receiptInclusionProofVerified","transactionInclusionProofVerified","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
 });
 test("independent vector rejects cumulative gas tamper at "+vector.index,()=>{
  const f=externalFixture();
  f.evidence.receipt.cumulativeGasUsed="0x"+(BigInt(vector.cumulativeGasUsed)+1n).toString(16);
  assert.throws(()=>inspect(f,vector.proof),/Invalid receipt trie proof/);
 });
 test("independent vector rejects wrong root at "+vector.index,()=>{
  const f=externalFixture();f.evidence.canonicalBlock.receiptsRoot=h("9");
  assert.throws(()=>inspect(f,vector.proof),/Invalid receipt trie proof/);
 });
}
test("same reported root does not permit proof substitution across receipt positions",()=>{
 const first=externalVectors.vectors[0],other=externalVectors.vectors[1];
 const f=fixture(first.index);f.evidence.receipt.cumulativeGasUsed=first.cumulativeGasUsed;
 f.evidence.canonicalBlock.receiptsRoot=externalVectors.root;
 assert.throws(()=>inspect(f,other.proof),/Invalid receipt trie proof/);
});

import {inspectReportedTransactionTrieProof} from "./receipt-mpt.mjs";
function txFixture(mutate=()=>{}){
 const f=fixture(),e=f.evidence;
 const fields=[Buffer.from("2105","hex"),Buffer.alloc(0),Buffer.from([1]),Buffer.from([2]),Buffer.from("010000","hex"),bytes(e.transaction.to),Buffer.alloc(0),bytes(e.transaction.input),[],Buffer.alloc(0),Buffer.from([1]),Buffer.from([2])];
 mutate(fields);
 const raw=Buffer.concat([Buffer.from([2]),rlp(fields)]);
 const txHash=hex(hash(raw));
 f.expected.transactionHash=e.transaction.hash=e.receipt.transactionHash=e.canonicalBlock.transactions[0]=txHash;
 const node=rlp([Buffer.from([0x20,0x80]),raw]);
 e.canonicalBlock.transactionsRoot=hex(hash(node));
 return {f,raw:hex(raw),proof:[hex(node)]};
}
const txInspect=({f,raw,proof})=>inspectReportedTransactionTrieProof(f.expected,f.evidence,raw,proof);
test("raw type-2 hash and transaction trie path match reported root only",()=>{
 const r=txInspect(txFixture());
 assert.equal(r.reportedRawTransactionHashMatches,true);
 assert.equal(r.reportedTransactionTriePathMatches,true);
 for(const flag of ["transactionSignatureVerified","transactionSenderRecovered","transactionInclusionProofVerified","receiptHeaderAuthenticated","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
});
for(const [name,mutate] of [
 ["chain",f=>f[0]=Buffer.from([1])],
 ["gas",f=>f[4]=Buffer.from([1])],
 ["target",f=>f[5]=Buffer.alloc(20,9)],
 ["native value",f=>f[6]=Buffer.from([1])],
 ["calldata",f=>f[7]=Buffer.from("deadbeef","hex")],
 ["access list",f=>f[8]=[[Buffer.alloc(20),[]]]],
 ["noncanonical scalar",f=>f[1]=Buffer.from([0])],
 ["fee ordering",f=>f[2]=Buffer.from([3])],
 ["parity",f=>f[9]=Buffer.from([2])],
 ["zero signature scalar",f=>f[10]=Buffer.alloc(0)],
 ["missing field",f=>f.pop()]
])test("reject raw transaction "+name+" despite matching hash and trie",()=>assert.throws(()=>txInspect(txFixture(mutate)),/Invalid receipt trie proof/));
for(const [name,mutate] of [
 ["raw hash mismatch",x=>x.raw=x.raw.slice(0,-2)+"03"],
 ["wrong root",x=>x.f.evidence.canonicalBlock.transactionsRoot=h("9")],
 ["missing proof",x=>x.proof=[]],
 ["extra node",x=>x.proof.push(x.proof[0])],
 ["receipt-root substitution",x=>x.f.evidence.canonicalBlock.transactionsRoot=x.f.evidence.canonicalBlock.receiptsRoot]
])test("reject transaction proof "+name,()=>{const x=txFixture();mutate(x);assert.throws(()=>txInspect(x),/Invalid receipt trie proof/);});

import {inspectReportedTransactionSignature} from "./receipt-mpt.mjs";
// Independent synthetic vector: Python cryptography/OpenSSL verified ECDSA and Keccak.
// Public test key only; never usable for funds or production signing.
const fixedRaw="0x02f86982210580010283010000943333333333333333333333333333333333333333808412345678c001a0c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5a06e40920e0f5455129401136b00c44d07c3237b1738a77bfc96e65616b148ee30";
const fixedSender="0x7e5f4552091a69125d5dfcb7b8c2659029395bdf";
const fixedHash="0x08dfb7dd2ae445dfe181f21908cbac129d4e455efe08854f9a2a02c07f492bda";
const fixedDigest="0x5d7a5c4f9f69d86da7b898bb68b6e915929f355360530bd6a62c0732e16a073d";
const signatureR=Buffer.from("c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5","hex");
const signatureS=Buffer.from("6e40920e0f5455129401136b00c44d07c3237b1738a77bfc96e65616b148ee30","hex");
function signatureFixture(mutate=()=>{}){
 const x=txFixture(fields=>{fields[9]=Buffer.from([1]);fields[10]=signatureR;fields[11]=signatureS;mutate(fields);});
 const e=x.f.evidence;
 x.f.expected.from=e.transaction.from=e.receipt.from=fixedSender;
 return x;
}
const sigInspect=x=>inspectReportedTransactionSignature(x.f.expected,x.f.evidence,x.raw,x.proof);
test("independent type-2 signature vector recovers exact synthetic sender",()=>{
 const x=signatureFixture();assert.equal(x.raw,fixedRaw);
 assert.equal(x.f.expected.transactionHash,fixedHash);
 const r=sigInspect(x);
 assert.equal(r.signingDigest,fixedDigest);assert.equal(r.recoveredSender,fixedSender);
 assert.equal(r.rawTransactionSignatureValid,true);assert.equal(r.rawTransactionSenderMatches,true);
 for(const flag of ["transactionSignatureVerified","transactionSenderRecovered","walletAuthorizationVerified","receiptHeaderAuthenticated","transactionInclusionProofVerified","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
});
test("reject independently reported but incorrect sender",()=>{
 const x=signatureFixture(),e=x.f.evidence;
 x.f.expected.from=e.transaction.from=e.receipt.from=a("8");
 assert.throws(()=>sigInspect(x),/Invalid receipt trie proof/);
});
for(const [name,mutate] of [
 ["flipped recovery parity",f=>f[9]=Buffer.alloc(0)],
 ["out of range r",f=>f[10]=Buffer.alloc(32,255)],
 ["high s",f=>f[11]=Buffer.alloc(32,255)],
 ["changed nonce",f=>f[1]=Buffer.from([1])],
 ["changed fee",f=>f[3]=Buffer.from([3])]
])test("signature diagnostic rejects "+name+" despite matching raw hash and root",()=>assert.throws(()=>sigInspect(signatureFixture(mutate)),/Invalid receipt trie proof/));
