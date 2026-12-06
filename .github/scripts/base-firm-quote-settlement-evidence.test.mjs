import test from "node:test";
import assert from "node:assert/strict";
import {inspectBaseSettlementCandidate} from "../../dex/base-execution/settlement-evidence.mjs";
const a=c=>"0x"+c.repeat(40),h=c=>"0x"+c.repeat(64);
const USDC="0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",WETH="0x4200000000000000000000000000000000000006";
const transfer="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const indexed=a=>"0x"+a.slice(2).padStart(64,"0");
const word=n=>"0x"+BigInt(n).toString(16).padStart(64,"0");
const w=n=>BigInt(n).toString(16).padStart(64,"0");
const aw=addr=>addr.slice(2).padStart(64,"0");
function calldata({sellToken,buyToken,taker,sellAmount,minimumBuyAmount},changes={}){
 const x={sellToken,buyToken,taker,sellAmount,minimumBuyAmount,...changes};
 // One opaque action for ABI/intent consistency only, NOT an approved route.
 const nested="1fff991f"+aw(x.taker)+aw(x.buyToken)+w(x.minimumBuyAmount)+w(160)+w(0)+w(1)+w(32)+w(4)+"12345678".padEnd(64,"0");
 return "0x2213bc0b"+aw(a("5"))+aw(x.sellToken)+w(x.sellAmount)+aw(a("5"))+w(160)+w(nested.length/2)+nested.padEnd(Math.ceil(nested.length/64)*64,"0");
}
function replaceCalldata(f,changes){
 const data=calldata(f.input,changes);f.expected.input=data;f.evidence.transaction.input=data;
}
function fixture(reverse=false){
 const from=a("2"),to=a("3"),transactionHash=h("1"),blockHash=h("4"),blockNumber="0x10",transactionIndex="0x0";
 const sellToken=reverse?WETH:USDC,buyToken=reverse?USDC:WETH;
 const input={chainId:8453,taker:from,sellToken,buyToken,sellAmount:"1000000",minimumBuyAmount:"90"};
 const expected={chainId:8453,transactionHash,from,to,input:calldata(input)};
 const base={blockHash,blockNumber,transactionHash,transactionIndex};
 const log=(address,src,dst,n,i)=>({...base,address,topics:[transfer,indexed(src),indexed(dst)],data:word(n),logIndex:i,removed:false});
 const receipt={...base,from,to,status:"0x1",contractAddress:null,gasUsed:"0x5208",effectiveGasPrice:"0x2",l1Fee:"0x10",logs:[log(sellToken,from,to,1000000,"0x2"),log(buyToken,to,from,100,"0x3")]};
 const evidence={chainId:"0x2105",receipt,transaction:{chainId:"0x2105",hash:transactionHash,from,to,input:expected.input,value:"0x0",blockHash,blockNumber,transactionIndex,gas:"0x10000"},
 canonicalBlock:{number:blockNumber,hash:blockHash,transactions:[transactionHash]},finalizedBlock:{number:"0x11",hash:h("5")}};
 const balances={scope:"transaction-local",chainId:8453,transactionHash,blockHash,blockNumber,transactionIndex,taker:from,sellToken,buyToken,sellBefore:"2000000",sellAfter:"1000000",buyBefore:"20",buyAfter:"120"};
 return {input,expected,evidence,balances,fees:{maxKnownFeeWei:"50000"}};
}
const run=f=>inspectBaseSettlementCandidate(f.input,f.expected,f.evidence,f.balances,f.fees);
for(const reverse of [false,true])test("consistent synthetic amounts "+reverse,()=>{
 const result=run(fixture(reverse));
 assert.equal(result.reportedKnownFeeSubtotalWei,"42016");
 assert.equal(result.reportedSoldRaw,"1000000");assert.equal(result.reportedBoughtRaw,"100");
 assert.equal(result.reportedBalanceDeltasMatch,true);
 assert.equal(result.reportedBalancePositionMatches,true);
 assert.equal(result.reportedCalldataIntentMatches,true);
 assert.equal(result.reportedCalldataMinimumBuyAmount,"90");
 assert.equal(result.calldataActionSemanticsVerified,false);
 for(const k of ["tokenSettlementVerified","executionReady","executable","receiptFinalityVerified","allInFeeVerified","operatorFeeVerified","transactionLocalBalanceAuthenticated"])assert.equal(result[k],false);
});
for(const [name,mutate] of [
 ["wrong taker",f=>f.input.taker=a("8")],
 ["wrong sell amount",f=>f.evidence.receipt.logs[0].data=word(999999)],
 ["below output floor",f=>f.input.minimumBuyAmount="101"],
 ["duplicate index",f=>f.evidence.receipt.logs[1].logIndex="0x2"],
 ["removed log",f=>f.evidence.receipt.logs[0].removed=true],
 ["wrong transaction",f=>f.evidence.receipt.logs[1].transactionHash=h("9")],
 ["invalid token topic",f=>f.evidence.receipt.logs[0].topics[1]=h("1")],
 ["malformed transfer data",f=>f.evidence.receipt.logs[0].data="0x01"],
 ["reverse flow",f=>f.evidence.receipt.logs[0].topics.reverse()],
 ["reverse sell transfer",f=>{const l=f.evidence.receipt.logs[0];[l.topics[1],l.topics[2]]=[l.topics[2],l.topics[1]];}],
 ["mint to taker",f=>f.evidence.receipt.logs[1].topics[1]=word(0)],
 ["no transfer logs",f=>f.evidence.receipt.logs=[]],
 ["block-wide balance",f=>f.balances.scope="block"],
 ["wrong balance block",f=>f.balances.blockHash=h("9")],
 ["wrong balance chain",f=>f.balances.chainId=1],
 ["missing balance chain",f=>delete f.balances.chainId],
 ["wrong balance height",f=>f.balances.blockNumber="0x11"],
 ["missing balance height",f=>delete f.balances.blockNumber],
 ["wrong transaction position",f=>f.balances.transactionIndex="0x1"],
 ["missing transaction position",f=>delete f.balances.transactionIndex],
 ["noncanonical balance position",f=>f.balances.transactionIndex="0x00"],
 ["array masquerading as balance witness",f=>f.balances=Object.assign([],f.balances)],
 ["balance mismatch",f=>f.balances.buyAfter="121"],
 ["missing L1 fee",f=>delete f.evidence.receipt.l1Fee],
 ["fee cap too low",f=>f.fees.maxKnownFeeWei="42015"],
 ["bad fee cap",f=>f.fees.maxKnownFeeWei="0"],
 ["failed receipt",f=>f.evidence.receipt.status="0x0"]
])test("reject "+name,()=>{const f=fixture();mutate(f);assert.throws(()=>run(f));});

for(const [name,changes] of [
 ["different encoded sell token",{sellToken:a("8")}],
 ["different encoded sell amount",{sellAmount:"999999"}],
 ["different encoded recipient",{taker:a("8")}],
 ["different encoded buy token",{buyToken:a("8")}],
 ["encoded floor below user floor",{minimumBuyAmount:"89"}],
 ["reported output below encoded floor",{minimumBuyAmount:"101"}]
])test("reject "+name+" even with matching expected and observed calldata",()=>{
 const f=fixture();replaceCalldata(f,changes);assert.throws(()=>run(f),/Settlement calldata intent mismatch|Token transfer amount mismatch/);
});
test("reject identical but unsupported calldata",()=>{
 const f=fixture();f.expected.input=f.evidence.transaction.input="0x12345678";assert.throws(()=>run(f),/Unsupported AllowanceHolder/);
});
test("accept stronger encoded floor when observed output covers it, not execution approval",()=>{
 const f=fixture();replaceCalldata(f,{minimumBuyAmount:"100"});const r=run(f);
 assert.equal(r.reportedCalldataMinimumBuyAmount,"100");assert.equal(r.executable,false);assert.equal(r.calldataActionSemanticsVerified,false);
});
