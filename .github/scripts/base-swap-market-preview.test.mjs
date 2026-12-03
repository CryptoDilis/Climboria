import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BASE_CHAIN_ID, BASE_MARKET_ENDPOINT, canonicalBaseAddress,
  parseBaseMarketPairs, parseEvmMarketPairs, baseMarketUrl, initializeBaseMarketPreview, readEvmMarketResponse
} from "../../swap/base-market-preview.mjs";

const BASE_TOKEN = "0x" + "a".repeat(40);
const OTHER = "0x" + "b".repeat(40);
const POOL_A = "0x" + "c".repeat(40);
const POOL_B = "0x" + "d".repeat(40);
const pair = (opts = {}) => ({
  chainId:"base", pairAddress:POOL_A, dexId:"uniswap",
  baseToken:{ address:BASE_TOKEN, symbol:"TOKEN" },
  quoteToken:{ address:OTHER, symbol:"USDC" },
  priceUsd:"0.42", liquidity:{ usd:290000 }, volume:{ h24:12000 },
  priceChange:{ h24:"1.2" }, ...opts
});

test("only canonical 20-byte Base ERC-20 contracts may construct provider URLs", () => {
  assert.equal(BASE_CHAIN_ID,8453);
  assert.equal(canonicalBaseAddress(BASE_TOKEN.toUpperCase().replace("0X","0x")),BASE_TOKEN);
  assert.equal(baseMarketUrl(BASE_TOKEN),BASE_MARKET_ENDPOINT+BASE_TOKEN);
  for(const bad of ["ETH","USDC","So11111111111111111111111111111111111111112",
    "0x"+"a".repeat(39),"0x"+"a".repeat(41),"0x"+"x".repeat(40),
    BASE_TOKEN+"?router=true","https://evil.example",{},null]) {
    assert.equal(canonicalBaseAddress(bad),null,String(bad));
    assert.equal(baseMarketUrl(bad),null);
  }
});
test("Base pools must match exact contract, chain and a valid pool address", () => {
  const payload={ pairs:[
    pair({chainId:"ethereum"}),
    pair({chainId:"solana"}),
    pair({pairAddress:"SOLANA"}),
    pair({pairAddress:POOL_B,baseToken:{address:OTHER,symbol:"FAKE"},quoteToken:{address:"0x"+"1".repeat(40),symbol:"FAKE"}}),
    pair({liquidity:{usd:0}}),
    pair({liquidity:{usd:null}}),
    pair({liquidity:{usd:"NaN"}}),
    pair()
  ]};
  const result=parseBaseMarketPairs(payload,BASE_TOKEN);
  assert.equal(result.length,1);
  assert.equal(result[0].pairAddress,POOL_A);
  assert.equal(result[0].priceUsd,0.42);
  assert.equal(result[0].liquidityUsd,290000);
  assert.equal(result[0].volume24hUsd,12000);
  assert.equal(result[0].change24h,1.2);
  assert.deepEqual(parseBaseMarketPairs({pairs:[pair()]},OTHER).map(x=>x.priceUsd),[null]);
  assert.deepEqual(parseBaseMarketPairs({pairs:[]},BASE_TOKEN),[]);
  assert.deepEqual(parseBaseMarketPairs({},BASE_TOKEN),[]);
});
test("quote-side token never borrows the other token USD price or 24h change", () => {
  const q=pair({baseToken:{address:OTHER,symbol:"OTHER"},quoteToken:{address:BASE_TOKEN,symbol:"ME"},
    priceUsd:"9999",priceChange:{h24:999},liquidity:{usd:150}});
  const result=parseBaseMarketPairs({pairs:[q]},BASE_TOKEN);
  assert.equal(result.length,1);
  assert.equal(result[0].symbol,"ME");
  assert.equal(result[0].priceUsd,null);
  assert.equal(result[0].change24h,null);
  assert.equal(result[0].priceAvailable,false);
});
test("Base pool results are deterministic, bounded, sorted and de-duplicated", () => {
  const pairs=Array.from({length:14},(_,i)=>pair({
    pairAddress:"0x"+i.toString(16).padStart(40,"0"),
    liquidity:{usd:i+1}
  }));
  pairs.push(pair({pairAddress:"0x"+(13).toString(16).padStart(40,"0"),liquidity:{usd:2}}));
  const result=parseBaseMarketPairs({pairs},BASE_TOKEN);
  assert.equal(result.length,8);
  assert.equal(result[0].liquidityUsd,14);
  assert.equal(result.at(-1).liquidityUsd,7);
  assert.equal(new Set(result.map(x=>x.pairAddress)).size,result.length);
});
test("EVM discovery withholds contradictory pool IDs before token and liquidity filtering",()=>{
  for(const [chainId,chain] of [[8453,"base"],[1,"ethereum"],[56,"bsc"]]){
    const good=pair({chainId:chain});
    const alternative=pair({chainId:chain,pairAddress:POOL_B});
    const uppercase=POOL_A.toUpperCase().replace("0X","0x");
    for(const conflict of [
      {...good,pairAddress:uppercase,baseToken:good.quoteToken,quoteToken:good.baseToken},
      {...good,quoteToken:null},
      {...good,baseToken:{address:OTHER},quoteToken:{address:"0x"+"1".repeat(40)},liquidity:{usd:0}},
      {...good,quoteToken:{address:"0x"+"0".repeat(40)}},
      {...good,quoteToken:{address:"0x"+"e".repeat(40)}}
    ]){
      for(const rows of [[good,conflict,alternative],[conflict,good,alternative]]){
        assert.deepEqual(parseEvmMarketPairs({pairs:rows},BASE_TOKEN,chainId).map(x=>x.pairAddress),[POOL_B]);
      }
    }
    const consistent={...good,pairAddress:uppercase,liquidity:{usd:300000}};
    assert.equal(parseEvmMarketPairs({pairs:[good,consistent]},BASE_TOKEN,chainId)[0].liquidityUsd,300000);
    assert.equal(parseEvmMarketPairs({pairs:[good,{...good,chainId:"solana",quoteToken:null}]},BASE_TOKEN,chainId).length,1);
  }
});
class El {
  constructor() { this.events=new Map();this.children=[];this.hidden=true;this.value="";this.dataset={};this.textContent=""; }
  get childElementCount(){return this.children.length;}
  addEventListener(type,handler){this.events.set(type,handler);}
  emit(type){return this.events.get(type)?.({preventDefault(){}});}
  replaceChildren(...nodes){this.children=nodes;}
  appendChild(node){this.children.push(node);return node;}
}
function fixture(fetchImpl, { network = "solana", search = "" } = {}) {
  const ids=Object.fromEntries(["baseMarketPanel","baseMarketForm","baseMarketContract",
    "baseMarketStatus","baseMarketResults","chainBase","chainSolana"].map(k=>[k,new El()]));
  const events=new Map();
  const doc={ documentElement:{dataset:{climboriaSwapNetwork:network}},getElementById(id){return ids[id]},createElement(){return new El()},addEventListener(name,fn){events.set(name,fn)} };
  const scope={ fetch:fetchImpl, setTimeout,clearTimeout,location:{search},addEventListener(){} };
  const controller=initializeBaseMarketPreview({doc,scope,fetchImpl});
  return {ids,doc,controller,events};
}
test("Base explorer never contacts provider on Solana or malformed input", async()=>{
  let requests=0;
  const {ids,doc,controller}=fixture(async()=>{requests++;throw Error("should not contact");});
  assert.equal(controller.ready,true);
  assert.equal(ids.baseMarketPanel.hidden,true);
  ids.baseMarketContract.value=BASE_TOKEN;
  await ids.baseMarketForm.emit("submit");
  assert.equal(requests,0);
  doc.documentElement.dataset.climboriaSwapNetwork="base";
  ids.chainBase.emit("click");
  assert.equal(ids.baseMarketPanel.hidden,false);
  ids.baseMarketContract.value="USDC";
  await ids.baseMarketForm.emit("submit");
  assert.equal(requests,0);
  assert.match(ids.baseMarketStatus.textContent,/exact 0x-prefixed/);
  doc.documentElement.dataset.climboriaSwapNetwork="solana";
  ids.chainSolana.emit("click");
  assert.equal(ids.baseMarketPanel.hidden,true);
});
test("Base explorer renders real matching pool data safely without signing or quoting",async()=>{
  const urls=[];
  const {ids,doc}=fixture(async(url,options)=>{
    urls.push({url,method:options.method,cache:options.cache});
    return new Response(JSON.stringify({pairs:[pair({dexId:"<img src=x onerror=alert(1)>"})]}),{headers:{"content-type":"application/json"}});
  });
  doc.documentElement.dataset.climboriaSwapNetwork="base";
  ids.chainBase.emit("click");
  ids.baseMarketContract.value=BASE_TOKEN;
  await ids.baseMarketForm.emit("submit");
  assert.deepEqual(urls,[{url:BASE_MARKET_ENDPOINT+BASE_TOKEN,method:"GET",cache:"no-store"}]);
  assert.equal(ids.baseMarketResults.children.length,3);
  const card=ids.baseMarketResults.children[1];
  assert.equal(card.children[0].textContent,"TOKEN / USDC · <img src=x onerror=alert(1)>");
  assert.equal(card.children[2].textContent.includes("$0.42"),true);
  assert.equal(card.children[3].href,"https://dexscreener.com/base/"+POOL_A);
  assert.match(ids.baseMarketStatus.textContent,/NOT executable quotes/);
});
test("switching away from Base rejects stale response without rendering old data",async()=>{
  let resume;
  const {ids,doc}=fixture(async() => {
    await new Promise(r=>{resume=r});
    return new Response(JSON.stringify({pairs:[pair()]}),{headers:{"content-type":"application/json"}});
  });
  doc.documentElement.dataset.climboriaSwapNetwork="base";ids.chainBase.emit("click");
  ids.baseMarketContract.value=BASE_TOKEN;const lookup=ids.baseMarketForm.emit("submit");
  doc.documentElement.dataset.climboriaSwapNetwork="solana";ids.chainSolana.emit("click");
  resume();
  await lookup;
  assert.equal(ids.baseMarketResults.children.length,0);
  assert.equal(ids.baseMarketPanel.hidden,true);
});
test("Swap view never represents Base liquidity data as a signable price quote",()=>{
  const html=readFileSync(new URL("../../swap/index.html",import.meta.url),"utf8");
  assert.match(html,/id="baseMarketPanel" hidden/);
  assert.match(html,/src="\/swap\/base-market-preview\.mjs\?v=7"/);
  assert.match(html,/Market data only · Base chain 8453/);
  assert.match(html,/Gas, allowances, wallet signing and Base trading remain unavailable/);
  assert.ok(html.includes("if(selectedChain==='solana'){u.searchParams.delete('contract');u.searchParams.delete('pool');u.searchParams.set('from'"));
  assert.match(html,/u\.searchParams\.delete\('from'\);u\.searchParams\.delete\('to'\)/);
  assert.match(html,/walletButton\.disabled=isBase/);
  assert.match(html,/if\(selectedChain!=='solana'\)\{/);
  assert.match(html,/\$\('getQuote'\)\.disabled=isBase/);
  assert.match(html,/\$\('prepareSwap'\)\.disabled=isBase/);
  assert.match(html,/\$\('searchFrom'\)\.disabled=isBase/);
  assert.match(html,/data-climboria-managed-swap-network/);
});

test("exact Base DEX deep link prefills only a contract and never automatically fetches or trades", () => {
  let calls=0;
  const reader=async()=>{calls++;throw Error("No user consent");};
  const valid=fixture(reader,{network:"base",search:"?chain=base&contract="+BASE_TOKEN});
  assert.equal(valid.ids.baseMarketPanel.hidden,false);
  assert.equal(valid.ids.baseMarketContract.value,BASE_TOKEN);
  assert.match(valid.ids.baseMarketStatus.textContent,/prefilled from the DEX link/);
  assert.equal(calls,0,"Prefill must not request external data without explicit user click");
  for(const options of [
    {network:"base",search:"?chain=solana&contract="+BASE_TOKEN},
    {network:"solana",search:"?chain=base&contract="+BASE_TOKEN},
    {network:"base",search:"?chain=base&contract=https%3A%2F%2Fevil.example"},
    {network:"base",search:"?chain=base&contract=USDC"}
  ]) {
    const bad=fixture(reader,options);
    assert.equal(bad.ids.baseMarketContract.value,"");
  }
  assert.equal(calls,0);
});
test("DEX Base lists expose only exact-contract in-site inspect navigation", () => {
  const dex=readFileSync(new URL("../../dex/index.html",import.meta.url),"utf8");
  const swap=readFileSync(new URL("../../swap/index.html",import.meta.url),"utf8");
  const css=readFileSync(new URL("../../dex/base-market-crosslink.css",import.meta.url),"utf8");
  assert.ok(dex.includes("function baseSwapInspectUrl(contract,pool)"));
  assert.ok(dex.includes("/^0x[0-9a-fA-F]{40}$/.test(value)"));
  assert.ok(dex.includes("'/swap/?chain=base&contract='"));
  assert.ok(dex.includes('class="base-cross-swap-link"'));
  assert.ok(dex.includes('class="base-market-card-stack"'));
  assert.ok(dex.includes('href="/dex/base-market-crosslink.css?v=1"'));
  assert.ok(css.includes(".base-market-card-stack"));
  assert.ok(swap.includes("u.searchParams.delete('contract')"));
  assert.ok(swap.includes("$('getQuote').disabled=isBase"));
});

test("Base DEX rejects malformed pool identities and renders unavailable metrics without fake zero", async () => {
  const { runInNewContext } = await import("node:vm");
  const html=readFileSync(new URL("../../dex/index.html",import.meta.url),"utf8");
  const numberSource=html.slice(html.indexOf("const reportedPoolNumber="),html.indexOf("const esc=s=>"));
  const baseSource=html.slice(html.indexOf("function validBaseMarketPair("),html.indexOf("async function load(){"));
  const nodes=Object.fromEntries(["baseSearch","baseSort","baseCoverage","baseRows","baseMobileCards","mobileBaseMore"].map(id=>[id,{value:"",innerHTML:"",textContent:""}]));
  const valid=pair({priceUsd:" ",volume:{h24:false},liquidity:{usd:-1},priceChange:{h24:" "}});
  const second=pair({pairAddress:POOL_B,priceChange:{h24:0},volume:{h24:0}});
  second.baseToken={...second.baseToken,symbol:42,name:{unexpected:true}};
  second.quoteToken={...second.quoteToken,symbol:["FAKE"]};
  second.dexId={unexpected:true};
  let fail=false,malformedResponse=false,queryResponses=null;
  const ctx={nodes,window:{matchMedia:()=>({matches:false})},get:async path=>{
    if(queryResponses){const q=new URL(path,"https://example.invalid").searchParams.get("q");const response=queryResponses[q];if(response instanceof Error)throw response;return {pairs:response||[]};}
    if(fail)throw Error("offline");
    if(malformedResponse)return {pairs:{unexpected:true}};
    return {pairs:[valid,{...valid,pairAddress:"0x"+ "C".repeat(40)},second,pair({chainId:"ethereum"}),pair({pairAddress:"bad"}),pair({pairAddress:"0x"+"7".repeat(40),quoteToken:{address:"USDC"}}),pair({pairAddress:"0x"+"8".repeat(40),baseToken:{address:"invalid"}})]};
  }};
  runInNewContext(`
    let basePairs=[],baseBusy=false,baseLoadError=null,basePartialFailures=0,baseMode="trending",baseMarketLimit=12;
    const $=id=>nodes[id];
    const esc=s=>String(s??"");
    const price=n=>Number.isFinite(n)?"$"+n:"—";
    const fmt=price;
    const pairAge=n=>String(n);
    `+numberSource+baseSource+`
    globalThis.api={loadBaseMarkets,renderBaseMarkets,validBaseMarketPair,baseMetric,compareBaseMetric,matchesBaseMarketSearch,shouldAutoRefreshBase,baseObservationLabel,count:()=>basePairs.length,setRows:rows=>{basePairs=rows},setMode:mode=>{baseMode=mode}};
  `,ctx);
  const api=ctx.api;
  assert.equal(api.validBaseMarketPair(valid),true);
  assert.equal(api.validBaseMarketPair(pair({pairAddress:"bad"})),false);
  assert.equal(api.validBaseMarketPair(pair({chainId:"ethereum"})),false);
  for(const k of ["price","change","volume","liquidity","age"]) assert.ok(Number.isNaN(api.baseMetric(valid,k)),k);
  assert.equal(api.baseMetric(second,"change"),0);
  assert.equal(api.baseMetric(second,"volume"),0);
  assert.equal(api.compareBaseMetric("volume",-1)(valid,valid),0);
  assert.equal(api.compareBaseMetric("volume",1)(valid,second),1);
  await api.loadBaseMarkets();
  assert.equal(api.count(),2,"reject invalid addresses and deduplicate casing");
  assert.ok(nodes.baseRows.innerHTML.includes("https://dexscreener.com/base/"+POOL_A));
  assert.ok(nodes.baseMobileCards.innerHTML.includes("https://dexscreener.com/base/"+POOL_A));
  assert.ok(nodes.baseRows.innerHTML.includes("N/A"));
  assert.ok(nodes.baseMobileCards.innerHTML.includes("24h Vol — · Liq —"));
  assert.ok(nodes.baseRows.innerHTML.includes("0.00%"));
  assert.ok(nodes.baseRows.innerHTML.includes("TOKEN / —"));
  assert.ok(nodes.baseMobileCards.innerHTML.includes("TOKEN / —"));
  assert.ok(nodes.baseMobileCards.innerHTML.includes("Unknown token"));
  assert.ok(!nodes.baseMobileCards.innerHTML.includes("[object Object]"));
  malformedResponse=true;
  await api.loadBaseMarkets();
  assert.equal(api.count(),2,"malformed response must not wipe last successful data");
  assert.match(nodes.baseCoverage.textContent,/Base refresh failed; showing last successful provider data/);
  malformedResponse=false;
  fail=true;
  await api.loadBaseMarkets();
  api.renderBaseMarkets();
  assert.match(nodes.baseCoverage.textContent,/Refresh failed/);
  // No self-pairs, zero addresses or native pseudo-contracts in ERC-20 discovery.
  for(const invalid of [
    pair({quoteToken:{address:BASE_TOKEN.toUpperCase().replace("0X","0x")}}),
    pair({pairAddress:"0x"+"0".repeat(40)}),
    pair({baseToken:{address:"0x"+"e".repeat(40)}})
  ])assert.equal(api.validBaseMarketPair(invalid),false);
  const up=pair({pairAddress:POOL_A,priceChange:{h24:3}}),
    down=pair({pairAddress:POOL_B,priceChange:{h24:-2}}),
    flat=pair({pairAddress:"0x"+"5".repeat(40),priceChange:{h24:0}}),
    unknown=pair({pairAddress:"0x"+"6".repeat(40),priceChange:{h24:null}});
  assert.equal(api.matchesBaseMarketSearch(up,BASE_TOKEN),true);
  assert.equal(api.matchesBaseMarketSearch(up,POOL_A),true);
  assert.equal(api.matchesBaseMarketSearch(up,OTHER),false,"quote-side contract must not borrow base-token metrics");
  assert.equal(api.matchesBaseMarketSearch(up,"token"),true);
  api.setRows([up,down,flat,unknown]);nodes.baseSearch.value="";nodes.baseSort.value="mode";
  api.setMode("gainers");api.renderBaseMarkets();
  for(const target of [nodes.baseRows,nodes.baseMobileCards]){
    assert.ok(target.innerHTML.includes(POOL_A));for(const p of [down,flat,unknown])assert.ok(!target.innerHTML.includes(p.pairAddress));
  }
  api.setMode("losers");api.renderBaseMarkets();
  for(const target of [nodes.baseRows,nodes.baseMobileCards]){
    assert.ok(target.innerHTML.includes(POOL_B));for(const p of [up,flat,unknown])assert.ok(!target.innerHTML.includes(p.pairAddress));
  }
  api.setMode("trending");nodes.baseSort.value="gainers";api.renderBaseMarkets();
  assert.ok(nodes.baseRows.innerHTML.includes(POOL_A));assert.ok(!nodes.baseRows.innerHTML.includes(POOL_B));
  nodes.baseSort.value="losers";api.renderBaseMarkets();
  assert.ok(nodes.baseRows.innerHTML.includes(POOL_B));assert.ok(!nodes.baseRows.innerHTML.includes(POOL_A));
  nodes.baseSort.value="mode";nodes.baseSearch.value=POOL_B;api.renderBaseMarkets();
  assert.ok(nodes.baseRows.innerHTML.includes(POOL_B));assert.ok(!nodes.baseRows.innerHTML.includes(POOL_A));
  // Automatic polling is limited to visible Base workspaces and spaced attempts.
  const due=api.shouldAutoRefreshBase;
  assert.equal(due(0,null,true,true,false,false),true);
  assert.equal(due(60000,0,true,false,false,false),true);
  assert.equal(due(59999,0,true,false,false,false),false);
  assert.equal(due(60000,0,false,false,false,false),false);
  assert.equal(due(60000,0,true,true,true,false),false);
  assert.equal(due(60000,0,true,false,true,false),true);
  assert.equal(due(60000,0,true,false,false,true),false);
  assert.equal(due(0,60000,true,true,false,false),false);
  // Rebuild the cache with two disjoint successful queries, then fail one.
  nodes.baseSearch.value="";nodes.baseSort.value="mode";api.setMode("trending");
  queryResponses={WETH:[up],USDC:[down]};await api.loadBaseMarkets();assert.equal(api.count(),2);
  const original=api.baseObservationLabel(up);assert.match(original,/DexScreener · Retrieved · .*provider update time unknown/);
  queryResponses={WETH:Error("unavailable"),USDC:[{...down,priceUsd:"2.75"}]};
  await api.loadBaseMarkets();assert.equal(api.count(),2);
  assert.match(nodes.baseCoverage.textContent,/retained data.*stale/i);
  assert.match(nodes.baseMobileCards.innerHTML,/Retained results may be stale/);
  assert.equal(api.baseObservationLabel(up),original.replace("Retrieved","Retained observation"));
  assert.match(api.baseObservationLabel(down),/DexScreener · Retrieved/);
  for(const target of [nodes.baseRows,nodes.baseMobileCards]){assert.ok(target.innerHTML.includes("Retained observation"));assert.ok(target.innerHTML.includes("provider update time unknown"));}
  assert.ok(nodes.baseRows.innerHTML.includes(POOL_A));assert.ok(nodes.baseRows.innerHTML.includes(POOL_B));
  // Fresh duplicate takes precedence over a failed query's stale copy.
  queryResponses={WETH:Error("unavailable"),USDC:[{...up,priceUsd:"3.75"}]};
  await api.loadBaseMarkets();assert.equal(api.count(),1);assert.ok(nodes.baseRows.innerHTML.includes("$3.75"));
  assert.match(api.baseObservationLabel(up),/DexScreener · Retrieved/);
  assert.ok(!nodes.baseRows.innerHTML.includes("Retained observation"));
  // A conflicting retained observation must not silently become a new
  // token identity just because another query has a fresher timestamp.
  const reversed={...up,baseToken:up.quoteToken,quoteToken:up.baseToken,pairAddress:POOL_A.toUpperCase().replace("0X","0x")};
  queryResponses={WETH:Error("unavailable"),USDC:[reversed,down]};
  await api.loadBaseMarkets();assert.equal(api.count(),1);
  for(const target of [nodes.baseRows,nodes.baseMobileCards]){
    assert.ok(!target.innerHTML.includes(POOL_A));assert.ok(target.innerHTML.includes(POOL_B));
  }
  assert.match(nodes.baseCoverage.textContent,/identities withheld/);
  assert.match(nodes.baseMobileCards.innerHTML,/identities withheld/);
  // A successful replacement of both query datasets resolves the conflict.
  queryResponses={WETH:[up],USDC:[{...up,priceUsd:"4.25"},down]};
  await api.loadBaseMarkets();assert.equal(api.count(),2);
  assert.ok(!nodes.baseCoverage.textContent.includes("identities withheld"));
  // Conflicts within one response and malformed duplicates across queries
  // are withheld, not normalized into a plausible pool.
  queryResponses={WETH:[up,reversed],USDC:[down]};
  await api.loadBaseMarkets();assert.equal(api.count(),1);
  queryResponses={WETH:[up,down],USDC:[{...up,quoteToken:null}]};
  await api.loadBaseMarkets();assert.equal(api.count(),1);
  assert.ok(!nodes.baseRows.innerHTML.includes(POOL_A));
  queryResponses={WETH:[up,down],USDC:[]};
  await api.loadBaseMarkets();assert.equal(api.count(),2);
  assert.ok(!nodes.baseCoverage.textContent.includes("identities withheld"));
  // A genuine successful empty result clears its previous observations.
  queryResponses={WETH:[],USDC:[]};await api.loadBaseMarkets();assert.equal(api.count(),0);
  assert.match(nodes.baseRows.innerHTML,/No Base pairs match/);
  assert.ok(!/stale|failed/i.test(nodes.baseCoverage.textContent));
});

test("EVM market candidate enforces explicit numeric chain and isolates identical contract/pool addresses",()=>{
  const rows={pairs:[
    pair({chainId:"base",priceUsd:"0.42"}),
    pair({chainId:"ethereum",priceUsd:"2.50"}),
    pair({chainId:"bsc",priceUsd:"3.75"}),
    pair({chainId:"solana",priceUsd:"9000"}),
    pair({chainId:"bnb",priceUsd:"9000"})
  ]};
  for(const [chainId,expected] of [[8453,0.42],[1,2.5],[56,3.75]]){
    const result=parseEvmMarketPairs(rows,BASE_TOKEN,chainId);
    assert.equal(result.length,1);
    assert.equal(result[0].priceUsd,expected);
  }
  assert.deepEqual(parseBaseMarketPairs(rows,BASE_TOKEN),parseEvmMarketPairs(rows,BASE_TOKEN,8453));
  for(const chain of [undefined,null,0,137,84532,"1","56","base",true,{},NaN]){
    assert.deepEqual(parseEvmMarketPairs(rows,BASE_TOKEN,chain),[]);
  }
});
test("Ethereum and BNB candidates reject invalid counterpart identity and quote-side metric borrowing",()=>{
  for(const [chainId,provider] of [[1,"ethereum"],[56,"bsc"]]){
    const q=pair({chainId:provider,baseToken:{address:OTHER,symbol:"OTHER"},quoteToken:{address:BASE_TOKEN,symbol:"ME"}});
    const data={pairs:[q,
      pair({chainId:provider,pairAddress:POOL_B,quoteToken:{address:"USDC"},liquidity:{usd:999999}}),
      pair({chainId:provider,pairAddress:"0x"+"1".repeat(40),baseToken:{address:BASE_TOKEN},quoteToken:{address:BASE_TOKEN},liquidity:{usd:999999}}),
      pair({chainId:provider,pairAddress:"invalid"}),
      pair({chainId:provider,pairAddress:"0x"+"2".repeat(40),liquidity:{usd:0}})
    ]};
    const result=parseEvmMarketPairs(data,BASE_TOKEN,chainId);
    assert.equal(result.length,1);
    assert.equal(result[0].symbol,"ME");
    assert.equal(result[0].priceUsd,null);
    assert.equal(result[0].change24h,null);
  }
});

test("secondary EVM research is explicit, chain-isolated and never requests wallet or quote operations",async()=>{
  const {initSecondaryEvmResearch}=await import("../../swap/secondary-evm-research.mjs");
  const ids=Object.fromEntries(["secondaryEvmResearch","secondaryEvmForm","secondaryEvmChain","secondaryEvmContract","secondaryEvmStatus","secondaryEvmResults"].map(k=>[k,new El()]));
  const events=new Map(),calls=[];
  const doc={documentElement:{dataset:{climboriaSwapNetwork:"base"}},getElementById:id=>ids[id],createElement:()=>new El(),addEventListener:(name,fn)=>events.set(name,fn)};
  const scope={setTimeout,clearTimeout,addEventListener(){}};
  const payload={pairs:[pair({chainId:"base",priceUsd:"99"}),pair({chainId:"ethereum",priceUsd:"2.5"}),pair({chainId:"bsc",priceUsd:"3.75"})]};
  let delayed=false,resume;
  const fetchImpl=async(url,options)=>{calls.push({url,method:options.method,redirect:options.redirect});if(delayed)await new Promise(r=>resume=r);return new Response(JSON.stringify(payload),{headers:{"content-type":"application/json"}})};
  ids.secondaryEvmChain.value="1";
  const controller=initSecondaryEvmResearch({doc,scope,fetchImpl});
  assert.equal(controller.ready,true);assert.equal(ids.secondaryEvmResearch.hidden,false);assert.equal(calls.length,0);
  ids.secondaryEvmContract.value="USDC";await ids.secondaryEvmForm.emit("submit");assert.equal(calls.length,0);
  ids.secondaryEvmContract.value=BASE_TOKEN;await ids.secondaryEvmForm.emit("submit");
  assert.deepEqual(calls,[{url:BASE_MARKET_ENDPOINT+BASE_TOKEN,method:"GET",redirect:"error"}]);
  let card=ids.secondaryEvmResults.children[0];assert.match(card.children[1].textContent,/Ethereum · Chain 1/);assert.match(card.children[2].textContent,/\$2\.50/);
  assert.equal(card.children[3].href,"https://dexscreener.com/ethereum/"+POOL_A);
  ids.secondaryEvmChain.value="56";ids.secondaryEvmChain.emit("change");
  assert.equal(ids.secondaryEvmContract.value,"");assert.equal(ids.secondaryEvmResults.children.length,0);
  ids.secondaryEvmContract.value=BASE_TOKEN;await ids.secondaryEvmForm.emit("submit");
  card=ids.secondaryEvmResults.children[0];assert.match(card.children[1].textContent,/BNB Chain · Chain 56/);assert.match(card.children[2].textContent,/\$3\.75/);
  assert.equal(card.children[3].href,"https://dexscreener.com/bsc/"+POOL_A);
  delayed=true;const pending=ids.secondaryEvmForm.emit("submit");
  doc.documentElement.dataset.climboriaSwapNetwork="solana";events.get("climboria:managed-provider-pair-change")();
  resume();await pending;
  assert.equal(ids.secondaryEvmResults.children.length,0);assert.equal(ids.secondaryEvmResearch.hidden,true);
  await ids.secondaryEvmForm.emit("submit");assert.equal(calls.length,3);
  assert.equal(ids.secondaryEvmResearch.open,false);
});
test("secondary EVM research distinguishes unavailable provider data from empty exact-chain results",async()=>{
  const {initSecondaryEvmResearch}=await import("../../swap/secondary-evm-research.mjs");
  const ids=Object.fromEntries(["secondaryEvmResearch","secondaryEvmForm","secondaryEvmChain","secondaryEvmContract","secondaryEvmStatus","secondaryEvmResults"].map(k=>[k,new El()]));
  const doc={documentElement:{dataset:{climboriaSwapNetwork:"base"}},getElementById:id=>ids[id],createElement:()=>new El()};
  const scope={setTimeout,clearTimeout};
  let next=()=>new Response("{}",{status:503,headers:{"content-type":"application/json"}});
  ids.secondaryEvmChain.value="1";
  initSecondaryEvmResearch({doc,scope,fetchImpl:async()=>next()});
  ids.secondaryEvmContract.value=BASE_TOKEN;
  for(const response of [
    ()=>new Response("{}",{status:503,headers:{"content-type":"application/json"}}),
    ()=>new Response("<html>error</html>",{headers:{"content-type":"text/html"}}),
    ()=>new Response(JSON.stringify({pairs:null}),{headers:{"content-type":"application/json"}}),
    ()=>new Response(" ".repeat(450001),{headers:{"content-type":"application/json"}})
  ]){
    next=response;await ids.secondaryEvmForm.emit("submit");
    assert.equal(ids.secondaryEvmResults.children.length,0);
    assert.match(ids.secondaryEvmStatus.textContent,/market data unavailable/);
  }
  next=()=>new Response(JSON.stringify({pairs:[pair({chainId:"bsc"})]}),{headers:{"content-type":"application/json"}});
  await ids.secondaryEvmForm.emit("submit");
  assert.equal(ids.secondaryEvmResults.children.length,0);
  assert.match(ids.secondaryEvmStatus.textContent,/No matching liquid pools on Ethereum/);
});


test("market reader rejects malformed content, UTF-8, byte bounds and invalid schema; empty is distinct",async()=>{
 const headers={"content-type":"application/json"};
 for(const response of [
  new Response("{}",{headers}),
  new Response('{"pairs":null}',{headers}),
  new Response("{}",{headers:{"content-type":"text/html"}}),
  new Response('{"pairs":[]}',{headers:{...headers,"content-length":"450001"}}),
  new Response('{"pairs":[]}',{headers:{...headers,"content-length":"NaN"}}),
  new Response(new Uint8Array([255]),{headers}),
  new Response(" ".repeat(450001),{headers}),
  new Response("{}",{status:503,headers})
 ])await assert.rejects(readEvmMarketResponse(response));
 assert.deepEqual(await readEvmMarketResponse(new Response('{"pairs":[]}',{headers})),{pairs:[]});
});
test("editing Base contract invalidates rendered cards and fences a pending lookup even when address restored",async()=>{
 let resume,signal,calls=0;
 const {ids}=fixture(async(url,opts)=>{
  calls++;assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");signal=opts.signal;
  if(calls===2)await new Promise(r=>resume=r);
  return new Response(JSON.stringify({pairs:[pair()]}),{headers:{"content-type":"application/json"}});
 },{network:"base"});
 ids.baseMarketContract.value=BASE_TOKEN;await ids.baseMarketForm.emit("submit");
 assert.equal(ids.baseMarketResults.children.length,3);
 ids.baseMarketContract.value=OTHER;ids.baseMarketContract.emit("input");
 assert.equal(ids.baseMarketResults.children.length,0);
 ids.baseMarketContract.value=BASE_TOKEN;const pending=ids.baseMarketForm.emit("submit");
 ids.baseMarketContract.value=OTHER;ids.baseMarketContract.emit("input");
 ids.baseMarketContract.value=BASE_TOKEN;ids.baseMarketContract.emit("input");
 assert.equal(signal.aborted,true);resume();await pending;
 assert.equal(ids.baseMarketResults.children.length,0);assert.match(ids.baseMarketStatus.textContent,/Contract changed/);
 assert.equal(calls,2);
});
test("programmatic network transitions clear Base lookup and reject late results without new requests",async()=>{
 let resume,signal,calls=0;
 const {ids,doc,events}=fixture(async(url,opts)=>{calls++;signal=opts.signal;await new Promise(r=>resume=r);return new Response(JSON.stringify({pairs:[pair()]}),{headers:{"content-type":"application/json"}});},{network:"base"});
 ids.baseMarketContract.value=BASE_TOKEN;const pending=ids.baseMarketForm.emit("submit");
 doc.documentElement.dataset.climboriaSwapNetwork="solana";events.get("climboria:managed-provider-pair-change")();
 assert.equal(signal.aborted,true);assert.equal(ids.baseMarketContract.value,"");
 doc.documentElement.dataset.climboriaSwapNetwork="base";events.get("climboria:managed-provider-pair-change")();
 resume();await pending;
 assert.equal(ids.baseMarketResults.children.length,0);assert.equal(calls,1);
});
test("Base invalid provider schema is unavailable, not a false empty result",async()=>{
 let body={pairs:null};
 const {ids}=fixture(async()=>new Response(JSON.stringify(body),{headers:{"content-type":"application/json"}}),{network:"base"});
 ids.baseMarketContract.value=BASE_TOKEN;await ids.baseMarketForm.emit("submit");assert.match(ids.baseMarketStatus.textContent,/lookup unavailable/);
 body={pairs:[]};await ids.baseMarketForm.emit("submit");assert.match(ids.baseMarketStatus.textContent,/No Base pools/);
});
test("versioned discovery import and entry script have identical browser module identity",()=>{
 const html=readFileSync(new URL("../../swap/index.html",import.meta.url),"utf8");
 const secondary=readFileSync(new URL("../../swap/secondary-evm-research.mjs",import.meta.url),"utf8");
 assert.equal((html.match(/src="\/swap\/base-market-preview\.mjs\?v=7"/g)||[]).length,1);
 assert.match(secondary,/from "\.\/base-market-preview\.mjs\?v=7"/);
 assert.match(html,/src="\/swap\/secondary-evm-research\.mjs\?v=9"/);
});


test("Base automatic polling uses visibility-aware scheduler and explicit refresh remains available",()=>{
 const html=readFileSync(new URL("../../dex/index.html",import.meta.url),"utf8");
 assert.ok(html.includes("setInterval(refreshBaseIfDue,60000)"));
 assert.ok(!html.includes("setInterval(loadBaseMarkets,60000)"));
 assert.ok(html.includes("document.addEventListener('visibilitychange',refreshBaseIfDue)"));
 assert.ok(html.includes("window.addEventListener('pageshow',refreshBaseIfDue)"));
 assert.ok(html.includes("if(view==='base')refreshBaseIfDue()"));
 assert.ok(html.includes("$('refreshBase').addEventListener('click',loadBaseMarkets)"));
});


test("Base watchlist exact chain identity, bounded storage and legacy isolation",async()=>{
 const {canonicalWatchContract,normalizeBaseWatchlist,baseWatchLink,initBaseWatchlist,BASE_WATCHLIST_KEY}=await import("../../dex/base-watchlist.mjs");
 const address="0x"+"a".repeat(40),other="0x"+"b".repeat(40),legacy="climboria:dex:watchlist:v1";
 const data=new Map([[legacy,JSON.stringify(["So11111111111111111111111111111111111111112"])]]);
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 const make=()=>({children:[],value:"",textContent:"",events:{},appendChild(x){this.children.push(x)},replaceChildren(){this.children=[]},setAttribute(){},addEventListener(k,fn){this.events[k]=fn}});
 const fixture=()=>{const ids=Object.fromEntries(["baseWatchForm","baseWatchContract","baseWatchItems","baseWatchStatus"].map(id=>[id,make()]));const handlers={};const doc={getElementById:id=>ids[id],createElement:make,addEventListener:(name,fn)=>handlers[name]=fn};const scope={addEventListener:(name,fn)=>handlers[name]=fn};return {ids,handlers,controller:initBaseWatchlist({doc,scope,storage})}};
 assert.equal(canonicalWatchContract("0X"+"A".repeat(40)),address);
 for(const invalid of ["SOL","https://example.com","0x"+"0".repeat(40),"0x"+"e".repeat(40),{},null])assert.equal(canonicalWatchContract(invalid),null);
 assert.deepEqual(normalizeBaseWatchlist([address,address.toUpperCase(),other,null]),[address,other]);
 assert.equal(normalizeBaseWatchlist(Array.from({length:110},(_,i)=>"0x"+(i+1).toString(16).padStart(40,"0"))).length,100);
 assert.equal(baseWatchLink(address),"/swap/?chain=base&contract="+address);
 assert.equal(baseWatchLink("SOL"),null);
 const a=fixture(),z=fixture();assert.equal(a.controller.ready,true);
 const submit=value=>{a.ids.baseWatchContract.value=value;a.ids.baseWatchForm.events.submit({preventDefault(){}})};
 submit("bad");assert.equal(data.has(BASE_WATCHLIST_KEY),false);
 submit(address);submit(address.toUpperCase());assert.deepEqual(JSON.parse(data.get(BASE_WATCHLIST_KEY)),[address]);
 const clickSave=value=>a.handlers.click({target:{closest:selector=>selector==="button[data-save-base-contract]"?{dataset:{saveBaseContract:value}}:null},preventDefault(){}});
 clickSave("invalid");assert.deepEqual(JSON.parse(data.get(BASE_WATCHLIST_KEY)),[address]);
 clickSave(other);clickSave(other.toUpperCase());assert.deepEqual(JSON.parse(data.get(BASE_WATCHLIST_KEY)),[other,address]);
 z.handlers.storage({key:BASE_WATCHLIST_KEY});assert.equal(z.ids.baseWatchItems.children.length,2);
 assert.equal(z.ids.baseWatchItems.children[0].children[0].href,baseWatchLink(other));
 a.ids.baseWatchItems.children[0].children[1].events.click();assert.deepEqual(JSON.parse(data.get(BASE_WATCHLIST_KEY)),[address]);
 assert.deepEqual(JSON.parse(data.get(legacy)),["So11111111111111111111111111111111111111112"]);
 data.set(BASE_WATCHLIST_KEY,"{broken");a.controller.render();assert.match(a.ids.baseWatchStatus.textContent,/storage unavailable/);
 for(const file of ["../../dex/index.html","../../swap/index.html"]){const html=readFileSync(new URL(file,import.meta.url),"utf8");assert.equal((html.match(/id="baseWatchForm"/g)||[]).length,1);assert.ok(html.includes('src="/dex/base-watchlist.mjs?v=2"'));assert.ok(html.includes("Solana · Saved tokens"));assert.ok(html.includes("Base · Saved contracts"));}
});


test("direct market watchlist controls use exact Base identity and stay non-executable",()=>{
 const dex=readFileSync(new URL("../../dex/index.html",import.meta.url),"utf8");
 const swap=readFileSync(new URL("../../swap/base-market-preview.mjs",import.meta.url),"utf8");
 assert.equal((dex.match(/data-save-base-contract=/g)||[]).length,2);
 assert.ok(dex.includes("esc(p.baseToken.address.toLowerCase())"));assert.ok(dex.includes("esc(address.toLowerCase())"));
 assert.ok(swap.includes("save.dataset.saveBaseContract = contract"));assert.ok(swap.includes('save.type = "button"'));
});

// Execute shared Solana regression cases in the existing market safety workflow.
import "../../dex/solana-watchlist.test.cjs";

test("secondary research bookmarks isolate identical addresses by chain and preserve storage",async()=>{
 const {researchIdentity,researchLink,readResearch,changeResearch,RESEARCH_KEY}=await import("../../dex/research-watchlist.mjs");
 const address="0x"+"a".repeat(40),data=new Map([["climboria:dex:watchlist:v1","legacy"],["climboria:dex:watchlist:base:v1","base"]]);
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};
 assert.equal(researchIdentity("8453",address),null);assert.equal(researchIdentity("1","bad"),null);
 changeResearch(storage,"1",address);changeResearch(storage,"56",address);changeResearch(storage,"1",address.toUpperCase());
 assert.equal(readResearch(storage).rows.length,2);
 assert.equal(researchLink("56",address),"/swap/?chain=base&research=56&researchContract="+address);
 changeResearch(storage,"1",address,true);assert.deepEqual(readResearch(storage).rows,[{chain:"56",contract:address}]);
 assert.equal(data.get("climboria:dex:watchlist:v1"),"legacy");assert.equal(data.get("climboria:dex:watchlist:base:v1"),"base");
 data.set(RESEARCH_KEY,"{broken");assert.throws(()=>changeResearch(storage,"1",address));assert.equal(data.get(RESEARCH_KEY),"{broken");
 for(const file of ["../../dex/index.html","../../swap/index.html"]){const html=readFileSync(new URL(file,import.meta.url),"utf8");assert.ok(html.includes('/dex/research-watchlist.mjs?v=1'));assert.equal((html.match(/id="researchWatchForm"/g)||[]).length,1);}
});

