import test from "node:test";
import assert from "node:assert/strict";
import {BASE_PRICE_PREVIEW_ENABLED,BASE_PRICE_PREVIEW_ENDPOINT,previewIntent,parseBasePreviewAmount,previewLabels,initBasePricePreview,isPublicPricingReady,BASE_PRICE_HEALTH_ENDPOINT,BASE_PRICE_PREVIEW_MAX_AGE_MS} from "../../dex/base-price-preview.mjs";
const intent=previewIntent("buy","0.1");
const response={provider:"0x",chainId:8453,indicativeOnly:true,executable:false,sellToken:intent.sellToken,buyToken:intent.buyToken,requestedSellAmount:"100000",reportedSellAmount:"99850",estimatedBuyAmount:"29247834891471",providerMinBuyAmount:"28955356542556",fees:{zeroExFee:{amount:"150",token:intent.sellToken},integratorFee:null,gasFee:null},reportedNetworkFee:"1301007038488"};
test("exact decimal amounts and both directions",()=>{
 assert.equal(intent.sellAmount,"100000");assert.equal(previewIntent("sell","0.000000000000000001").sellAmount,"1");
 for(const bad of ["0","-1","1e3","1.0000001","01","NaN",""])assert.throws(()=>parseBasePreviewAmount(bad,6));
});
test("indicative response identifies exact tokens, raw input, fees, output and no execution",()=>{
 const labels=Object.fromEntries(previewLabels(intent,response));
 assert.equal(labels["Requested input"],"0.1 USDC");assert.equal(labels["Provider-reported sell amount"],"0.09985 USDC");assert.equal(labels["Estimated output"],"0.000029247834891471 WETH");assert.equal(labels["Provider fee"],"0.00015 USDC");
 for(const bad of [{chainId:1},{executable:true},{buyToken:intent.sellToken},{requestedSellAmount:"1"},{reportedSellAmount:"99849"},{providerMinBuyAmount:"9999999999999999"},{fees:{zeroExFee:null,integratorFee:null,gasFee:null}},{fees:{...response.fees,integratorFee:{amount:"1",token:intent.sellToken}}}])assert.throws(()=>previewLabels(intent,{...response,...bad}));
});
class El{constructor(){this.handlers={};this.value="";this.children=[];this.textContent="";this.disabled=false;}addEventListener(k,f){this.handlers[k]=f;}replaceChildren(){this.children=[];}append(n){this.children.push(n);}}
function fixture(options,network,view){const nodes=Object.fromEntries(["Form","Direction","Amount","Status","Result","Submit","Availability"].map(x=>["basePrice"+x,new El()]));const handlers={};const doc={defaultView:view,visibilityState:"visible",getElementById:id=>nodes[id],createElement:()=>new El(),documentElement:{dataset:network===undefined?{}:{climboriaSwapNetwork:network}},addEventListener:(name,fn)=>{handlers[name]=fn;}};nodes.basePriceDirection.value="buy";initBasePricePreview(doc,options);nodes.switchNetwork=chain=>{doc.documentElement.dataset.climboriaSwapNetwork=chain;handlers["climboria:managed-provider-pair-change"]?.();};nodes.visibilityReturn=()=>handlers.visibilitychange?.();return nodes;}
test("source defaults off and rejects unsafe endpoints",async()=>{
 assert.equal(BASE_PRICE_PREVIEW_ENABLED,false);assert.equal(BASE_PRICE_PREVIEW_ENDPOINT,null);
 let calls=0;for(const options of [{},{enabled:true,endpoint:"https://evil.example/v1/base/indicative-price"},{enabled:true,endpoint:"https://fakeclimboria.fun/v1/base/indicative-price"},{enabled:true,endpoint:"https://candidate.climboria.fun/v1/base/indicative-price"}]){
 const n=fixture({...options,fetchImpl:async()=>{calls++;throw Error("unexpected")}});n.basePriceAmount.value="0.1";await n.basePriceForm.handlers.submit({preventDefault(){}});assert.equal(n.basePriceSubmit.disabled,true);assert.equal(n.basePriceResult.children.length,0);}
 assert.equal(calls,0);
});
test("mocked approved endpoint uses only GET and ignores stale results",async()=>{
 let resume;const urls=[];
 const n=fixture({enabled:true,endpoint:"https://base-price.climboria.fun/v1/base/indicative-price",fetchImpl:async(url,opts)=>{urls.push(url);assert.equal(opts.method,"GET");assert.equal(opts.credentials,"omit");return new Promise(r=>resume=r);}});
 n.basePriceAmount.value="0.1";const pending=n.basePriceForm.handlers.submit({preventDefault(){}});n.basePriceAmount.handlers.input();resume(new Response(JSON.stringify(response)));await pending;assert.equal(n.basePriceResult.children.length,0);
 const next=n.basePriceForm.handlers.submit({preventDefault(){}});resume(new Response(JSON.stringify(response)));await next;
 assert.ok(n.basePriceResult.children.some(x=>x.textContent==="Provider fee: 0.00015 USDC"));
 const receiptRows=n.basePriceResult.children.filter(x=>x.textContent.startsWith("Received locally (UTC): "));
 assert.equal(receiptRows.length,1);
 const receiptMatch=/^Received locally \(UTC\): (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z) — not a provider update time\.$/.exec(receiptRows[0].textContent);
 assert.ok(receiptMatch);
 assert.ok(Math.abs(Date.now()-Date.parse(receiptMatch[1]))<5000);

 assert.deepEqual(Object.fromEntries(new URL(urls[0]).searchParams),{chainId:"8453",sellToken:intent.sellToken,buyToken:intent.buyToken,sellAmount:"100000"});
 n.basePriceDirection.handlers.change();assert.equal(n.basePriceAmount.value,"");assert.equal(n.basePriceResult.children.length,0);
});

