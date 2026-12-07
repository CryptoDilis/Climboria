import test from "node:test";
import assert from "node:assert/strict";
import {inspectFundedSimulationEvidence,observeFundedComposedSimulation} from "../../dex/base-execution/funded-composed-simulation.mjs";
import {observeComposedBaseQuoteSimulation} from "../../dex/base-execution/composed-quote-simulation.mjs";
import {inspectFourActionQuote} from "../../dex/base-execution/four-action-composition-policy.mjs";
import {BASE_UNIV3_FACTORY} from "../../dex/base-execution/univ3-action-policy.mjs";
const sell="0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",buy="0x4200000000000000000000000000000000000006",taker="0x"+"1".repeat(40),target="0x"+"2".repeat(40),feeRecipient="0x"+"3".repeat(40),surplusRecipient="0x"+"4".repeat(40),holder="0x0000000000001ff3684f28c67538d4d072c22734";
const price=BigInt("0x2b0208b01e834bd8c6b0e"),limit=price*1001n/1000n;
const intent={chainId:8453,sellToken:sell,buyToken:buy,sellAmount:"100000",minimumBuyAmount:"100",taker};
const blockHash="0x"+"a".repeat(64),blockNumber="0x3b55a4c",timestamp=1800000000;
const state={chainId:8453,pool:"0xd0b53d9277642d899df5c87a3966a349a798f224",factory:BASE_UNIV3_FACTORY,token0:buy,token1:sell,fee:"500",poolRuntimeSha256:"0d14cff6e9be9c1cf4ff7a4856a44e5d17b8a92db7e1f41f2fb5e73ad8b5419a",factoryRuntimeSha256:"8545609892cc8d7d608dd4420ee110ab98448730570824fb029228e33846d28c",blockHash,blockNumber,sqrtPriceX96:price.toString(),liquidity:"1000000",unlocked:true,timestamp};
const review={reviewedSettler:target,observedTimestamp:timestamp,reviewedMinimumBuyAmount:"110",reviewedExpectedBuyAmount:"120",sellFeeRecipient:feeRecipient,maxSellFeePpm:"2000",surplusRecipient,maxSurplusPpm:"1000",maxSurplusCapPpm:"5000",reviewedSqrtPriceLimitX96:limit.toString(),reviewedPoolId:500,reviewedBlockHash:blockHash,reviewedBlockNumber:blockNumber,reviewedMaxSpotPriceMovementBps:30,reviewedMaxNominalSellFee:"200"};
const word=v=>(typeof v==="string"&&v.startsWith("0x")?v.slice(2):BigInt(v).toString(16)).padStart(64,"0");
const funding="c1fb425e"+[target,sell,100000,0,timestamp+60,192,0].map(word).join("");
const fee="38c9c147"+[sell,1500,sell,36,160,68].map(word).join("")+("a9059cbb"+word(feeRecipient)+word(0)).padEnd(192,"0");
const swap="8d68a156"+[target,1000000,128,110,64].map(word).join("")+sell.slice(2)+"00"+"0001f4"+limit.toString(16).padStart(40,"0")+buy.slice(2);
const surplus="5f80abae"+[surplusRecipient,buy,120,1000,5000].map(word).join("");
const actions=[funding,fee,swap,surplus];
const contractPolicy={chainId:8453,allowanceHolders:[holder],transactionTargets:[holder],nestedRoutes:[{operator:target,target,selector:"0x1fff991f",actionSelectors:actions.map(x=>"0x"+x.slice(0,8))}]};
function quote(list=actions,{operator=target,recipient=taker,minimum=110}={}){
 let offset=list.length*32;const offsets=[],tails=[];
 for(const a of list){const tail=word(a.length/2)+a.padEnd(Math.ceil(a.length/64)*64,"0");offsets.push(word(offset));tails.push(tail);offset+=tail.length/2;}
 const inner="1fff991f"+[recipient,buy,minimum,160,0,list.length].map(word).join("")+offsets.join("")+tails.join("");
 const data="0x2213bc0b"+[operator,sell,100000,target,160,inner.length/2].map(word).join("")+inner.padEnd(Math.ceil(inner.length/64)*64,"0");
 return {chainId:8453,sellToken:sell,buyToken:buy,sellAmount:"100000",buyAmount:"120",minBuyAmount:"110",liquidityAvailable:true,fees:{zeroExFee:{amount:"150",token:sell},integratorFee:null,gasFee:null},allowanceTarget:holder,issues:{allowance:null,balance:null,simulationIncomplete:false},transaction:{to:holder,value:"0",data}};
}
test("four-action synthetic candidate remains non-executable",()=>{
 const q=quote(),r=inspectFourActionQuote(intent,q,contractPolicy,review,state);
 assert.equal(r.actionCount,4);assert.equal(r.nominalSellFeeUpperBound,"150");assert.equal(r.executable,false);assert.equal(r.stateAuthenticated,false);assert.ok(!JSON.stringify(r).includes(q.transaction.data));
});
test("reject missing, duplicate, reordered and malformed action sequences",()=>{
 for(const list of [[funding,swap,surplus],[funding,fee,fee,surplus],[funding,swap,fee,surplus],[funding,fee,swap,surplus,surplus],[funding,fee,swap,surplus.slice(0,-64)+word(6000)]])assert.throws(()=>inspectFourActionQuote(intent,quote(list),contractPolicy,review,state));
});
test("reject mismatched intent, independent caps and state",()=>{
 for(const patch of [{reviewedExpectedBuyAmount:"121"},{reviewedMinimumBuyAmount:"111"},{reviewedMaxNominalSellFee:"149"},{observedTimestamp:timestamp+1},{reviewedSettler:feeRecipient},{surplusRecipient:taker}])assert.throws(()=>inspectFourActionQuote(intent,quote(),contractPolicy,{...review,...patch},state));
 assert.throws(()=>inspectFourActionQuote(intent,quote(actions,{recipient:feeRecipient}),contractPolicy,review,state));
 assert.throws(()=>inspectFourActionQuote(intent,quote(),contractPolicy,review,{...state,unlocked:false}));
});