test("research bookmark entry prefills only validated contracts and never auto-fetches",async()=>{
 const {initSecondaryEvmResearch}=await import("../../swap/secondary-evm-research.mjs");
 for(const [network,search,expected,opened] of [
 ["base","?chain=base&research=56&researchContract="+BASE_TOKEN,BASE_TOKEN,true],
 ["base","?chain=base&research=1&researchContract=bad","",true],
 ["base","?chain=base&research=8453&researchContract="+BASE_TOKEN,"",false],
 ["solana","?chain=base&research=56&researchContract="+BASE_TOKEN,"",false]]){
 const ids=Object.fromEntries(["secondaryEvmResearch","secondaryEvmForm","secondaryEvmChain","secondaryEvmContract","secondaryEvmStatus","secondaryEvmResults"].map(k=>[k,new El()]));
 ids.secondaryEvmContract.value="";ids.secondaryEvmResearch.open=false;
 const doc={documentElement:{dataset:{climboriaSwapNetwork:network}},getElementById:id=>ids[id],createElement:()=>new El(),addEventListener(){}};
 const scope={setTimeout,clearTimeout,location:{search},addEventListener(){}};
 let calls=0;initSecondaryEvmResearch({doc,scope,fetchImpl:async()=>{calls++;throw Error("Unexpected automatic fetch")}});
 assert.equal(calls,0);assert.equal(ids.secondaryEvmContract.value,expected);assert.equal(ids.secondaryEvmResearch.open,opened);
 assert.equal(doc.documentElement.dataset.climboriaSwapNetwork,network);
 if(expected)assert.equal(ids.secondaryEvmChain.value,"56");
 }
});

