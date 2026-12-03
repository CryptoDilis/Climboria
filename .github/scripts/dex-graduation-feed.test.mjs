import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Exercise the real inline DEX graduation collector, not a copied implementation.
const html = readFileSync(new URL("../../dex/index.html", import.meta.url), "utf8");
const begin = html.indexOf("async function loadGraduations(){");
const end = html.indexOf("\nfunction graduationAge(", begin);
assert.ok(begin > 0 && end > begin, "DEX graduation collector must be present");
const collector = html.slice(begin, end);
const makeCollector = new Function("state", "fetch", "utcDayOffset", "normalizeGraduation",
  collector + "\nreturn loadGraduations;");

const recent = mint => ({mint, graduatedAt:Date.now()-10_000});
const source = (today, yesterday) => async url => {
  const result = url.endsWith("/today.json") ? today : yesterday;
  if (result instanceof Error) throw result;
  return {ok:result!==404, status:result===404?404:200, json:async()=>result};
};
const load = (state, today, yesterday) => makeCollector(state, source(today,yesterday), offset=>offset===0?"today":"yesterday", value=>value);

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
  await load(state,[recent("A"),recent("A"),{mint:"Old",graduatedAt:Date.now()-3*86400000}],{graduations:[recent("B")]})();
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
  assert.match(html, /Graduation feed temporarily unavailable\. No verified graduations to show\./);
  assert.match(html, /state\.graduations=\[\];console\.warn\('Climboria graduation feed unavailable'/);
});

test("real graduation normalizer rejects invented launch time and malformed identity", () => {
  const numberSource=html.slice(html.indexOf("const reportedPoolNumber="),html.indexOf("const esc=s=>"));
  const addressSource=html.slice(html.indexOf("function solanaAddressShape("),html.indexOf("function solPairs("));
  const normalizer=html.slice(html.indexOf("function pick(obj,keys)"),html.indexOf("async function loadGraduations(){"));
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
