import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Exercise the real inline DEX graduation collector, not a copied implementation.
const html = readFileSync(new URL("../../dex/index.html", import.meta.url), "utf8");
const begin = html.indexOf("async function refreshGraduations(){");
const end = html.indexOf("\nfunction graduationAge(", begin);
assert.ok(begin > 0 && end > begin, "DEX graduation collector must be present");
const collector = html.slice(begin, end);
const makeCollector = new Function("state", "fetch", "utcDayOffset", "normalizeGraduation", "render",
  collector + "\nreturn {loadGraduations,refreshGraduations};");

const recent = mint => ({mint, graduatedAt:Date.now()-10_000});
const source = (today, yesterday) => async url => {
  const result = url.endsWith("/today.json") ? today : yesterday;
  if (result instanceof Error) throw result;
  return {ok:result!==404, status:result===404?404:200, json:async()=>result};
};
const load = (state, today, yesterday) => makeCollector(state, source(today,yesterday), offset=>offset===0?"today":"yesterday", value=>value,()=>{}).loadGraduations;

test("one missing daily file keeps independently verified graduation rows, explicitly partial", async () => {
  const state={graduations:[],graduationStatus:"unavailable"};
  await load(state, 404, [recent("VerifiedMint")])();
  assert.equal(state.graduationStatus, "partial");
  assert.deepEqual(state.graduations.map(x=>x.mint), ["VerifiedMint"]);
});

test("two missing daily files reject instead of claiming complete or fabricating data", async () => {
  const state={graduations:[],graduationStatus:"unavailable"};
  await assert.rejects(load(state,404,404)(), /unavailable/);
  assert.equal(state.graduations.length,0);
  assert.equal(state.graduationStatus,"unavailable");
});

test("two successful empty days are genuinely connected but contain no invented tokens", async () => {
  const state={graduations:[recent("OldMint")],graduationStatus:"unavailable"};
  await load(state,[],[])();
  assert.equal(state.graduationStatus,"connected");
  assert.deepEqual(state.graduations,[]);
});

test("duplicates and out-of-window graduation timestamps are filtered", async () => {
  const state={graduations:[],graduationStatus:"unavailable"};
  const a=recent("A");
  await load(state,[a,{...a},{mint:"Old",graduatedAt:Date.now()-3*86400000}],{graduations:[recent("B")]})();
  assert.equal(state.graduationStatus,"connected");
  assert.deepEqual(state.graduations.map(x=>x.mint).sort(),["A","B"]);
});

test("malformed provider JSON is not counted as verified feed coverage", async () => {
  const partial={graduations:[],graduationStatus:"unavailable"};
  await load(partial,{unexpected:"not a graduation collection"},[recent("VerifiedMint")])();
  assert.equal(partial.graduationStatus,"partial");
  assert.deepEqual(partial.graduations.map(x=>x.mint),["VerifiedMint"]);
  const unavailable={graduations:[],graduationStatus:"unavailable"};
  await assert.rejects(load(unavailable,{unexpected:"format"},null)(),/unavailable/);
});

