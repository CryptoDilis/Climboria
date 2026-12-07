import test from "node:test";
import assert from "node:assert/strict";
import {keccak_256} from "@noble/hashes/sha3";
import {inspectReportedReceiptBloom} from "./receipt-bloom.mjs";

// Independent OpenSSL KECCAK-256 vectors; rate boundary exercises padding.
for(const [name,input,expected] of [
 ["empty",Buffer.alloc(0),"c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"],
 ["abc",Buffer.from("abc"),"4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45"],
 ["136 bytes",Buffer.from(Array.from({length:136},(_,i)=>i)),"7ce759f1ab7f9ce437719970c26b0a66ff11fe3e38e17df89cf5d29c7d7f807e"],
 ["137 bytes",Buffer.from(Array.from({length:137},(_,i)=>i)),"ac73d4fae68b8453f764007c1a20ce95994187861f0c3227a3a8e99a73a3b1db"]
])test("Keccak-256 "+name,()=>assert.equal(Buffer.from(keccak_256(input)).toString("hex"),expected));
const h=c=>"0x"+c.repeat(64),a=c=>"0x"+c.repeat(40);
function fixture(){
 const expected={chainId:8453,transactionHash:h("1"),from:a("2"),to:a("3"),input:"0x12345678"};
 return {expected,evidence:{chainId:"0x2105",
 transaction:{chainId:"0x2105",hash:h("1"),from:a("2"),to:a("3"),input:"0x12345678",value:"0x0",blockHash:h("4"),blockNumber:"0x10",transactionIndex:"0x0",gas:"0x10000",type:"0x2"},
 receipt:{transactionHash:h("1"),from:a("2"),to:a("3"),status:"0x1",contractAddress:null,blockHash:h("4"),blockNumber:"0x10",transactionIndex:"0x0",gasUsed:"0x5208",effectiveGasPrice:"0x1",type:"0x2",cumulativeGasUsed:"0x5208",logsBloom:"0x"+"00".repeat(256),logs:[]},
 canonicalBlock:{number:"0x10",hash:h("4"),transactions:[h("1")],receiptsRoot:h("8")},
 finalizedBlock:{number:"0x11",hash:h("5")}}};
}
const inspect=f=>inspectReportedReceiptBloom(f.expected,f.evidence);
function withLog(){
 const f=fixture(),r=f.evidence.receipt;
 r.logs=[{transactionHash:r.transactionHash,blockHash:r.blockHash,blockNumber:r.blockNumber,transactionIndex:r.transactionIndex,logIndex:"0x0",removed:false,address:a("6"),topics:[h("7")],data:"0x1234"}];
 const expected=Buffer.alloc(256);
 // Independently calculated using OpenSSL hashes of 20 x 0x66 and 32 x 0x77.
 for(const [index,value] of [[2,8],[13,128],[90,2],[128,64],[192,2],[226,64]])expected[index]=value;
 r.logsBloom="0x"+expected.toString("hex");
 return f;
}
test("empty bloom matches, without authenticating anything",()=>{
 const r=inspect(fixture());
 assert.equal(r.reportedBloomMatches,true);
 for(const flag of ["logsBloomVerified","receiptHeaderAuthenticated","receiptInclusionProofVerified","transactionInclusionProofVerified","receiptFinalityVerified","executionReady","executable"])assert.equal(r[flag],false);
});
test("independent nonempty bloom and data exclusion",()=>{
 const f=withLog();assert.equal(inspect(f).computedLogsBloom,f.evidence.receipt.logsBloom);
 f.evidence.receipt.logs[0].data="0xabcd";
 assert.equal(inspect(f).reportedBloomMatches,true);
});
for(const [name,mutate] of [
 ["address",r=>r.logs[0].address=a("8")],
 ["topic",r=>r.logs[0].topics=[h("9")]],
 ["false zero bloom",r=>r.logsBloom="0x"+"00".repeat(256)],
 ["extra bit",r=>r.logsBloom="0x01"+r.logsBloom.slice(4)],
 ["missing log",r=>r.logs=[]]
])test("reject "+name,()=>{const f=withLog();mutate(f.evidence.receipt);assert.throws(()=>inspect(f),/Reported receipt bloom mismatch/);});