test("historical observed 0x mainnet prices render both directions with exact fee decimals",()=>{
 // Sanitized observations from authorized GitHub run 45343281347, 2026-11-24.
 // Fixtures only, never current prices and never displayed without a new response.
 const buy={...response,reportedSellAmount:"100000",estimatedBuyAmount:"58733120001805",providerMinBuyAmount:"58145788801787",reportedNetworkFee:"2469512719809"};
 const buyRows=Object.fromEntries(previewLabels(intent,buy));
 assert.equal(buyRows["Estimated output"],"0.000058733120001805 WETH");
 assert.equal(buyRows["Provider fee"],"0.00015 USDC");
 const sellIntent=previewIntent("sell","0.0001");
 const sell={...response,sellToken:sellIntent.sellToken,buyToken:sellIntent.buyToken,requestedSellAmount:"100000000000000",reportedSellAmount:"100000000000000",estimatedBuyAmount:"169696",providerMinBuyAmount:"167999",fees:{zeroExFee:{amount:"255",token:sellIntent.buyToken},integratorFee:null,gasFee:null},reportedNetworkFee:"2278262247394"};
 const rows=Object.fromEntries(previewLabels(sellIntent,sell));
 assert.equal(rows["Estimated output"],"0.169696 USDC");
 assert.equal(rows["Provider fee"],"0.000255 USDC");
 assert.equal(rows["Reported network fee"],"0.000002278262247394 ETH (estimate)");
});
test("duplicate submit is ignored; quota and disabled response never trigger retry or expose raw errors",async()=>{
 let calls=0,resume;
 const n=fixture({enabled:true,endpoint:"https://base-price.climboria.fun/v1/base/indicative-price",fetchImpl:async()=>{calls++;return new Promise(r=>resume=r);}});
 n.basePriceAmount.value="0.1";
 const submit=()=>n.basePriceForm.handlers.submit({preventDefault(){}});
 const first=submit();await submit();assert.equal(calls,1);
 resume(new Response("private provider message",{status:429}));await first;
 assert.equal(n.basePriceStatus.textContent,"Pricing request limit reached. Try again later.");
 assert.equal(n.basePriceResult.children.length,0);assert.equal(n.basePriceSubmit.disabled,false);
 const second=submit();resume(new Response("private provider message",{status:503}));await second;
 assert.equal(n.basePriceStatus.textContent,"Base pricing is temporarily unavailable. No transaction prepared.");
 assert.equal(calls,2);assert.equal(n.basePriceResult.children.length,0);
});