test("exact Base pool handoff labels matched and missing pools without substitution",async()=>{
 for(const requested of [POOL_A,POOL_B]){
  let calls=0;
  const {ids}=fixture(async()=>{calls++;return new Response(JSON.stringify({pairs:[pair()]}),{headers:{"content-type":"application/json"}})},{network:"base",search:"?chain=base&contract="+BASE_TOKEN+"&pool="+requested});
  assert.equal(calls,0);
  await ids.baseMarketForm.emit("submit");
  assert.equal(calls,1);
  const [heading,note,card]=ids.baseMarketResults.children;
  assert.match(heading.textContent,/DexScreener.*Retrieved.*provider update time unknown/);
  assert.match(note.textContent,requested===POOL_A?/Requested pool matched/:/Requested pool unavailable.*no substitution/);
  assert.ok(note.textContent.includes(requested));
  assert.equal(card.children[3].href,"https://dexscreener.com/base/"+POOL_A);
  assert.equal(card.children[0].textContent.includes("Requested pool"),requested===POOL_A);
  ids.baseMarketContract.emit("input");
  await ids.baseMarketForm.emit("submit");
  assert.equal(ids.baseMarketResults.children.length,3);
 }
});

test("conflicted linked Base pool is unavailable even when no alternative survives",async()=>{
  const payload={pairs:[pair(),pair({quoteToken:null})]};
  const {ids}=fixture(async()=>new Response(JSON.stringify(payload),{headers:{"content-type":"application/json"}}),{network:"base",search:"?chain=base&contract="+BASE_TOKEN+"&pool="+POOL_A});
  await ids.baseMarketForm.emit("submit");
  assert.equal(ids.baseMarketResults.children.length,0);
  assert.match(ids.baseMarketStatus.textContent,/Requested pool unavailable.*No substitution/);
  assert.ok(ids.baseMarketStatus.textContent.includes(POOL_A));
  payload.pairs.push(pair({pairAddress:POOL_B}));
  await ids.baseMarketForm.emit("submit");
  assert.match(ids.baseMarketResults.children[1].textContent,/Requested pool unavailable.*no substitution/);
  assert.equal(ids.baseMarketResults.children[2].children[3].href,"https://dexscreener.com/base/"+POOL_B);
});
test("watchlist keyboard disclosure restores desktop and mobile focus without trapping Tab",async()=>{
 const {initWatchlistAccessibility}=await import("../../dex/watchlist-accessibility.mjs");
 const make=()=>({handlers:{},attrs:{},hidden:false,isConnected:true,focusCount:0,addEventListener(k,fn){(this.handlers[k]??=[]).push(fn)},setAttribute(k,v){this.attrs[k]=v},focus(){this.focusCount++},click(){for(const fn of this.handlers.click||[])fn({target:this})},getClientRects(){return [1]}});
 const panel=make(),trigger=make(),close=make(),mobile=make(),doc=make();panel.hidden=true;panel.contains=e=>e===close;
 const ids={watchlistPopover:panel,watchlistTrigger:trigger,watchlistClose:close,dexMobileWatchlist:mobile};doc.getElementById=k=>ids[k];
 trigger.addEventListener("click",()=>{panel.hidden=!panel.hidden});close.addEventListener("click",()=>{panel.hidden=true});
 assert.equal(initWatchlistAccessibility({doc}).ready,true);
 const key=(key,target)=>{let prevented=false;for(const fn of doc.handlers.keydown)fn({key,target,preventDefault(){prevented=true}});return prevented};
 trigger.click();assert.equal(close.focusCount,1);assert.equal(trigger.attrs["aria-expanded"],"true");
 assert.equal(key("Tab",close),false);assert.equal(key("Escape",close),true);assert.equal(panel.hidden,true);assert.equal(trigger.focusCount,1);
 mobile.addEventListener("click",()=>trigger.click());mobile.click();assert.equal(mobile.attrs["aria-expanded"],"true");close.click();assert.equal(mobile.focusCount,1);
 assert.equal(key("Escape",close),false);assert.equal(mobile.attrs["aria-expanded"],"false");
 for(const file of ["../../dex/index.html","../../swap/index.html"]){const html=readFileSync(new URL(file,import.meta.url),"utf8");assert.ok(html.includes('/dex/watchlist-accessibility.mjs?v=1'));assert.ok(html.includes('aria-controls="watchlistPopover"'));assert.ok(html.includes('#watchlistPopover button,#watchlistPopover select{min-height:44px}'));}
});