const anchor={block:blockNumber,hash:blockHash};
function simulationFixture({mutate,disagree=false}={}){
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()},calls=[];
 const fetchImpl=async(url,opts)=>{
  const req=JSON.parse(opts.body);calls.push({url,...req});
  mutate?.(q,calls.length);
  let result;
  if(req.method==="eth_chainId")result="0x2105";
  else if(req.method==="eth_getBlockByNumber")result={number:blockNumber,hash:blockHash};
  else if(req.method==="eth_call"){
   assert.equal(req.params[0].data,quote().transaction.data);assert.equal(req.params[0].from,taker);
   assert.deepEqual(req.params[1],{blockHash,requireCanonical:true});
   result=disagree&&url.includes("publicnode")?"0x01":"0x00";
  }else throw Error("Unexpected RPC");
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}));
 };
 return {q,calls,opts:{authorized:true,referenceBlock:anchor,secondaryRpcUrl:"https://base-rpc.publicnode.com",fetchImpl}};
}
test("same-block composed simulation snapshots the reviewed candidate and remains non-executable",async()=>{
 const f=simulationFixture({mutate(q,n){if(n===1)q.transaction.data="0xdeadbeef";}});
 const r=await observeComposedBaseQuoteSimulation(intent,f.q,contractPolicy,review,state,f.opts);
 assert.equal(f.calls.filter(x=>x.method==="eth_call").length,2);assert.equal(r.offlineCompositionPassed,true);assert.equal(r.executable,false);assert.equal(r.balanceDeltasVerified,false);assert.equal(r.stateAuthenticated,false);assert.equal(r.actualQuoteVerified,false);
 assert.ok(!JSON.stringify(r).includes(quote().transaction.data));
});
test("reject mismatched quote or state block, missing funds/allowance and composition before any RPC",async()=>{
 for(const patch of [{blockNumber:"1"},{blockNumber:undefined},{issues:{...quote().issues,allowance:{spender:holder,actual:"0"}}},{issues:{...quote().issues,balance:{actual:"0"}}},{transaction:quote([funding,swap,fee,surplus]).transaction}]){
  const f=simulationFixture();await assert.rejects(observeComposedBaseQuoteSimulation(intent,{...f.q,...patch},contractPolicy,review,state,f.opts));assert.equal(f.calls.length,0);
 }
 const f=simulationFixture();
 await assert.rejects(observeComposedBaseQuoteSimulation(intent,f.q,contractPolicy,review,state,{...f.opts,referenceBlock:{...anchor,block:"0x1"}}));assert.equal(f.calls.length,0);
 await assert.rejects(observeComposedBaseQuoteSimulation(intent,f.q,contractPolicy,review,state,{...f.opts,authorized:false}));assert.equal(f.calls.length,0);
});
test("disagreeing simulation results reject composed observation",async()=>{
 const f=simulationFixture({disagree:true});await assert.rejects(observeComposedBaseQuoteSimulation(intent,f.q,contractPolicy,review,state,f.opts));assert.equal(f.calls.filter(x=>x.method==="eth_call").length,2);
});