const readyHealth={service:"climboria-base-price-preview",deployedGitSha:"a".repeat(40),pricingDisabled:false,publicPricingReady:true,bindingsReady:true,execution:"unsupported"};
test("health only accepts explicitly ready public pricing with exact service identity",()=>{
 assert.equal(isPublicPricingReady(readyHealth),true);
 for(const bad of [{publicPricingReady:undefined},{publicPricingReady:false},{pricingDisabled:true},{bindingsReady:false},{execution:"enabled"},{service:"unknown"},{deployedGitSha:"bad"}])assert.equal(isPublicPricingReady({...readyHealth,...bad}),false);
});
test("browser health gate never spends provider quota until explicit availability and submit",async()=>{
 const calls=[];let ready=false;
 const n=fixture({healthGated:true,fetchImpl:async(url,options)=>{
  calls.push(url);assert.equal(options.method,"GET");assert.equal(options.credentials,"omit");
  if(url===BASE_PRICE_HEALTH_ENDPOINT)return new Response(JSON.stringify(ready?readyHealth:{...readyHealth,publicPricingReady:false}),{status:ready?200:503});
  return new Response(JSON.stringify(response));
 }});
 n.basePriceAmount.value="0.1";const submit=()=>n.basePriceForm.handlers.submit({preventDefault(){}});
 assert.deepEqual(calls,[]);assert.equal(n.basePriceSubmit.disabled,true);await submit();assert.deepEqual(calls,[]);
 await n.basePriceAvailability.handlers.click();assert.deepEqual(calls,[BASE_PRICE_HEALTH_ENDPOINT]);assert.equal(n.basePriceSubmit.disabled,true);
 ready=true;await n.basePriceAvailability.handlers.click();assert.equal(n.basePriceSubmit.disabled,false);
 await submit();assert.equal(calls.length,4);assert.equal(calls[2],BASE_PRICE_HEALTH_ENDPOINT);assert.ok(calls[3].startsWith("https://base-price.climboria.fun/v1/base/indicative-price?"));assert.ok(n.basePriceResult.children.length>0);
 ready=false;await submit();assert.equal(calls.length,5);assert.equal(n.basePriceSubmit.disabled,true);assert.equal(n.basePriceResult.children.length,0);
});
test("health transport failure or malformed response never activates pricing",async()=>{
 for(const fetchImpl of [async()=>{throw Error("network")},async()=>new Response("invalid json"),async()=>new Response("x".repeat(4097))]){
  const n=fixture({healthGated:true,fetchImpl});
  await n.basePriceAvailability.handlers.click();assert.equal(n.basePriceSubmit.disabled,true);assert.equal(n.basePriceResult.children.length,0);
 }
});