test("Swap mobile workspace uses roving focus and keyboard navigation without modified shortcuts",async()=>{
 const {runInNewContext}=await import("node:vm");
 const html=readFileSync(new URL("../../swap/index.html",import.meta.url),"utf8");
 const start=html.indexOf("const mobileWorkspaceTabs=document.getElementById('mobileWorkspaceTabs');");
 const end=html.indexOf("</script>",start);
 assert.ok(start>=0&&end>start);
 const classes=()=>({values:new Set(),add(...v){v.forEach(x=>this.values.add(x))},remove(...v){v.forEach(x=>this.values.delete(x))},toggle(k,on){if(on)this.values.add(k);else this.values.delete(k)}});
 const buttons=["market","swap","chart","trust"].map(workspaceTab=>({dataset:{workspaceTab},attrs:{},classList:classes(),focusCount:0,setAttribute(k,v){this.attrs[k]=v},focus(){this.focusCount++},closest(){return this}}));
 const workspace={classList:classes()},handlers={};
 const nav={querySelectorAll:()=>buttons,addEventListener(k,fn){handlers[k]=fn}};
 const transitions=[];
 runInNewContext(html.slice(start,end),{Event:class {constructor(type){this.type=type}},document:{getElementById:()=>nav,querySelector:()=>workspace,dispatchEvent(event){transitions.push(event.type)}}});
 const active=()=>buttons.map(b=>b.tabIndex);
 assert.deepEqual(active(),[-1,0,-1,-1]);
 const key=(index,key,extra={})=>{let prevented=false;handlers.keydown({target:buttons[index],key,preventDefault(){prevented=true},...extra});return prevented};
 assert.equal(key(1,"ArrowRight"),true);assert.deepEqual(active(),[-1,-1,0,-1]);assert.equal(buttons[2].focusCount,1);
 assert.equal(key(2,"End"),true);assert.deepEqual(active(),[-1,-1,-1,0]);
 assert.equal(key(3,"ArrowRight"),true);assert.deepEqual(active(),[0,-1,-1,-1]);
 assert.equal(key(0,"ArrowLeft"),true);assert.deepEqual(active(),[-1,-1,-1,0]);
 assert.equal(key(3,"Home"),true);assert.deepEqual(active(),[0,-1,-1,-1]);
 assert.equal(key(0,"ArrowRight",{ctrlKey:true}),false);assert.deepEqual(active(),[0,-1,-1,-1]);
 assert.equal(key(0,"Tab"),false);
 handlers.click({target:buttons[1]});assert.deepEqual(active(),[-1,0,-1,-1]);assert.equal(buttons[1].attrs["aria-selected"],"true");
 assert.ok(workspace.classList.values.has("mobile-workspace-swap"));
 assert.equal(transitions.length,7);assert.ok(transitions.every(type=>type==="climboria:swap-workspace-change"));
 assert.ok(html.includes(".mobile-workspace-tabs button,.chain-switch .tab{min-height:44px!important}"));
 const dex=readFileSync(new URL("../../dex/index.html",import.meta.url),"utf8");
 assert.ok(dex.includes("dex-mobile-navigation-accessibility"));
 assert.ok(dex.includes("window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'"));
});

