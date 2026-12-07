import test from "node:test";
import assert from "node:assert/strict";
import {inspectBaseReceiptCandidate} from "../../dex/base-execution/receipt-evidence.mjs";
const h=c=>"0x"+c.repeat(64),a=c=>"0x"+c.repeat(40);
function fixture(){
 const expected={chainId:8453,transactionHash:h("1"),from:a("2"),to:a("3"),input:"0x12345678"};
 return {expected,evidence:{chainId:"0x2105",
 transaction:{chainId:"0x2105",hash:h("1"),from:a("2"),to:a("3"),input:"0x12345678",value:"0x0",blockHash:h("4"),blockNumber:"0x10",transactionIndex:"0x0",gas:"0x10000"},
 receipt:{transactionHash:h("1"),from:a("2"),to:a("3"),status:"0x1",contractAddress:null,blockHash:h("4"),blockNumber:"0x10",transactionIndex:"0x0",gasUsed:"0x5208",effectiveGasPrice:"0x1"},
 canonicalBlock:{number:"0x10",hash:h("4"),transactions:[h("1")]},
 finalizedBlock:{number:"0x11",hash:h("5")}}};
}
test("consistent synthetic receipt never establishes settlement or authorization",()=>{
 const {expected,evidence}=fixture(),r=inspectBaseReceiptCandidate(expected,evidence);
 assert.equal(r.reportedInclusionConsistent,true);
 for(const key of ["executionReady","executable","receiptFinalityVerified","tokenSettlementVerified","walletAuthorizationVerified","providerIndependenceVerified"])assert.equal(r[key],false);
 assert.equal(Object.isFrozen(r),true);
 assert.equal(Object.hasOwn(r,"input"),false);
});
const cases=[
 ["chain",e=>e.chainId="0x1"],["tx chain",e=>e.transaction.chainId="0x1"],
 ["hash",e=>e.receipt.transactionHash=h("6")],["sender",e=>e.receipt.from=a("9")],
 ["target",e=>e.transaction.to=a("9")],["input",e=>e.transaction.input="0xdeadbeef"],
 ["native value",e=>e.transaction.value="0x1"],["revert",e=>e.receipt.status="0x0"],
 ["creation",e=>e.receipt.contractAddress=a("9")],["reorg",e=>e.canonicalBlock.hash=h("6")],
 ["wrong block",e=>e.transaction.blockNumber="0x11"],["wrong index",e=>e.receipt.transactionIndex="0x1"],
 ["missing inclusion",e=>e.canonicalBlock.transactions=[]],["wrong inclusion",e=>e.canonicalBlock.transactions=[h("9")]],
 ["unfinalized",e=>e.finalizedBlock.number="0xf"],["same height wrong hash",e=>e.finalizedBlock.number="0x10"],
 ["malformed quantity",e=>e.receipt.gasUsed="0x05208"],["excess gas",e=>e.receipt.gasUsed="0x10001"],
 ["zero gas",e=>e.receipt.gasUsed="0x0"],["missing receipt",e=>delete e.receipt]
];
for(const [name,mutate] of cases)test("reject "+name,()=>{
 const {expected,evidence}=fixture();mutate(evidence);
 assert.throws(()=>inspectBaseReceiptCandidate(expected,evidence));
});
test("same-height reported finalized block must match receipt hash",()=>{
 const {expected,evidence}=fixture();evidence.finalizedBlock={number:"0x10",hash:h("4")};
 assert.equal(inspectBaseReceiptCandidate(expected,evidence).receiptFinalityVerified,false);
});

