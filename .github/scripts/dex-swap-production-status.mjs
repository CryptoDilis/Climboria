import assert from "node:assert/strict";
import {isPublicPricingReady} from "../../dex/base-price-preview.mjs";
import {reviewedSwapProviderExpectation} from "./api-production-readiness.mjs";

const ORIGIN="https://climboria.fun";
const checks=[
 ["Swap health","https://api.climboria.fun/health"],
 ["Swap provider","https://api.climboria.fun/api/swap/provider-status"],
 ["DEX provider","https://api.climboria.fun/api/dex/provider-status"],
 ["Base pricing health","https://base-price.climboria.fun/health"]
];
const sha=v=>typeof v==="string"&&/^[0-9a-f]{40}$/.test(v);
function classify(name,status,j,expectedSwapEnabled){
 assert(j&&typeof j==="object"&&!Array.isArray(j),"Unexpected health schema");
 if(name==="Swap health"){
  assert.equal(j.service,"climboria-swap-proxy");
  assert.equal(j.execution,"disabled","Native execution must remain disabled");
  assert.equal(j.configured?.executionEnabled,false);
  if(status===200&&j.ok===true&&sha(j.deployedGitSha)&&j.configured.jupiterKey===true&&j.configured.rateLimiter===true&&j.configured.orderStore===true)return {state:"quote service configured; no quote tested",sha:j.deployedGitSha,ready:true};
  if(status===503&&j.ok===false)return {state:"not ready",sha:sha(j.deployedGitSha)?j.deployedGitSha:null,ready:false};
  throw Error("Inconsistent Swap health");
 }
 if(name==="Swap provider"||name==="DEX provider"){
  assert.equal(status,200);
  assert.equal(typeof expectedSwapEnabled,"boolean");
  assert.deepEqual(j,{enabled:name==="DEX provider"?false:expectedSwapEnabled},"Provider state differs from reviewed source");
  return {state:j.enabled?"runtime flag enabled; no wallet or trade tested":"runtime flag disabled",ready:true};
 }
 assert.equal(j.service,"climboria-base-price-preview");
 assert.equal(j.execution,"unsupported");
 if(status===200&&isPublicPricingReady(j))return {state:"indicative pricing configured; quota and prices untested",sha:j.deployedGitSha,ready:true};
 if((status===200||status===503)&&j.pricingDisabled===true&&j.publicPricingReady!==true)return {state:"pricing disabled or expired",sha:sha(j.deployedGitSha)?j.deployedGitSha:null,ready:false};
 if(status===503&&j.publicPricingReady!==true)return {state:"not ready",sha:sha(j.deployedGitSha)?j.deployedGitSha:null,ready:false};
 throw Error("Inconsistent Base pricing health");
}
async function probe(name,url,fetchImpl=fetch,expectedSwapEnabled=reviewedSwapProviderExpectation()){
 assert(checks.some(([n,u])=>n===name&&u===url),"Unreviewed endpoint");
 const signal=AbortSignal.timeout(10000);
 const res=await fetchImpl(url,{method:"GET",headers:{Origin:ORIGIN,Accept:"application/json"},redirect:"error",cache:"no-store",credentials:"omit",signal});
 assert.equal(res.headers.get("access-control-allow-origin"),ORIGIN,"Unexpected CORS");
 assert(/(?:^|,)\s*no-store\s*(?:,|$)/i.test(res.headers.get("cache-control")||""),"Missing no-store");
 assert(/^application\/json\b/i.test(res.headers.get("content-type")||""),"Unexpected content type");
 const reader=res.body?.getReader();assert(reader,"Missing response body");
 const chunks=[];let size=0;
 try{while(true){signal.throwIfAborted();const {done,value}=await reader.read();signal.throwIfAborted();if(done)break;assert(value instanceof Uint8Array);size+=value.byteLength;if(size>4096)throw Error("Response exceeds 4096 bytes");chunks.push(value);}}catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const j=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)));
 // A missing independent route must fail acceptance, not be interpreted as OFF.
 if(name==="DEX provider"&&res.status===404&&j?.error==="Not found")return {endpoint:name,http:404,state:"independent DEX status route missing",verified:false};
 return {endpoint:name,http:res.status,...classify(name,res.status,j,expectedSwapEnabled),verified:true};
}
async function selfTest(){
 const h={service:"climboria-swap-proxy",execution:"disabled",ok:true,deployedGitSha:"a".repeat(40),configured:{executionEnabled:false,jupiterKey:true,rateLimiter:true,orderStore:true}};
 const p={service:"climboria-base-price-preview",execution:"unsupported",deployedGitSha:"b".repeat(40),pricingDisabled:false,publicPricingReady:true,bindingsReady:true};
 assert.match(classify("Swap health",200,h).state,/configured/);
 assert.throws(()=>classify("Swap health",200,{...h,execution:"enabled"}));
 assert.throws(()=>classify("DEX provider",200,{enabled:true},true));
 assert.match(classify("Swap provider",200,{enabled:false},false).state,/disabled/);
 assert.match(classify("Base pricing health",200,p).state,/configured/);
 assert.match(classify("Base pricing health",503,{...p,pricingDisabled:true,publicPricingReady:false}).state,/expired/);
 assert.throws(()=>classify("Base pricing health",200,{...p,execution:"enabled"}));
 const headers={"access-control-allow-origin":ORIGIN,"cache-control":"no-store, max-age=0","content-type":"application/json"};
 const result=await probe(...checks[0],async(url,opts)=>{assert.equal(url,checks[0][1]);assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");assert.equal(opts.credentials,"omit");return new Response(JSON.stringify(h),{headers});});
 assert.equal(result.sha,h.deployedGitSha);
 await assert.rejects(()=>probe(...checks[0],async()=>new Response(JSON.stringify(h),{headers:{...headers,"access-control-allow-origin":"*"}})));
 await assert.rejects(()=>probe(...checks[0],async()=>new Response("x".repeat(4097),{headers})));
 const missing=await probe(...checks[2],async()=>new Response(JSON.stringify({error:"Not found"}),{status:404,headers}));
 assert.deepEqual(missing,{endpoint:"DEX provider",http:404,state:"independent DEX status route missing",verified:false});
 await assert.rejects(()=>probe(...checks[2],async()=>new Response(JSON.stringify({enabled:true}),{status:200,headers})));
 assert.throws(()=>classify("Swap provider",200,{enabled:false},true));
 assert.throws(()=>classify("Swap provider",200,{enabled:true},false));
 assert.throws(()=>classify("DEX provider",200,{enabled:false,unexpected:true},true));
 assert.equal(classify("Swap health",503,{...h,ok:false}).ready,false);
 assert.equal(classify("Base pricing health",503,{...p,pricingDisabled:true,publicPricingReady:false}).ready,false);
 assert.equal(classify("Base pricing health",503,{...p,publicPricingReady:false}).ready,false);
 assert.equal(classify("Base pricing health",200,p).ready,true);
 let calls=0;
 await assert.rejects(()=>probe("Swap health","https://example.invalid",async()=>{calls++;}));
 assert.equal(calls,0);
 console.log("Offline status probe self-test PASS; no network requests.");
}
const args=process.argv.slice(2);
if(args.length===0||args.length===1&&args[0]==="--self-test")await selfTest();
else if(args.length===1&&args[0]==="--observe"){
 let failures=0,notReady=0;
 const expectedSwapEnabled=reviewedSwapProviderExpectation();
 console.log("Observed at "+new Date().toISOString()+"; GET-only status evidence, not trading acceptance.");
 for(const [name,url] of checks){
  try{const result=await probe(name,url,fetch,expectedSwapEnabled);console.log(JSON.stringify(result));if(!result.verified)failures++;else if(result.ready===false)notReady++;}
  catch{failures++;console.log(JSON.stringify({endpoint:name,state:"unverified: request, safety gate or response validation failed"}));}
 }
 console.log(JSON.stringify({unverified:failures,notReady,releaseAccepted:false}));
 if(failures||notReady)process.exitCode=1;
}else throw Error("Expected --self-test or explicit --observe");