const fundedReview={...review,reviewedSellTokenCodeSha256:"f".repeat(64)};
const funds={chainId:8453,readOnly:true,observationOnly:true,executable:false,matchedAcrossDistinctRpcHosts:true,providerIndependenceVerified:false,observedBlock:blockNumber,observedBlockHash:blockHash,sellToken:sell,spender:holder,requestedSellAmount:"100000",observedSellTokenCodeSha256:"f".repeat(64),observedBalance:"100001",observedAllowance:"100000",next:"exact-allowance-observed",proposedApprovalAmount:null};
test("exact funded state at reviewed block is observation only",()=>{
 const r=inspectFundedSimulationEvidence(intent,fundedReview,anchor,funds);
 assert.equal(r.observedAllowance,"100000");assert.equal(r.executable,false);assert.equal(r.stateAuthenticated,false);
});
test("reject incorrect balance, excessive allowance, token code, spender or anchor",()=>{
 for(const patch of [{observedBalance:"99999"},{observedAllowance:"99999"},{observedAllowance:"100001"},{observedAllowance:((1n<<256n)-1n).toString()},{observedSellTokenCodeSha256:"e".repeat(64)},{spender:target},{observedBlock:"0x1"},{observedBlockHash:"0x"+"b".repeat(64)},{matchedAcrossDistinctRpcHosts:false},{next:"exact-approval-review-required"},{proposedApprovalAmount:"100000"}])assert.throws(()=>inspectFundedSimulationEvidence(intent,fundedReview,anchor,{...funds,...patch}));
});
test("funded wrapper rejects unreviewed inputs before any RPC",async()=>{
 const f=simulationFixture();
 for(const [q,r,opts] of [[f.q,review,f.opts],[{...f.q,blockNumber:"1"},fundedReview,f.opts],[f.q,fundedReview,{...f.opts,authorized:false}],[{...f.q,transaction:quote([funding,swap,fee,surplus]).transaction},fundedReview,f.opts]]){
  await assert.rejects(observeFundedComposedSimulation(intent,q,contractPolicy,r,state,opts));assert.equal(f.calls.length,0);
 }
});
test("funded wrapper never reaches simulation when holder runtime evidence fails",async()=>{
 const f=simulationFixture(),calls=[];
 const fetchImpl=async(url,opts)=>{
  const req=JSON.parse(opts.body);calls.push(req.method);
  let result;
  if(req.method==="eth_chainId")result="0x2105";
  else if(req.method==="eth_blockNumber")result=blockNumber;
  else if(req.method==="eth_getBlockByNumber")result={number:blockNumber,hash:blockHash};
  else if(req.method==="eth_getCode")result="0x";
  else throw Error("Unexpected simulation");
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}));
 };
 await assert.rejects(observeFundedComposedSimulation(intent,f.q,contractPolicy,fundedReview,state,{...f.opts,fetchImpl}),/holder runtime/);
 assert.deepEqual(calls,["eth_chainId","eth_blockNumber","eth_getBlockByNumber","eth_getCode"]);
});