test("real DEX render path distinguishes unavailable and partial graduated feed states", () => {
  assert.match(html, /graduationStatus==='partial'/);
  assert.match(html, /Graduation feed temporarily unavailable\. No provider-reported graduations to show\./);
  assert.match(html, /state\.graduations=\[\];state\.graduationConflicts=0;\s*console\.warn\('Climboria graduation feed unavailable'/);
});

test("real graduation normalizer rejects invented launch time and malformed identity", () => {
  const numberSource=html.slice(html.indexOf("const reportedPoolNumber="),html.indexOf("const esc=s=>"));
  const addressSource=html.slice(html.indexOf("function solanaAddressShape("),html.indexOf("function solPairs("));
  const normalizer=html.slice(html.indexOf("function pick(obj,keys)"),html.indexOf("async function refreshGraduations(){",html.indexOf("function pick(obj,keys)")));
  const normalize=new Function(numberSource+addressSource+
    "const baseMarketLabel=(v,f)=>typeof v==='string'&&v.trim()?v.trim().slice(0,120):f;"+
    normalizer+";return normalizeGraduation;")();
  const mint="So11111111111111111111111111111111111111112", now=Date.now()-60000;
  const raw={mint,graduated_at:now};
  assert.equal(normalize(raw).launchAt,null);
  for(const seconds of [null,false,true," ",[],{},-1]){
    assert.equal(normalize({...raw,graduated_after_s:seconds}).launchAt,null);
  }
  assert.equal(normalize({...raw,graduated_after_s:60}).launchAt,now-60000);
  assert.equal(normalize({...raw,graduated_after_s:0}).launchAt,now);
  assert.equal(normalize({...raw,created_at:now+1000}).launchAt,null);
  assert.equal(normalize({...raw,created_at:false,graduated_after_s:60}).launchAt,null);
  assert.equal(normalize({...raw,graduated_at:new Date(now).toISOString()}).graduatedAt,now);
  assert.equal(normalize({...raw,graduated_at:String(now)}).graduatedAt,now);
  assert.equal(normalize({...raw,mint:123}),null);
  assert.equal(normalize({...raw,mint:"invalid"}),null);
  for(const bad of [true,{},[], " ", "2026-12-03", now+600000]){
    assert.equal(normalize({...raw,graduated_at:bad}),null);
  }
  assert.equal(normalize({...raw,pool:123,symbol:{},name:[]}).pool,null);
  assert.equal(normalize({...raw,pool:123,symbol:{},name:[]}).symbol,null);
});
test("real market list excludes coerced metrics from ranking and renders unavailable on both layouts",()=>{
  const numberSource=html.slice(html.indexOf("const fmt="),html.indexOf("async function get("));
  const addressSource=html.slice(html.indexOf("function solanaAddressShape("),html.indexOf("function solPairs("));
  const filterSource=html.slice(html.indexOf("function filtered(){"),html.indexOf("function utcDayOffset("));
  const dateSource=html.slice(html.indexOf("function marketTimestamp("),html.indexOf("function graduationTimestamp("));
  const renderSource=html.slice(html.indexOf("function graduationAge("),html.indexOf("/* Per-token community"));
  const nodes=Object.fromEntries(["sort","coverage","rows","solanaMobileCards","mobileMarketMore"].map(id=>[id,{value:"mode",textContent:"",innerHTML:""}]));
  const mint="So11111111111111111111111111111111111111112";
  const row={baseToken:{address:mint,symbol:42,name:"fixture"},quoteToken:{symbol:"SOL"},priceUsd:false,priceChange:{h24:" "},liquidity:{usd:-1},volume:{h24:[]},pairCreatedAt:true};
  const state={pairs:[row],search:"",mode:"trending",graduations:[]};
  const api=new Function("state","$","window","mobileMarketLimit",numberSource+addressSource+filterSource+dateSource+
    "const baseMarketLabel=(v,f)=>typeof v==='string'&&v.trim()?v.trim().slice(0,120):f;"+
    renderSource+";return {filtered,render,pairAge};")(state,id=>nodes[id],{matchMedia:()=>({matches:false})},12);
  api.render();
  for(const node of [nodes.rows,nodes.solanaMobileCards]){
    assert.ok(node.innerHTML.includes("N/A"));
    assert.ok(node.innerHTML.includes("—"));
    assert.ok(!node.innerHTML.includes("$0"));
    assert.ok(!node.innerHTML.includes("0.00%"));
  }
  assert.equal(api.pairAge(true),"N/A");
  state.mode="gainers";assert.equal(api.filtered().length,0);
  state.mode="trending";state.pairs=[row,{...row,baseToken:{...row.baseToken,address:"11111111111111111111111111111111"},volume:{h24:0}}];
  assert.equal(api.filtered()[0].volume.h24,0);
  api.render();assert.ok(nodes.rows.innerHTML.includes("$0.000000"));
});


test("graduation identity conflicts are withheld regardless of input order",async()=>{
  const a={...recent("A"),pool:"poolA",launchAt:Date.now()-100000};
  for(const other of [{...a,pool:"poolB"},{...a,graduatedAt:a.graduatedAt-86400000},{...a,launchAt:a.launchAt-1000}]){
    for(const [first,second] of [[a,other],[other,a]]){
      const state={graduations:[]};
      await load(state,[first,recent("B")],[second])();
      assert.deepEqual(state.graduations.map(x=>x.mint),["B"]);
      assert.equal(state.graduationConflicts,1);
    }
  }
  const state={graduations:[]};
  await load(state,[{...a,pool:null,launchAt:null}], [a])();
  assert.equal(state.graduations[0].pool,a.pool);
  assert.equal(state.graduations[0].launchAt,a.launchAt);
  assert.equal(state.graduationConflicts,0);
});

test("late graduation success or failure cannot overwrite the newer refresh",async()=>{
  for(const oldFails of [true,false]){
    const pending=[];
    const state={graduations:[],mode:"newlyGraduated"};
    let renders=0;
    const api=makeCollector(state,()=>new Promise(resolve=>pending.push(resolve)),offset=>offset===0?"today":"yesterday",value=>value,()=>renders++);
    const old=api.refreshGraduations();
    const current=api.refreshGraduations();
    const ok=rows=>({ok:true,json:async()=>rows});
    pending[2](ok([recent("New")]));
    pending[3](ok([]));
    await current;
    const response=oldFails?{ok:false}:ok([recent("Old")]);
    pending[0](response);pending[1](response);
    await old;
    assert.deepEqual(state.graduations.map(x=>x.mint),["New"]);
    assert.equal(state.graduationStatus,"connected");
    assert.equal(renders,1);
  }
});

test("graduation market list cannot borrow a different pool's metrics or invent venue",()=>{
  const source=html.slice(html.indexOf("function filtered(){"),html.indexOf("function utcDayOffset("));
  const address=html.slice(html.indexOf("function solanaAddressShape("),html.indexOf("function solPairs("));
  const mint="So11111111111111111111111111111111111111112";
  const pool="11111111111111111111111111111111";
  const g={mint,pool,graduatedAt:Date.now(),launchAt:null};
  const pair={baseToken:{address:mint,symbol:"TOKEN"},quoteToken:{symbol:"SOL"},pairAddress:"22222222222222222222222222222222",priceUsd:42,dexId:"venue"};
  const state={mode:"newlyGraduated",search:"",graduations:[g],pairs:[pair]};
  const filtered=new Function("state",address+source+";return filtered;")(state);
  assert.equal(filtered()[0].priceUsd,undefined);
  assert.equal(filtered()[0].dexId,"—");
  assert.equal(filtered()[0].quoteToken.symbol,"—");
  state.pairs=[{...pair,pairAddress:pool}];
  assert.equal(filtered()[0].priceUsd,42);
  g.pool=null;
  assert.equal(filtered()[0].pairAddress,null);
  assert.equal(filtered()[0].priceUsd,undefined);
});


test("Solana background refresh cannot erase current search or overwrite its status",async()=>{
  const numbers=html.slice(html.indexOf("const fmt="),html.indexOf("async function get("));
  const identities=html.slice(html.indexOf("function solanaAddressShape("),html.indexOf("function validBaseMarketPair("));
  const boot=html.slice(html.indexOf("async function load(){"),html.indexOf("function filtered(){"));
  const search=html.slice(html.indexOf("let dexSearchRequestId=0"),html.indexOf("$('mobileMarketMore').addEventListener"));
  const nodes=Object.fromEntries(["status","profileCount","pairCount","topVolume","updated"].map(k=>[k,{textContent:"",classList:{remove(){}}}]));
  const mint="So11111111111111111111111111111111111111112";
  const other="11111111111111111111111111111111";
  const pool="22222222222222222222222222222222";
  const row={chainId:"solana",pairAddress:pool,baseToken:{address:mint,symbol:"SOL"},quoteToken:{address:other},liquidity:{usd:20}};
  const state={busy:false,search:"SOL",pairs:[],profiles:[],solanaBootRows:[],solanaSearchRows:[],solanaSearchComplete:false};
  let release,mode="normal";
  const get=async path=>{
    if(path==="/token-profiles/latest/v1")return [];
    if(path.includes("q=SOL")&&mode==="normal")return new Promise(resolve=>release=resolve);
    if(path.includes("q=SOL")&&mode==="conflict")return {pairs:[{...row,baseToken:{address:other},quoteToken:{address:mint}}]};
    if(path.includes("q=SOL")&&mode==="search")return {pairs:[row]};
    if(mode==="failed")return {pairs:null};
    return {pairs:[]};
  };
  const api=new Function("state","$","get","render","renderProfiles","refreshGraduations",numbers+identities+boot+search+
    ";return {load,rebuildSolanaMarketRows,search:query=>discoverDexSearch(query,++dexSearchRequestId)};")(state,k=>nodes[k],get,()=>{},()=>{},()=>{});
  const pending=api.load();
  mode="search";await api.search("SOL");
  assert.equal(state.pairs.length,1);assert.match(nodes.status.textContent,/Live token search complete/);
  release({pairs:[]});await pending;
  assert.equal(state.pairs.length,1);assert.match(nodes.status.textContent,/Live token search complete/);
  mode="conflict";await api.load();
  assert.equal(state.pairs.length,0);assert.match(nodes.status.textContent,/No consistent pool/);
  mode="failed";await api.load();
  assert.equal(state.pairs.length,0);assert.match(state.loadError,/All Solana market discovery requests failed/);
  mode="search";await api.load();
  assert.equal(state.pairs.length,1);assert.equal(state.loadError,null);
  assert.match(nodes.status.textContent,/Live token search complete/);
});

test("Solana discovery distinguishes malformed provider response from valid empty response",async()=>{
  const numbers=html.slice(html.indexOf("const fmt="),html.indexOf("async function get("));
  const identities=html.slice(html.indexOf("function solanaAddressShape("),html.indexOf("function validBaseMarketPair("));
  const boot=html.slice(html.indexOf("async function load(){"),html.indexOf("function filtered(){"));
  const nodes=Object.fromEntries(["status","profileCount","pairCount","topVolume","updated"].map(k=>[k,{textContent:"",classList:{remove(){}}}]));
  const row={chainId:"solana",pairAddress:"22222222222222222222222222222222",baseToken:{address:"So11111111111111111111111111111111111111112"},quoteToken:{address:"11111111111111111111111111111111"}};
  const state={busy:false,search:"",profiles:[],pairs:[row],solanaBootRows:[row],solanaSearchRows:[]};
  let mode="failed";
  const get=async path=>path.includes("profiles")?[]:mode==="failed"?{pairs:null}:mode==="partial"&&path.includes("q=SOL")?{pairs:null}:{pairs:[]};
  const load=new Function("state","$","get","render","renderProfiles","refreshGraduations",numbers+identities+boot+";return load;")(state,k=>nodes[k],get,()=>{},()=>{},()=>{});
  await load();assert.equal(state.pairs.length,1);assert.match(nodes.status.textContent,/temporarily unavailable/);
  mode="partial";await load();assert.equal(state.pairs.length,0);assert.equal(state.solanaPartialFailures,1);assert.match(nodes.status.textContent,/Partial Solana/);
  mode="empty";await load();assert.equal(state.solanaPartialFailures,0);assert.equal(state.loadError,null);assert.match(nodes.status.textContent,/Live provider connection/);
});
