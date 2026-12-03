// Secondary EVM research only. Never switches wallet or Swap network.
import {canonicalBaseAddress,baseMarketUrl,parseEvmMarketPairs,readEvmMarketResponse,marketCooldownSeconds,noteMarketRateLimit,marketCooldownMessage} from "./base-market-preview.mjs?v=7";
const CHAINS=Object.freeze({"1":{id:1,name:"Ethereum",provider:"ethereum"},"56":{id:56,name:"BNB Chain",provider:"bsc"}});
export function initSecondaryEvmResearch({doc=globalThis.document,scope=globalThis.window,fetchImpl=scope?.fetch?.bind(scope)}={}){
 const get=id=>doc?.getElementById(id);
 const panel=get("secondaryEvmResearch"),form=get("secondaryEvmForm"),chain=get("secondaryEvmChain"),input=get("secondaryEvmContract"),status=get("secondaryEvmStatus"),results=get("secondaryEvmResults");
 if(!panel||!form||!chain||!input||!status||!results||typeof fetchImpl!=="function")return {ready:false};
 let seq=0,active=null,activeKey=null;
 const visible=()=>doc.documentElement.dataset.climboriaSwapNetwork==="base";
 const selected=()=>Object.hasOwn(CHAINS,chain.value)?CHAINS[chain.value]:null;
 function clear(message){++seq;active?.abort();active=null;activeKey=null;results.replaceChildren();status.textContent=message;}
 function sync(){panel.hidden=!visible();if(!visible()){panel.open=false;input.value="";clear("Select Base market workspace to access secondary research.");}}
 function changeChain(){input.value="";clear("Enter an exact contract on the selected research network.");}
 chain.addEventListener("change",changeChain);
 input.addEventListener("input",()=>clear("Contract changed. Select Find pools to request current data."));
 form.addEventListener("submit",async event=>{
  event.preventDefault();const network=selected(),contract=canonicalBaseAddress(input.value);
  const key=network&&contract?network.id+":"+contract:null;
  if(visible()&&key&&active&&activeKey===key)return;
  clear("Checking provider market data…");
  if(!visible()||!network||!contract){status.textContent="Select an available research network and enter its exact 0x-prefixed contract.";return;}
  const cooldown=marketCooldownSeconds(scope);if(cooldown){status.textContent=marketCooldownMessage(cooldown);return;}
  const request=seq,controller=new AbortController();active=controller;activeKey=key;
  const current=()=>request===seq&&visible()&&selected()===network&&canonicalBaseAddress(input.value)===contract;
  const timer=scope.setTimeout(()=>controller.abort(),10000);
  try{
   const response=await fetchImpl(baseMarketUrl(contract),{method:"GET",redirect:"error",credentials:"omit",cache:"no-store",headers:{accept:"application/json"},signal:controller.signal});
   if(current()&&!controller.signal.aborted)noteMarketRateLimit(scope,response);
   const data=await readEvmMarketResponse(response,controller.signal);
   if(!current())return;
   if(controller.signal.aborted)throw Error("Provider lookup timed out");
   if(!Array.isArray(data?.pairs))throw Error("Invalid provider schema");
   const rows=parseEvmMarketPairs(data,contract,network.id);
   for(const row of rows){
    const card=doc.createElement("article");card.className="base-market-pair";
    const title=doc.createElement("h4");title.textContent=row.symbol+" / "+row.quoteSymbol+" · "+row.venue;card.appendChild(title);
    const proof=doc.createElement("p");proof.className="base-market-contract";proof.textContent=network.name+" · Chain "+network.id+" · Contract "+contract+" · Pool "+row.pairAddress;card.appendChild(proof);
    const fmt=n=>n===null?"Unavailable":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:2,maximumFractionDigits:n<1?8:2}).format(n);
    const metrics=doc.createElement("p");metrics.className="base-market-metrics";metrics.textContent="Token USD price: "+fmt(row.priceUsd)+" · Liquidity: "+fmt(row.liquidityUsd)+" · 24h volume: "+fmt(row.volume24hUsd);card.appendChild(metrics);
    const link=doc.createElement("a");link.href="https://dexscreener.com/"+network.provider+"/"+row.pairAddress;link.target="_blank";link.rel="noopener noreferrer";link.referrerPolicy="no-referrer";link.textContent="Inspect exact pool on DexScreener";card.appendChild(link);results.appendChild(card);
   }
   status.textContent=rows.length?"Found "+rows.length+" "+network.name+" pool(s). Provider observations only; no quote or trade.":"No matching liquid pools on "+network.name+". No price inferred.";
  }catch{if(current()){results.replaceChildren();const cooldown=marketCooldownSeconds(scope);status.textContent=cooldown?marketCooldownMessage(cooldown):network.name+" market data unavailable. No quote or trade prepared.";}}
  finally{scope.clearTimeout(timer);if(request===seq){active=null;activeKey=null;}}
 });
 doc.addEventListener?.("climboria:managed-provider-pair-change",sync);
 scope.addEventListener?.("pagehide",()=>{if(active)clear("Market lookup canceled. Select Find pools to request current data.");});
 scope.addEventListener?.("popstate",()=>scope.setTimeout(sync,0));
 sync();
 // Explicit research-only entry links never alter Swap network, prefill
 // an unvalidated contract, request provider data, or connect a wallet.
 const params=new URLSearchParams(scope.location?.search||"");
 const requested=params.get("research");
 if(visible()&&params.get("chain")==="base"&&requested!==null&&Object.hasOwn(CHAINS,requested)){
  chain.value=requested;input.value=canonicalBaseAddress(params.get("researchContract"))||"";panel.open=true;
  status.textContent=input.value?"Saved research contract loaded. Select Find pools to request current data.":"Enter an exact contract on the selected research network.";
 }
 return {ready:true,sync};
}
if(typeof document!=="undefined"&&typeof window!=="undefined")initSecondaryEvmResearch();
