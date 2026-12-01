// Public static asset delivery evidence only; never a trade or price request.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
const origin="https://climboria.fun";
const modulePath="/dex/base-price-preview.mjs?v=3";
const checks=[["DEX HTML",origin+"/dex/"],["Swap HTML",origin+"/swap/"],["Base pricing module",origin+modulePath]];
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const expectedHash=digest(readFileSync(new URL("../../dex/base-price-preview.mjs",import.meta.url)));
function verifyHtml(bytes){
 const html=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 const scripts=[...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)].map(m=>m[1]);
 const refs=scripts.filter(s=>s.includes("/dex/base-price-preview.mjs"));
 assert.deepEqual(refs,[modulePath],"Expected exactly one current pricing module reference");
}
async function observe(name,url,fetchImpl=fetch){
 const module=name==="Base pricing module";
 const limit=module?65536:1048576;
 const res=await fetchImpl(url,{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(12000)});
 assert.equal(res.status,200,"Unexpected asset HTTP status");
 const type=res.headers.get("content-type")||"";
 assert(module?/^(?:text|application)\/(?:java|ecma)script\b/i.test(type):/^text\/html\b/i.test(type),"Unexpected asset content type");
 const reader=res.body?.getReader();assert(reader,"Missing body");
 let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw Error("Asset exceeds bounded size");}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=Buffer.concat(chunks);
 if(module){const sha256=digest(bytes);assert.equal(sha256,expectedHash,"Published module differs from reviewed module");return {asset:name,http:200,sha256,verified:true};}
 verifyHtml(bytes);return {asset:name,http:200,moduleReference:modulePath,verified:true};
}
async function selfTest(){
 const html='<html><script type="module" src="'+modulePath+'"></script></html>';
 const local=readFileSync(new URL("../../dex/base-price-preview.mjs",import.meta.url));
 const mock=async(url,opts)=>{assert(checks.some(c=>c[1]===url));assert.equal(opts.method,"GET");assert.equal(opts.credentials,"omit");assert.equal(opts.redirect,"error");return url.endsWith(modulePath)?new Response(local,{headers:{"content-type":"application/javascript"}}):new Response(html,{headers:{"content-type":"text/html"}});};
 for(const args of checks)assert.equal((await observe(...args,mock)).verified,true);
 for(const bad of [html.replace("v=3","v=2"),html+html,"<html></html>","x".repeat(1048577)])await assert.rejects(()=>observe(...checks[0],async()=>new Response(bad,{headers:{"content-type":"text/html"}})));
 await assert.rejects(()=>observe(...checks[2],async()=>new Response("stale",{headers:{"content-type":"application/javascript"}})));
 await assert.rejects(()=>observe(...checks[2],async()=>new Response(local,{headers:{"content-type":"text/html"}})));
 console.log("PASS published asset probe fixtures; no network requests.");
}
if(process.argv.includes("--self-test"))await selfTest();
else{
 let failures=0;
 console.log("Observed at "+new Date().toISOString()+"; static asset delivery only.");
 for(const args of checks){try{console.log(JSON.stringify(await observe(...args)));}catch{failures++;console.log(JSON.stringify({asset:args[0],verified:false,state:"missing, stale or unverified asset"}));}}
 if(failures)process.exitCode=1;
}