import {inspectUsdcQuoteParticipants,decodeUsdcBool,observeUsdcQuoteParticipants} from "../../dex/base-execution/usdc-quote-participant-observation.mjs";
test("USDC participant set binds taker, holder, reviewed Settler, pool and both reviewed fee recipients",()=>{
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()};
 assert.deepEqual(inspectUsdcQuoteParticipants(intent,q,contractPolicy,review,state,anchor),[taker,holder,target,state.pool,feeRecipient,surplusRecipient]);
 for(const [badQuote,badReview,badAnchor] of [[{...q,blockNumber:"1"},review,anchor],[q,{...review,sellFeeRecipient:taker},anchor],[q,review,{...anchor,hash:"0x"+"b".repeat(64)}]])assert.throws(()=>inspectUsdcQuoteParticipants(intent,badQuote,contractPolicy,badReview,state,badAnchor));
});
test("USDC canonical bool rejects malformed or noncanonical response",()=>{
 assert.equal(decodeUsdcBool("0x"+word(0)),false);assert.equal(decodeUsdcBool("0x"+word(1)),true);
 for(const invalid of ["0x01","0x"+word(2),"0x"+word(256),null,1])assert.throws(()=>decodeUsdcBool(invalid));
});
test("USDC participant observation refuses unapproved, changed code or wrong chain before participant queries",async()=>{
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()},calls=[];
 const fetchImpl=async(url,opts)=>{
  const req=JSON.parse(opts.body);calls.push(req);
  let result;
  if(req.method==="eth_chainId")result="0x2105";
  else if(req.method==="eth_getBlockByNumber")result={number:blockNumber,hash:blockHash};
  else if(req.method==="eth_getCode"){assert.deepEqual(req.params[1],{blockHash,requireCanonical:true});result="0x6000";}
  else throw Error("Unexpected participant query");
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}));
 };
 await assert.rejects(observeUsdcQuoteParticipants(intent,q,contractPolicy,review,state,{referenceBlock:anchor,fetchImpl}),/authorization/);
 assert.equal(calls.length,0);
 await assert.rejects(observeUsdcQuoteParticipants(intent,q,contractPolicy,review,state,{authorized:true,referenceBlock:anchor,fetchImpl}),/runtime changed/);
 assert.deepEqual(calls.map(x=>x.method),["eth_chainId","eth_getBlockByNumber","eth_getCode"]);
});

import {observeFirmQuoteWithFundedSimulation} from "../../dex/base-execution/firm-quote-observation.mjs";
test("single private quote reaches funded preflight without exposing raw data to reviewer or repeating provider request",async()=>{
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()};
 let providerCalls=0,reviewCalls=0;const rpcMethods=[];
 await assert.rejects(observeFirmQuoteWithFundedSimulation({
  authorized:true,simulationAuthorized:true,taker,apiKey:"synthetic-secret",
  fetchImpl:async()=>{providerCalls++;return new Response(JSON.stringify(q));},
  reviewCandidate:async observation=>{
   reviewCalls++;assert.equal(observation.reportedProviderBlock,q.blockNumber);
   assert.ok(!JSON.stringify(observation).includes(q.transaction.data));
   // Mutating the reviewer's copy cannot change the original provider response.
   observation.reportedProviderBlock="1";
   return {minimumBuyAmount:intent.minimumBuyAmount,contractPolicy,review:fundedReview,state,referenceBlock:anchor};
  },
  rpcFetchImpl:async(url,opts)=>{
   const req=JSON.parse(opts.body);rpcMethods.push(req.method);
   let result;
   if(req.method==="eth_chainId")result="0x2105";
   else if(req.method==="eth_blockNumber")result=blockNumber;
   else if(req.method==="eth_getBlockByNumber")result={number:blockNumber,hash:blockHash};
   else if(req.method==="eth_getCode")result="0x";
   else throw Error("Unexpected simulation");
   return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}));
  }
 }),{message:"Reviewed funded simulation rejected"});
 assert.equal(providerCalls,1);assert.equal(reviewCalls,1);
 assert.deepEqual(rpcMethods,["eth_chainId","eth_blockNumber","eth_getBlockByNumber","eth_getCode"]);
});