test("repeated Base submits reuse the pending lookup without aborting or restarting it",async()=>{
 let calls=0,release,signal;
 const {ids}=fixture(async(url,opts)=>{calls++;signal=opts.signal;await new Promise(r=>release=r);return new Response(JSON.stringify({pairs:[pair()]}),{headers:{"content-type":"application/json"}});},{network:"base"});
 ids.baseMarketContract.value=BASE_TOKEN;
 const pending=ids.baseMarketForm.emit("submit");
 await ids.baseMarketForm.emit("submit");
 assert.equal(calls,1);assert.equal(signal.aborted,false);
 release();await pending;
 assert.equal(ids.baseMarketResults.children.length,3);
 const fresh=ids.baseMarketForm.emit("submit");assert.equal(calls,2);release();await fresh;
});
test("secondary research deduplicates only an identical pending chain and contract",async()=>{
 const {initSecondaryEvmResearch}=await import("../../swap/secondary-evm-research.mjs");
 const ids=Object.fromEntries(["secondaryEvmResearch","secondaryEvmForm","secondaryEvmChain","secondaryEvmContract","secondaryEvmStatus","secondaryEvmResults"].map(k=>[k,new El()]));
 const doc={documentElement:{dataset:{climboriaSwapNetwork:"base"}},getElementById:id=>ids[id],createElement:()=>new El(),addEventListener(){}};
 let calls=0;const requests=[];
 const fetchImpl=async(url,opts)=>{calls++;await new Promise(release=>requests.push({release,signal:opts.signal}));return new Response(JSON.stringify({pairs:[pair({chainId:"ethereum"}),pair({chainId:"bsc"})]}),{headers:{"content-type":"application/json"}})};
 initSecondaryEvmResearch({doc,scope:{setTimeout,clearTimeout,location:{search:""},addEventListener(){}},fetchImpl});
 ids.secondaryEvmChain.value="1";ids.secondaryEvmContract.value=BASE_TOKEN;
 const first=ids.secondaryEvmForm.emit("submit");await ids.secondaryEvmForm.emit("submit");
 assert.equal(calls,1);assert.equal(requests[0].signal.aborted,false);
 ids.secondaryEvmChain.value="56";ids.secondaryEvmChain.emit("change");ids.secondaryEvmContract.value=BASE_TOKEN;
 const second=ids.secondaryEvmForm.emit("submit");assert.equal(calls,2);assert.equal(requests[0].signal.aborted,true);
 requests[0].release();await first;assert.equal(ids.secondaryEvmResults.children.length,0);
 requests[1].release();await second;assert.equal(ids.secondaryEvmResults.children.length,1);assert.match(ids.secondaryEvmResults.children[0].children[1].textContent,/BNB Chain/);
 const third=ids.secondaryEvmForm.emit("submit");assert.equal(calls,3);requests[2].release();await third;
});

