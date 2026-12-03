// GET-only static delivery evidence. Default: offline self-test; live mode explicit.
// This is byte parity for the reviewed local HTML/script inventory, not a
// browser execution audit, CDN integrity proof or deployment authorization.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const origin="https://climboria.fun";
const shared=["/dex/solana-watchlist.js?v=1","/dex/swap-amount.js","/swap-config.js","/dex/provider-managed-swap.mjs?v=10","/dex/base-price-preview.mjs?v=3","/dex/base-wallet-session.mjs?v=2","/dex/base-watchlist.mjs?v=2","/dex/research-watchlist.mjs?v=1","/dex/watchlist-accessibility.mjs?v=1"];
const dexOnly=["/dex/base-token-metadata.mjs?v=2","/dex/premium-terminal.js?v=1"];
const swapOnly=["/swap/base-market-preview.mjs?v=6","/swap/secondary-evm-research.mjs?v=8","/swap/secondary-evm-wallet-ui.mjs?v=2","/swap/base-workspace.mjs?v=1"];
const dependencies={
 "/dex/research-watchlist.mjs?v=1":["/dex/base-watchlist.mjs?v=2"],
 "/swap/secondary-evm-research.mjs?v=8":["/swap/base-market-preview.mjs?v=6"],
 "/swap/secondary-evm-wallet-ui.mjs?v=2":["/swap/secondary-evm-wallet-readiness.mjs"]
};
const pages=[{path:"/dex/",local:"dex/index.html",refs:[...shared,...dexOnly]},{path:"/swap/",local:"swap/index.html",refs:[...shared,...swapOnly]}];
const assets=[...new Set([...shared,...dexOnly,...swapOnly,...Object.values(dependencies).flat()])];
const local=path=>readFileSync(new URL("../../"+path,import.meta.url));
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const assetBytes=ref=>local(ref.slice(1).split("?")[0]);
const decode=bytes=>new TextDecoder("utf-8",{fatal:true}).decode(bytes);
function verifyHtml(bytes,page){
 const scripts=[...decode(bytes).matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)].map(m=>m[1]);
 assert.deepEqual([...scripts].sort(),[...page.refs].sort(),"Unexpected, missing, duplicate or stale script reference");
}
function verifyDependencies(ref,bytes){
 // Current modules use single-line static ESM imports. Inventory changes
 // require review; this matcher is not a general JavaScript parser.
 const imports=[...decode(bytes).matchAll(/^\s*import\s+(?:[^\n;]*?\s+from\s+)?["']([^"']+)["']/gm)].map(m=>m[1]);
 const resolved=imports.map(spec=>{
  assert(spec.startsWith("./")||spec.startsWith("../"),"Unreviewed module dependency");
  const u=new URL(spec,origin+ref);assert.equal(u.origin,origin);assert.equal(u.hash,"");
  return u.pathname+u.search;
 });
 assert.deepEqual(resolved.sort(),[...(dependencies[ref]||[])].sort(),"Static module dependency inventory changed");
}
async function observe(path,fetchImpl=fetch){
 const page=pages.find(p=>p.path===path);
 assert(page||assets.includes(path),"Unknown probe path");
 const limit=page?1048576:262144;
 const signal=AbortSignal.timeout(12000);
 const response=await fetchImpl(origin+path,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",signal});
 assert.equal(response.status,200,"Unexpected HTTP status");
 const type=response.headers.get("content-type")||"";
 assert(page?/^text\/html\b/i.test(type):/^(?:text|application)\/(?:java|ecma)script\b/i.test(type),"Unexpected content type");
 const reader=response.body?.getReader();assert(reader,"Missing response body");
 let size=0;const chunks=[];
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;assert(value instanceof Uint8Array);size+=value.byteLength;if(size>limit)throw Error("Response exceeds bound");chunks.push(value);}}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const bytes=Buffer.concat(chunks);
 if(page)verifyHtml(bytes,page);else verifyDependencies(path,bytes);
 const sha256=digest(bytes);
 assert.equal(sha256,digest(page?local(page.local):assetBytes(path)),"Published bytes differ from reviewed source");
 return {path,http:200,verified:true,sha256,...(page?{refs:page.refs.length}:{})};
}
async function selfTest(){
 for(const page of pages)verifyHtml(local(page.local),page);
 for(const ref of assets)verifyDependencies(ref,assetBytes(ref));
 assert.equal(assets.length,16);
 const mock=async(url,opts)=>{
  assert.equal(opts.method,"GET");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");
  assert.equal(opts.cache,"no-store");assert(opts.signal instanceof AbortSignal);
  assert(url.startsWith(origin+"/"));const path=url.slice(origin.length),page=pages.find(p=>p.path===path);
  assert(page||assets.includes(path));
  return new Response(page?local(page.local):assetBytes(path),{headers:{"content-type":page?"text/html":"application/javascript"}});
 };
 for(const path of [...pages.map(p=>p.path),...assets])assert.equal((await observe(path,mock)).verified,true);
 for(const page of pages){
  const html=decode(local(page.local)),ref=page.refs[0];
  for(const bad of [html.replace(ref,"/stale.js"),html+'<script src="'+ref+'"></script>',html+'<script src="/unknown.js"></script>',html+'<!-- stale inline HTML -->',"x".repeat(1048577)])
   await assert.rejects(()=>observe(page.path,async()=>new Response(bad,{headers:{"content-type":"text/html"}})));
 }
 for(const ref of assets){
  await assert.rejects(()=>observe(ref,async()=>new Response("stale",{headers:{"content-type":"application/javascript"}})));
  await assert.rejects(()=>observe(ref,async()=>new Response(assetBytes(ref),{headers:{"content-type":"text/html"}})));
 }
 await assert.rejects(()=>observe("/swap-config.js",async()=>new Response(decode(assetBytes("/swap-config.js")).replace("enabled: false","enabled: true"),{headers:{"content-type":"application/javascript"}})));
 assert.throws(()=>verifyDependencies("/swap/secondary-evm-wallet-ui.mjs?v=2",Buffer.from('import {createSecondaryEvmWallet} from "./unexpected.mjs";')));
 await assert.rejects(()=>observe("/unknown",mock));
 console.log("PASS: exact HTML and "+assets.length+" local script hashes, static dependency inventory and negative fixtures; no network requests.");
}
const args=process.argv.slice(2);
if(args.length===0||args.length===1&&args[0]==="--self-test")await selfTest();
else if(args.length===1&&args[0]==="--observe"){
 console.log("Observed at "+new Date().toISOString()+"; static GET-only evidence, not trading acceptance.");
 let failures=0;
 for(const path of [...pages.map(p=>p.path),...assets]){
  try{console.log(JSON.stringify(await observe(path)));}
  catch{failures++;console.log(JSON.stringify({path,verified:false,state:"missing, stale or unverified asset"}));}
 }
 if(failures)process.exitCode=1;
}else throw Error("Expected --self-test or explicit --observe");