test("leaving Base cancels pending availability and requires fresh explicit check on return",async()=>{
 let resume,signal;const calls=[];
 const n=fixture({healthGated:true,fetchImpl:async(url,opts)=>{calls.push(url);signal=opts.signal;return new Promise(r=>resume=r);}},"base");
 const pending=n.basePriceAvailability.handlers.click();
 n.switchNetwork("solana");assert.equal(signal.aborted,true);assert.equal(n.basePriceAvailability.disabled,true);
 await n.basePriceAvailability.handlers.click();await n.basePriceForm.handlers.submit({preventDefault(){}});
 assert.deepEqual(calls,[BASE_PRICE_HEALTH_ENDPOINT]);
 n.switchNetwork("base");assert.equal(n.basePriceSubmit.disabled,true);assert.equal(n.basePriceAvailability.disabled,false);
 const stale=resume;const current=n.basePriceAvailability.handlers.click();const latest=resume;
 stale(new Response(JSON.stringify(readyHealth)));await pending;
 assert.equal(n.basePriceSubmit.disabled,true);assert.equal(n.basePriceAvailability.disabled,true);
 latest(new Response(JSON.stringify(readyHealth)));await current;assert.equal(n.basePriceSubmit.disabled,false);
 n.switchNetwork("solana");n.switchNetwork("base");assert.equal(n.basePriceSubmit.disabled,true);
});
test("leaving Base fences a pending pricing request and blocks hidden requests",async()=>{
 let resume,signal;const calls=[];
 const n=fixture({healthGated:true,fetchImpl:async(url,opts)=>{calls.push(url);signal=opts.signal;if(url===BASE_PRICE_HEALTH_ENDPOINT)return new Response(JSON.stringify(readyHealth));return new Promise(r=>resume=r);}},"base");
 await n.basePriceAvailability.handlers.click();n.basePriceAmount.value="0.1";
 const pending=n.basePriceForm.handlers.submit({preventDefault(){}});
 for(let i=0;i<10&&!resume;i++)await new Promise(r=>setImmediate(r));
 assert.equal(typeof resume,"function");n.switchNetwork("solana");assert.equal(signal.aborted,true);
 resume(new Response(JSON.stringify(response)));await pending;
 assert.equal(n.basePriceResult.children.length,0);assert.equal(n.basePriceSubmit.disabled,true);
 await n.basePriceForm.handlers.submit({preventDefault(){}});assert.equal(calls.length,3);
 n.switchNetwork("base");assert.equal(n.basePriceSubmit.disabled,true);
});

test("local expiry clears validated estimate without refresh and stale timer cannot erase a newer result",async()=>{
 let time=100000,calls=0,sequence=0;
 const timers=new Map(),events={};
 const view={setTimeout(fn,delay){assert.equal(delay,BASE_PRICE_PREVIEW_MAX_AGE_MS);timers.set(++sequence,fn);return sequence;},clearTimeout(id){timers.delete(id);},addEventListener(name,fn){events[name]=fn;}};
 const n=fixture({enabled:true,endpoint:"https://base-price.climboria.fun/v1/base/indicative-price",now:()=>time,fetchImpl:async()=>{calls++;return new Response(JSON.stringify(response));}},"base",view);
 const submit=()=>n.basePriceForm.handlers.submit({preventDefault(){}});
 n.basePriceAmount.value="0.1";await submit();
 assert.ok(n.basePriceResult.children.length>0);assert.equal(timers.size,1);
 const stale=[...timers.values()][0];
 time+=29999;events.focus();assert.ok(n.basePriceResult.children.length>0);
 time++;n.visibilityReturn();assert.equal(n.basePriceResult.children.length,0);assert.match(n.basePriceStatus.textContent,/Request a fresh indicative price manually/);assert.equal(calls,1);assert.equal(n.basePriceSubmit.disabled,false);assert.equal(timers.size,0);
 await submit();stale();assert.ok(n.basePriceResult.children.length>0);
 time+=30000;[...timers.values()][0]();assert.equal(n.basePriceResult.children.length,0);assert.equal(calls,2);
 await submit();time+=30000;events.pageshow();assert.equal(n.basePriceResult.children.length,0);assert.equal(calls,3);
 await submit();n.basePriceAmount.handlers.input();assert.equal(timers.size,0);assert.equal(n.basePriceResult.children.length,0);
 await submit();n.switchNetwork("solana");assert.equal(timers.size,0);assert.equal(n.basePriceResult.children.length,0);assert.equal(n.basePriceSubmit.disabled,true);assert.equal(calls,5);
});