test("rate limit cooldown bounds Retry-After and never shortens an existing deadline",async()=>{
 const {marketCooldownSeconds,noteMarketRateLimit}=await import("../../swap/base-market-preview.mjs");
 const now=1700000000000,scope={};
 const response=(value,status=429)=>({status,headers:{get:()=>value}});
 assert.equal(marketCooldownSeconds(scope,now),0);
 noteMarketRateLimit(scope,response("999999"),now);assert.equal(marketCooldownSeconds(scope,now),120);
 noteMarketRateLimit(scope,response("1"),now);assert.equal(marketCooldownSeconds(scope,now),120);
 assert.equal(marketCooldownSeconds(scope,now+120000),0);
 for(const [value,expected] of [["0",5],["broken",30],[null,30],[new Date(now+45000).toUTCString(),45]]){
  const isolated={};noteMarketRateLimit(isolated,response(value),now);assert.equal(marketCooldownSeconds(isolated,now),expected);
 }
 const isolated={};noteMarketRateLimit(isolated,response("60",503),now);assert.equal(marketCooldownSeconds(isolated,now),0);
});
test("429 blocks manual retries across Base and secondary research, with no automatic fetch",async()=>{
 const {initializeBaseMarketPreview}=await import("../../swap/base-market-preview.mjs?v=7");
 const {initSecondaryEvmResearch}=await import("../../swap/secondary-evm-research.mjs");
 const ids=Object.fromEntries(["baseMarketPanel","baseMarketForm","baseMarketContract","baseMarketStatus","baseMarketResults","chainBase","chainSolana","secondaryEvmResearch","secondaryEvmForm","secondaryEvmChain","secondaryEvmContract","secondaryEvmStatus","secondaryEvmResults"].map(k=>[k,new El()]));
 const doc={documentElement:{dataset:{climboriaSwapNetwork:"base"}},getElementById:id=>ids[id],createElement:()=>new El(),addEventListener(){}};
 let calls=0;
 const fetchImpl=async()=>{calls++;return new Response("limited",{status:429,headers:{"retry-after":"30"}})};
 const scope={setTimeout,clearTimeout,location:{search:""},addEventListener(){}};
 initializeBaseMarketPreview({doc,scope,fetchImpl});initSecondaryEvmResearch({doc,scope,fetchImpl});
 ids.baseMarketContract.value=BASE_TOKEN;await ids.baseMarketForm.emit("submit");
 assert.match(ids.baseMarketStatus.textContent,/rate-limited/);
 await ids.baseMarketForm.emit("submit");
 ids.secondaryEvmChain.value="1";ids.secondaryEvmContract.value=BASE_TOKEN;await ids.secondaryEvmForm.emit("submit");
 assert.match(ids.secondaryEvmStatus.textContent,/rate-limited/);assert.equal(calls,1);
 assert.equal(ids.baseMarketResults.children.length,0);assert.equal(ids.secondaryEvmResults.children.length,0);
});
test("pagehide cancels pending Base and secondary lookups without stale render or automatic retry",async()=>{
 const {initSecondaryEvmResearch}=await import("../../swap/secondary-evm-research.mjs");
 for(const secondary of [false,true]){
  const keys=secondary?["secondaryEvmResearch","secondaryEvmForm","secondaryEvmChain","secondaryEvmContract","secondaryEvmStatus","secondaryEvmResults"]:["baseMarketPanel","baseMarketForm","baseMarketContract","baseMarketStatus","baseMarketResults"];
  const ids=Object.fromEntries(keys.map(k=>[k,new El()]));const events={};
  const doc={documentElement:{dataset:{climboriaSwapNetwork:"base"}},getElementById:id=>ids[id],createElement:()=>new El(),addEventListener(){}};
  let calls=0,release,signal;const fetchImpl=async(url,opts)=>{calls++;signal=opts.signal;await new Promise(r=>release=r);return new Response(JSON.stringify({pairs:[pair({chainId:secondary?"ethereum":"base"})]}),{headers:{"content-type":"application/json"}})};
  const scope={setTimeout,clearTimeout,location:{search:""},addEventListener(name,fn){events[name]=fn}};
  if(secondary){initSecondaryEvmResearch({doc,scope,fetchImpl});ids.secondaryEvmChain.value="1";}else initializeBaseMarketPreview({doc,scope,fetchImpl});
  const prefix=secondary?"secondaryEvm":"baseMarket";ids[prefix+"Contract"].value=BASE_TOKEN;
  const pending=ids[prefix+"Form"].emit("submit");events.pagehide();assert.equal(signal.aborted,true);
  release();await pending;assert.equal(calls,1);assert.equal(ids[prefix+"Results"].children.length,0);assert.match(ids[prefix+"Status"].textContent,/canceled/);
 }
});