import {observeFirmQuoteAndPool} from "../../dex/base-execution/firm-quote-pool-observation.mjs";
test("optional public pool diagnostics use one quote and reject disagreeing block hashes before state reads",async()=>{
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()};
 let providerCalls=0;const rpcMethods=[];
 const options={authorized:true,poolAuthorized:true,taker,apiKey:"synthetic-secret",
 fetchImpl:async()=>{providerCalls++;return new Response(JSON.stringify(q));},
 rpcFetchImpl:async(url,opts)=>{
  const req=JSON.parse(opts.body);rpcMethods.push(req.method);
  assert.ok(!opts.body.includes(taker));assert.ok(!opts.body.includes(q.transaction.data));assert.ok(!JSON.stringify(opts.headers).includes("synthetic-secret"));
  let result;
  if(req.method==="eth_chainId")result="0x2105";
  else if(req.method==="eth_getBlockByNumber"){assert.deepEqual(req.params,[blockNumber,false]);result={number:blockNumber,hash:url.includes("publicnode")?"0x"+"b".repeat(64):blockHash};}
  else throw Error("Unexpected state query");
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}));
 }};
 await assert.rejects(observeFirmQuoteAndPool({...options,poolAuthorized:false}),/authorization/);
 assert.equal(providerCalls,0);
 const result=await observeFirmQuoteAndPool(options);
 assert.equal(providerCalls,1);assert.deepEqual(rpcMethods,["eth_chainId","eth_getBlockByNumber","eth_chainId","eth_getBlockByNumber"]);
 assert.equal(result.poolObservationStatus,"rpc-verification-failed");assert.equal(result.executable,false);assert.equal(result.pool,null);
 assert.ok(!JSON.stringify(result).includes(q.transaction.data));
});
test("unsupported projected quote route avoids pool RPC calls",async()=>{
 const q={...quote([funding,fee,surplus]),blockNumber:BigInt(blockNumber).toString()};
 let providerCalls=0,rpcCalls=0;
 const result=await observeFirmQuoteAndPool({authorized:true,poolAuthorized:true,taker,apiKey:"synthetic-secret",fetchImpl:async()=>{providerCalls++;return new Response(JSON.stringify(q));},rpcFetchImpl:async()=>{rpcCalls++;throw Error("Unexpected RPC");}});
 assert.equal(providerCalls,1);assert.equal(rpcCalls,0);assert.equal(result.poolObservationStatus,"unsupported-or-incomplete-route");assert.equal(result.actualQuotePoolVerified,false);
});


test("optional pool cancellation before provider or during public RPC is sanitized and never retried",async()=>{
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()};
 for(const preAbort of [true,false]){
  const controller=new AbortController();let providerCalls=0,rpcCalls=0;
  if(preAbort)controller.abort("private cancellation reason");
  await assert.rejects(observeFirmQuoteAndPool({authorized:true,poolAuthorized:true,taker,apiKey:"synthetic-secret",signal:controller.signal,
   fetchImpl:async()=>{providerCalls++;return new Response(JSON.stringify(q));},
   rpcFetchImpl:async()=>{rpcCalls++;controller.abort("private cancellation reason");throw Error("private cancellation reason");}
  }),{message:"Firm quote cancelled or timed out"});
  assert.deepEqual([providerCalls,rpcCalls],preAbort?[0,0]:[1,1]);
 }
});

