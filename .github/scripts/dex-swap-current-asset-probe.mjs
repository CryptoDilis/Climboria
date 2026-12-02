// GET-only static delivery evidence. Default: offline self-test; live mode explicit.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const origin="https://climboria.fun";
const shared=["/dex/solana-watchlist.js?v=1","/dex/base-price-preview.mjs?v=3","/dex/base-wallet-session.mjs?v=2","/dex/base-watchlist.mjs?v=2","/dex/research-watchlist.mjs?v=1","/dex/watchlist-accessibility.mjs?v=1"];
const swapOnly=["/swap/base-market-preview.mjs?v=6","/swap/secondary-evm-research.mjs?v=8","/swap/secondary-evm-wallet-ui.mjs?v=2"];
const pages=[{path:"/dex/",local:"dex/index.html",refs:shared},{path:"/swap/",local:"swap/index.html",refs:[...shared,...swapOnly]}];
const assets=[...shared,...swapOnly];
const local=path=>readFileSync(new URL("../../"+path,import.meta.url));
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const assetBytes=ref=>local(ref.slice(1).split("?")[0]);
const assetPath=ref=>ref.split("?")[0];
function verifyHtml(bytes,page){
 const html=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 const scripts=[...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)].map(m=>m[1]);
 for(const expected of page.refs){
  const matches=scripts.filter(src=>assetPath(src)===assetPath(expected));
  assert.deepEqual(matches,[expected],"Missing, duplicate or stale module: "+assetPath(expected));
 }
 for(const ref of assets.filter(ref=>!page.refs.includes(ref)))
  assert(!scripts.some(src=>assetPath(src)===assetPath(ref)),"Unexpected cross-workspace module");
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
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;size+=value.byteLength;if(size>limit)throw Error("Response exceeds bound");chunks.push(value);}}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const bytes=Buffer.concat(chunks);
 if(page){verifyHtml(bytes,page);return {path,http:200,verified:true,refs:page.refs.length};}
 const sha256=digest(bytes);assert.equal(sha256,digest(assetBytes(path)),"Published asset differs from reviewed source");
 return {path,http:200,verified:true,sha256};
}
async function selfTest(){
 for(const page of pages)verifyHtml(local(page.local),page);
 assert.match(assetBytes(swapOnly[1]).toString("utf8"),/from "\.\/base-market-preview\.mjs\?v=6"/);
 const mock=async(url,opts)=>{
  assert.equal(opts.method,"GET");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");
  assert.equal(opts.cache,"no-store");assert(opts.signal instanceof AbortSignal);
  assert(url.startsWith(origin+"/"));const path=url.slice(origin.length),page=pages.find(p=>p.path===path);
  assert(page||assets.includes(path));
  return new Response(page?local(page.local):assetBytes(path),{headers:{"content-type":page?"text/html":"application/javascript"}});
 };
 for(const path of [...pages.map(p=>p.path),...assets])assert.equal((await observe(path,mock)).verified,true);
 for(const page of pages){
  const html=local(page.local).toString("utf8"),ref=page.refs[0];
  for(const bad of [html.replace(ref,assetPath(ref)+"?v=0"),html+'<script src="'+ref+'"></script>',html.replace(ref,"/missing.js"),"x".repeat(1048577)])
   await assert.rejects(()=>observe(page.path,async()=>new Response(bad,{headers:{"content-type":"text/html"}})));
 }
 for(const ref of assets){
  await assert.rejects(()=>observe(ref,async()=>new Response("stale",{headers:{"content-type":"application/javascript"}})));
  await assert.rejects(()=>observe(ref,async()=>new Response(assetBytes(ref),{headers:{"content-type":"text/html"}})));
 }
 await assert.rejects(()=>observe("/unknown",mock));
 console.log("PASS: local HTML inventory, module identity, "+assets.length+" asset hashes and negative fixtures; no network requests.");
}
const args=process.argv.slice(2);
if(args.length===0||args.length===1&&args[0]==="--self-test")await selfTest();
else if(args.length===1&&args[0]==="--observe"){
 console.log("Observed at "+new Date().toISOString()+"; static GET-only evidence; not trading acceptance.");
 let failures=0;
 for(const path of [...pages.map(p=>p.path),...assets]){
  try{console.log(JSON.stringify(await observe(path)));}
  catch{failures++;console.log(JSON.stringify({path,verified:false,state:"missing, stale or unverified asset"}));}
 }
 if(failures)process.exitCode=1;
}else throw Error("Expected --self-test or explicit --observe");