import {prepareBaseReceiptTrieCandidate} from "../../dex/base-execution/receipt-trie-encoding.mjs";
function trieFixture(index=0){
 const f=fixture(),e=f.evidence;
 const position="0x"+index.toString(16);
 e.transaction.type=e.receipt.type="0x2";
 e.transaction.transactionIndex=e.receipt.transactionIndex=position;
 e.canonicalBlock.transactions=Array(index+1).fill(h("7"));e.canonicalBlock.transactions[index]=f.expected.transactionHash;
 Object.assign(e.receipt,{cumulativeGasUsed:"0x5208",logsBloom:"0x"+"00".repeat(256),logs:[]});
 e.canonicalBlock.receiptsRoot=h("8");
 return f;
}
const trie=f=>prepareBaseReceiptTrieCandidate(f.expected,f.evidence);
test("canonical EIP-1559 empty-log payload and RLP index vectors",()=>{
 for(const [index,key] of [[0,"0x80"],[1,"0x01"],[127,"0x7f"],[128,"0x8180"],[256,"0x820100"]]){
  const r=trie(trieFixture(index));
  assert.equal(r.receiptTrieKey,key);
  assert.equal(r.receiptTrieValue,"0x02f9010801825208b90100"+"00".repeat(256)+"c0");
  for(const flag of ["receiptInclusionProofVerified","receiptHeaderAuthenticated","logsBloomVerified","transactionInclusionProofVerified","receiptFinalityVerified","executable"])assert.equal(r[flag],false);
 }
});
test("canonical nonempty log RLP vector, RPC metadata excluded",()=>{
 const f=trieFixture(),r=f.evidence.receipt;
 r.logs.push({transactionHash:r.transactionHash,blockHash:r.blockHash,blockNumber:r.blockNumber,transactionIndex:r.transactionIndex,logIndex:"0x5",removed:false,address:a("6"),topics:[h("7")],data:"0x1234"});
 // Synthetic bloom is deliberately not validated by this encoder.
 const result=trie(f);
 assert.equal(result.receiptTrieValue,"0x02f9014501825208b90100"+"00".repeat(256)+"f83cf83a94"+"6".repeat(40)+"e1a0"+"7".repeat(64)+"821234");
 r.l1Fee="0x12";r.logs[0].logIndex="0x6";
 assert.equal(trie(f).receiptTrieValue,result.receiptTrieValue);
});
for(const [name,change] of [
 ["deposit type",e=>e.receipt.type="0x7e"],["mismatched transaction type",e=>e.transaction.type="0x1"],
 ["missing cumulative gas",e=>delete e.receipt.cumulativeGasUsed],["low cumulative gas",e=>e.receipt.cumulativeGasUsed="0x1"],
 ["noncanonical cumulative gas",e=>e.receipt.cumulativeGasUsed="0x05208"],["short bloom",e=>e.receipt.logsBloom="0x00"],
 ["missing root",e=>delete e.canonicalBlock.receiptsRoot],["zero root",e=>e.canonicalBlock.receiptsRoot=h("0")],
 ["missing logs",e=>delete e.receipt.logs],["too many logs",e=>e.receipt.logs=Array(513).fill({})],
 ["unrelated log",e=>e.receipt.logs=[{transactionHash:h("9")}]]
])test("trie candidate rejects "+name,()=>{const f=trieFixture();change(f.evidence);assert.throws(()=>trie(f));});

test("receipt encoding rejects sparse log and topic arrays without eliding slots",()=>{
 const f=trieFixture(),r=f.evidence.receipt;
 r.logs=new Array(1);
 assert.throws(()=>trie(f),/Sparse receipt logs/);
 const log={transactionHash:r.transactionHash,blockHash:r.blockHash,blockNumber:r.blockNumber,transactionIndex:r.transactionIndex,logIndex:"0x0",removed:false,address:a("6"),topics:new Array(1),data:"0x"};
 r.logs=[log];
 assert.throws(()=>trie(f),/Sparse receipt topics/);
 log.topics=[h("7"),,h("8")];
 assert.throws(()=>trie(f),/Sparse receipt topics/);
 log.topics=[];
 assert.equal(trie(f).receiptEncodingPrepared,true);
 assert.equal(trie(f).executable,false);
});
