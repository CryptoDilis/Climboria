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