test("native DEX and Swap UI never equate provider outcome with independently finalized settlement",async()=>{
 const {runInNewContext}=await import("node:vm");
 for(const path of ["../../dex/index.html","../../swap/index.html"]){
  const html=readFileSync(new URL(path,import.meta.url),"utf8");
  const start=html.indexOf("function renderNativeSwapObservation("),end=html.indexOf("async function signAndExecuteJupiterSwap()",start);
  assert.ok(start>=0&&end>start);
  const status=new El(),review=new El();
  Object.defineProperty(review,"innerHTML",{set(){this.children=[]}});
  review.append=(...nodes)=>review.children.push(...nodes);
  const context={$:id=>id==="quoteStatus"?status:review,document:{createElement:()=>new El()}};
  runInNewContext(html.slice(start,end),context);
  const signature="a".repeat(88),pending={status:"PendingConfirmation",confirmation:"unverified",settledOnChain:false,signature};
  for(const [http,result,link] of [[202,pending,true],[202,{...pending,providerStatus:"Failed",code:1},true],[200,{status:"Success",code:0,signature},false],[200,{...pending,settledOnChain:true},false],[202,{...pending,signature:"https://evil.invalid"},false],[202,{...pending,confirmation:"finalized"},false],[200,pending,false],[503,{error:"provider private error"},false],[0,null,false]]){
   context.renderNativeSwapObservation(http,result);
   assert.match(status.textContent,/not independently confirmed/);assert.match(status.textContent,/do not blindly resubmit/);
   assert.equal(review.children.length,link?2:0);
   if(link){assert.match(review.children[0].textContent,/unverified/);assert.equal(review.children[1].href,"https://solscan.io/tx/"+signature);assert.equal(review.children[1].rel,"noopener noreferrer");}
  }
  assert.ok(!html.includes("Swap confirmed by Jupiter."));
  assert.ok(html.includes("renderNativeSwapObservation(response.status,result)"));
 }
});