test("aborted independent funded reviewer cannot delay caller or start RPC after a late result",async()=>{
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()};
 for(const rejectLate of [false,true]){
  const controller=new AbortController();
  let providerCalls=0,reviewCalls=0,rpcCalls=0,release,fail,reviewSignal;
  let markStarted;const started=new Promise(resolve=>markStarted=resolve);
  const waiting=new Promise((resolve,reject)=>{release=resolve;fail=reject;});
  const pending=observeFirmQuoteWithFundedSimulation({
   authorized:true,simulationAuthorized:true,taker,apiKey:"synthetic-secret",signal:controller.signal,
   fetchImpl:async()=>{providerCalls++;return new Response(JSON.stringify(q));},
   reviewCandidate:async(_,options)=>{reviewCalls++;reviewSignal=options.signal;markStarted();return waiting;},
   rpcFetchImpl:async()=>{rpcCalls++;throw Error("Unexpected RPC");}
  });
  await started;
  const rejected=assert.rejects(pending,{message:"Firm quote cancelled or timed out"});
  controller.abort("private cancellation reason");
  // The caller must reject BEFORE an uncooperative reviewer resolves.
  let timer;
  try{await Promise.race([rejected,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Cancellation did not settle")),1000);})]);}
  finally{clearTimeout(timer);}
  assert.equal(reviewSignal.aborted,true);
  if(rejectLate)fail(Error("private reviewer error"));
  else release({minimumBuyAmount:intent.minimumBuyAmount,contractPolicy,review:fundedReview,state,referenceBlock:anchor});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual([providerCalls,reviewCalls,rpcCalls],[1,1,0]);
 }
});

import {inspectComposedBaseSettlement} from "../../dex/base-execution/settlement-evidence.mjs";
function settlementFixture(){
 const q={...quote(),blockNumber:BigInt(blockNumber).toString()};
 const transactionHash="0x"+"d".repeat(64),receiptHash="0x"+"e".repeat(64),height="0x"+(BigInt(blockNumber)+1n).toString(16),transactionIndex="0x0";
 const expected={chainId:8453,transactionHash,from:taker,to:holder,input:q.transaction.data};
 const meta={transactionHash,blockHash:receiptHash,blockNumber:height,transactionIndex};
 const transfer="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
 const log=(address,from,to,amount,index)=>({...meta,address,topics:[transfer,"0x"+word(from),"0x"+word(to)],data:"0x"+word(amount),logIndex:index,removed:false});
 const receipt={...meta,from:taker,to:holder,status:"0x1",contractAddress:null,gasUsed:"0x5208",effectiveGasPrice:"0x2",l1Fee:"0x10",logs:[log(sell,taker,target,100000,"0x1"),log(buy,target,taker,115,"0x2")]};
 const evidence={chainId:"0x2105",receipt,transaction:{...meta,hash:transactionHash,chainId:"0x2105",from:taker,to:holder,input:expected.input,value:"0x0",gas:"0x10000"},canonicalBlock:{number:height,hash:receiptHash,timestamp:"0x"+(timestamp+12).toString(16),transactions:[transactionHash]},finalizedBlock:{number:height,hash:receiptHash}};
 const balances={...meta,scope:"transaction-local",chainId:8453,taker,sellToken:sell,buyToken:buy,sellBefore:"200000",sellAfter:"100000",buyBefore:"5",buyAfter:"120"};
 return {q,expected,evidence,balances,review:{...review},state:{...state},fees:{maxKnownFeeWei:"50000"}};
}
const settlementRun=f=>inspectComposedBaseSettlement(intent,f.q,contractPolicy,f.review,f.state,f.expected,f.evidence,f.balances,f.fees);
test("composed settlement binds exact quoted transaction and remains diagnostic",()=>{
 const f=settlementFixture(),r=settlementRun(f);
 assert.equal(r.offlineRouteCompositionPassed,true);assert.equal(r.reportedFundingWindowConsistent,true);assert.equal(r.receiptTimestampAuthenticated,false);assert.equal(r.encodedFundingDeadline,String(timestamp+60));assert.equal(r.reportedBoughtRaw,"115");assert.equal(r.reportedCalldataMinimumBuyAmount,"110");
 for(const k of ["executable","executionReady","tokenSettlementVerified","reviewedQuoteAttestationVerified","deployedRouteIdentityVerified","actualFeeTransfersVerified","stateAuthenticated"])assert.equal(r[k],false);
 assert.ok(!JSON.stringify(r).includes(f.q.transaction.data));
});
test("composed settlement rejects substituted quote, calldata, target and block review",()=>{
 for(const mutate of [
 f=>{f.expected.input=f.evidence.transaction.input=quote([funding,swap,fee,surplus]).transaction.data;},
 f=>{f.expected.to=f.evidence.transaction.to=f.evidence.receipt.to=target;},
 f=>{f.q.transaction.data=quote([funding,swap,fee,surplus]).transaction.data;f.expected.input=f.evidence.transaction.input=f.q.transaction.data;},
 f=>{f.q.blockNumber="1";},
 f=>{f.review.reviewedBlockHash="0x"+"b".repeat(64);},
 f=>{f.review.reviewedExpectedBuyAmount="121";}
 ]){const f=settlementFixture();mutate(f);assert.throws(()=>settlementRun(f));}
});
test("composed settlement rejects receipt predating reviewed quote",()=>{
 const f=settlementFixture(),height="0x"+(BigInt(blockNumber)-1n).toString(16);
 for(const item of [f.evidence.receipt,f.evidence.transaction,f.balances,...f.evidence.receipt.logs])item.blockNumber=height;
 f.evidence.canonicalBlock.number=height;f.evidence.finalizedBlock.number=height;
 assert.throws(()=>settlementRun(f),/Receipt predates/);
});

function feeLog(f,token,from,to,amount,index="0x3"){
 const r=f.evidence.receipt;
 return {...r.logs[0],address:token,topics:[r.logs[0].topics[0],"0x"+word(from),"0x"+word(to)],data:"0x"+word(amount),logIndex:index};
}
test("reported fee logs are bounded observations, not authenticated fee settlement",()=>{
 const f=settlementFixture();
 f.evidence.receipt.logs.push(feeLog(f,sell,target,feeRecipient,150),feeLog(f,buy,target,surplusRecipient,1,"0x4"));
 const r=settlementRun(f);
 assert.equal(r.reportedSellFeeTransfersRaw,"150");assert.equal(r.reportedSurplusTransfersRaw,"1");
 assert.equal(r.reportedFeeRecipientFlowsConsistent,true);
 assert.equal(r.actualFeeTransfersVerified,false);assert.equal(r.feeTransferCompletenessVerified,false);
 const zero=settlementRun(settlementFixture());assert.equal(zero.reportedSellFeeTransfersRaw,"0");assert.equal(zero.feeTransferCompletenessVerified,false);
});
test("reject reported fee flow outside the reviewed roles or nominal funded sell bound",()=>{
 for(const args of [[sell,target,feeRecipient,151],[sell,holder,feeRecipient,100],[buy,target,feeRecipient,1],[sell,feeRecipient,target,1],[sell,target,surplusRecipient,1]]){
  const f=settlementFixture();f.evidence.receipt.logs.push(feeLog(f,...args));assert.throws(()=>settlementRun(f),/fee recipient flow|fee transfer exceeds/);
 }
 const f=settlementFixture();f.evidence.receipt.logs.push(feeLog(f,sell,target,feeRecipient,100),feeLog(f,sell,target,feeRecipient,51,"0x4"));assert.throws(()=>settlementRun(f),/fee transfer exceeds/);
});

test("reject absent, malformed, prequote and expired reported receipt timestamps",()=>{
 for(const value of [undefined,null,"0x00",timestamp,"0x"+(timestamp-1).toString(16),"0x"+(timestamp+61).toString(16)]){
  const f=settlementFixture();f.evidence.canonicalBlock.timestamp=value;assert.throws(()=>settlementRun(f),/Invalid quantity|outside reviewed funding window/);
 }
});
test("reported receipt timestamp at funding deadline remains diagnostic",()=>{
 const f=settlementFixture();f.evidence.canonicalBlock.timestamp="0x"+(timestamp+60).toString(16);
 const r=settlementRun(f);assert.equal(r.reportedFundingWindowConsistent,true);assert.equal(r.receiptTimestampAuthenticated,false);assert.equal(r.executable,false);
});
test("same reviewed block must report the same reviewed timestamp",()=>{
 const f=settlementFixture();
 for(const item of [f.evidence.receipt,f.evidence.transaction,f.balances,...f.evidence.receipt.logs]){item.blockNumber=blockNumber;item.blockHash=blockHash;}
 Object.assign(f.evidence.canonicalBlock,{number:blockNumber,hash:blockHash});
 Object.assign(f.evidence.finalizedBlock,{number:blockNumber,hash:blockHash});
 assert.throws(()=>settlementRun(f),/outside reviewed funding window/);
 f.evidence.canonicalBlock.timestamp="0x"+timestamp.toString(16);
 assert.equal(settlementRun(f).reportedFundingWindowConsistent,true);
});
