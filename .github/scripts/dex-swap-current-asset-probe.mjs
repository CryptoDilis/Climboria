// GET-only static delivery evidence. Default: offline self-test; live mode explicit.
// This is byte parity for the reviewed local HTML/script/stylesheet inventory, not a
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
const sharedCss="/dex/provider-managed-swap.css?v=2";
const pages=[{path:"/dex/",local:"dex/index.html",refs:[...shared,...dexOnly],styles:["/dex/terminal-premium.css?v=1",sharedCss,"/dex/base-market-crosslink.css?v=1"]},{path:"/swap/",local:"swap/index.html",refs:[...shared,...swapOnly],styles:[sharedCss,"/swap/base-market-preview.css?v=1","/swap/base-workspace.css?v=1"]}];
const styles=[...new Set(pages.flatMap(p=>p.styles))];
const scripts=[...new Set([...shared,...dexOnly,...swapOnly,...Object.values(dependencies).flat()])];
const assets=[...scripts,...styles];
const local=path=>readFileSync(new URL("../../"+path,import.meta.url));
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const assetBytes=ref=>local(ref.slice(1).split("?")[0]);
const decode=bytes=>new TextDecoder("utf-8",{fatal:true}).decode(bytes);
const reviewedNativeImport="https://esm.sh/@solana/web3.js@1.98.4";
function verifyExternalCodeInventory(bytes,{nativePage=false,providerHost=false}={}){
 // Fixed source token inventory: not a general parser or a transitive trust proof.
 const source=decode(bytes);
 const calls=[...source.matchAll(/\bimport\s*\(/g)];
 const literals=[...source.matchAll(/\bimport\s*\(\s*(["\'])([^"\']+)\1\s*\)/g)].map(m=>m[2]);
 assert.equal(calls.length,literals.length,"Nonliteral or changed dynamic import requires review");
 assert.deepEqual(literals,nativePage?[reviewedNativeImport]:[],"Dynamic import inventory changed");
 const inserts=[...source.matchAll(/\bcreateElement\s*\(\s*["\']script["\']\s*\)/gi)];
 assert.equal(inserts.length,providerHost?1:0,"Literal dynamic script element inventory changed");
}
function verifyHtml(bytes,page){
 verifyExternalCodeInventory(bytes,{nativePage:true});
 const scripts=[...decode(bytes).matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)].map(m=>m[1]);
 assert.deepEqual([...scripts].sort(),[...page.refs].sort(),"Unexpected, missing, duplicate or stale script reference");
 // Match current quoted link attributes; not a general HTML parser.
 const refs=[];
 for(const [tag] of decode(bytes).matchAll(/<link\b[^>]*>/gi)){
  const rel=tag.match(/\srel\s*=\s*(["\'])(.*?)\1/i)?.[2];
  if(!rel?.toLowerCase().split(/\s+/).includes("stylesheet"))continue;
  const href=tag.match(/\shref\s*=\s*(["\'])(.*?)\1/i)?.[2];
  assert(href,"Missing stylesheet href");refs.push(href);
 }
 assert.deepEqual(refs.sort(),[...page.styles].sort(),"Unexpected, missing, duplicate or stale stylesheet reference");
}
function verifyDependencies(ref,bytes){
 verifyExternalCodeInventory(bytes,{providerHost:ref==="/dex/provider-managed-swap.mjs?v=10"});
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
function verifyStylesheet(bytes){
 // The five reviewed external sheets currently contain no external resource
 // references. Reject new literal imports/URLs pending a reviewed inventory.
 // This is a conservative token check, not a CSS parser or inline CSS audit.
 assert(!/@import\b|\burl\s*\(/i.test(decode(bytes)),"Stylesheet resource inventory changed");
}
const mime=(path,page)=>page?"text/html":styles.includes(path)?"text/css":"application/javascript";
async function observe(path,fetchImpl=fetch){
 const page=pages.find(p=>p.path===path);
 assert(page||assets.includes(path),"Unknown probe path");
 const limit=page?1048576:262144;
 const signal=AbortSignal.timeout(12000);
 const response=await fetchImpl(origin+path,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",signal});
 assert.equal(response.status,200,"Unexpected HTTP status");
 const type=response.headers.get("content-type")||"";
 const mediaType=type.split(";")[0].trim().toLowerCase();
 assert(page||styles.includes(path)?mediaType===mime(path,page):/^(?:text|application)\/(?:java|ecma)script$/.test(mediaType),"Unexpected content type");
 const reader=response.body?.getReader();assert(reader,"Missing response body");
 let size=0;const chunks=[];
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;assert(value instanceof Uint8Array);size+=value.byteLength;if(size>limit)throw Error("Response exceeds bound");chunks.push(value);}}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const bytes=Buffer.concat(chunks);
 if(page)verifyHtml(bytes,page);else if(styles.includes(path))verifyStylesheet(bytes);else verifyDependencies(path,bytes);
 const sha256=digest(bytes);
 assert.equal(sha256,digest(page?local(page.local):assetBytes(path)),"Published bytes differ from reviewed source");
 return {path,http:200,verified:true,sha256,...(page?{refs:page.refs.length,styles:page.styles.length}:{})};
}
async function selfTest(){
 for(const page of pages)verifyHtml(local(page.local),page);
 for(const ref of scripts)verifyDependencies(ref,assetBytes(ref));
 for(const ref of styles)verifyStylesheet(assetBytes(ref));
 assert.equal(scripts.length,16);assert.equal(styles.length,5);
 const mock=async(url,opts)=>{
  assert.equal(opts.method,"GET");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");
  assert.equal(opts.cache,"no-store");assert(opts.signal instanceof AbortSignal);
  assert(url.startsWith(origin+"/"));const path=url.slice(origin.length),page=pages.find(p=>p.path===path);
  assert(page||assets.includes(path));
  return new Response(page?local(page.local):assetBytes(path),{headers:{"content-type":mime(path,page)}});
 };
 for(const path of [...pages.map(p=>p.path),...assets])assert.equal((await observe(path,mock)).verified,true);
 for(const page of pages){
  const html=decode(local(page.local)),ref=page.refs[0];
  for(const bad of [html.replace(ref,"/stale.js"),html+'<script src="'+ref+'"></script>',html+'<script src="/unknown.js"></script>',html+'<!-- stale inline HTML -->',"x".repeat(1048577)])
   await assert.rejects(()=>observe(page.path,async()=>new Response(bad,{headers:{"content-type":"text/html"}})));
 }
 for(const ref of assets){
  await assert.rejects(()=>observe(ref,async()=>new Response("stale",{headers:{"content-type":mime(ref)}})));
  await assert.rejects(()=>observe(ref,async()=>new Response(assetBytes(ref),{headers:{"content-type":"text/html"}})));
 }
 for(const page of pages){
  const html=decode(local(page.local)),ref=page.styles[0];
  for(const bad of [html.replace(ref,"/stale.css"),html+`<link rel="stylesheet" href="${ref}">`,html+`<link rel="stylesheet" href="https://example.invalid/unknown.css">`])
   assert.throws(()=>verifyHtml(Buffer.from(bad),page),/stylesheet reference/);
 }
 for(const page of pages){
  const html=decode(local(page.local));
  for(const bad of [html.replace(reviewedNativeImport,"https://example.invalid/web3.js"),html+"\nimport(dynamicUrl)",html+"\nimport(\'https://example.invalid/extra.js\')",html+"\n"+reviewedNativeImport.replace(/^/,"import(\'")+"\')"])
   assert.throws(()=>verifyExternalCodeInventory(Buffer.from(bad),{nativePage:true}),/dynamic import/i);
 }
 assert.throws(()=>verifyExternalCodeInventory(Buffer.from("document.createElement(\"script\")")),/script element inventory/);
 assert.throws(()=>verifyExternalCodeInventory(Buffer.from("import(\"https://example.invalid/extra.js\")")),/Dynamic import inventory/);
 for(const ref of styles){
  await assert.rejects(()=>observe(ref,async()=>new Response(assetBytes(ref),{headers:{"content-type":"application/javascript"}})),/Unexpected content type/);
  for(const bad of ["@import \"extra.css\";","body{background:url(extra.png)}"])
   await assert.rejects(()=>observe(ref,async()=>new Response(bad,{headers:{"content-type":"text/css"}})),/Stylesheet resource inventory changed/);
 }
 await assert.rejects(()=>observe("/swap-config.js",async()=>new Response(decode(assetBytes("/swap-config.js")).replace("enabled: false","enabled: true"),{headers:{"content-type":"application/javascript"}})));
 assert.throws(()=>verifyDependencies("/swap/secondary-evm-wallet-ui.mjs?v=2",Buffer.from('import {createSecondaryEvmWallet} from "./unexpected.mjs";')));
 await assert.rejects(()=>observe("/unknown",mock));
 console.log("PASS: exact HTML, "+scripts.length+" local script and "+styles.length+" stylesheet hashes, static and literal dynamic-code inventory and negative fixtures; no network requests.");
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