test("dormant native order lifecycle discards stale preparation and late wallet approval without submission",async()=>{
 const {runInNewContext}=await import("node:vm");
 for(const path of ["../../dex/index.html","../../swap/index.html"]){
  const html=readFileSync(new URL(path,import.meta.url),"utf8");
  const start=html.indexOf("let pendingSwapOrder=null,nativeOrderEpoch"),end=html.indexOf("async function requestJupiterQuote()",start);
  assert.ok(start>=0&&end>start);
  const nodes=Object.fromEntries(["quoteAmount","dexTradeSlippage","swapSlippage","quoteStatus","swapReview","prepareSwap","signExecuteSwap"].map(id=>[id,new El()]));
  nodes.quoteAmount.value="1";nodes.dexTradeSlippage.value="auto";nodes.swapSlippage.value="auto";
  const events={};let calls=0,signs=0,serializations=0,release,releaseOrder;
  const orderBody=new Promise(resolve=>{releaseOrder=resolve});
  const context={$:id=>nodes[id],window:{addEventListener(name,fn){events[name]=fn},ClimboriaSwapAmount:{toRaw:()=>"1000000"}},swapConfig:{proxyEnabled:true,enabled:false,apiBase:"https://api.example.invalid"},walletProvider:{signTransaction(){signs++;return new Promise(r=>release=r)}},connectedWallet:"wallet-a",walletConnectionEpoch:1,dexQuoteRequestSequence:1,quoteRequestSequence:1,selectedChain:"solana",quoteTokens:{from:{id:"mint-a",decimals:6},to:{id:"mint-b",decimals:6}},fetch:async()=>{calls++;return {ok:true,json:()=>orderBody}}};
  runInNewContext(html.slice(start,end),context);
  await context.prepareJupiterSwap();assert.equal(calls,0);
  // Synthetic gate only: no real wallet, provider or network is used.
  context.swapConfig.enabled=true;
  const preparing=context.prepareJupiterSwap();
  assert.equal(calls,1);context.invalidateNativeOrder();nodes.quoteStatus.textContent="new context";
  releaseOrder({requestId:"stale",orderToken:"stale",transaction:"stale"});await preparing;
  assert.equal(nodes.quoteStatus.textContent,"new context");
  assert.equal(runInNewContext("pendingSwapOrder",context),null);
  for(const change of ["cancel","account","amount","pagehide","quote","gate",...(path.includes("/swap/")?["chain"]:[])]){
   context.swapConfig.enabled=true;context.connectedWallet="wallet-a";context.selectedChain="solana";nodes.quoteAmount.value="1";
   runInNewContext("pendingSwapOrder={context:captureNativeOrderContext(),transaction:{},order:{orderToken:'synthetic'}}",context);
   release=undefined;const signCount=signs;
   const signing=context.signAndExecuteJupiterSwap();
   assert.equal(signs,signCount+1);assert.equal(typeof release,"function");
   const previous=signs;await context.signAndExecuteJupiterSwap();assert.equal(signs,previous);
   if(change==="cancel")context.invalidateNativeOrder();
   if(change==="account")context.connectedWallet="wallet-b";
   if(change==="amount")nodes.quoteAmount.value="2";
   if(change==="pagehide")events.pagehide();
   if(change==="quote"){context.dexQuoteRequestSequence++;context.quoteRequestSequence++;}
   if(change==="gate")context.swapConfig.enabled=false;
   if(change==="chain")context.selectedChain="base";
   release({serialize(){serializations++;throw Error("stale signature must not be serialized")}});
   await signing;assert.equal(calls,1);assert.equal(serializations,0);
   assert.equal(runInNewContext("nativeSigning",context),false);
  }
 }
});
