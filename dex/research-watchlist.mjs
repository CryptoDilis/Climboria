// Browser-local research bookmarks. No wallet, quote, or provider calls.
import {canonicalWatchContract} from "./base-watchlist.mjs?v=2";
export const RESEARCH_KEY="climboria:dex:watchlist:research:v1";
const names=Object.freeze({"1":"Ethereum","56":"BNB Chain"});
export function researchIdentity(chain,address){
 const contract=canonicalWatchContract(address);
 return typeof chain==="string"&&Object.hasOwn(names,chain)&&contract?{chain,contract}:null;
}
export function researchLink(chain,address){
 const item=researchIdentity(chain,address);
 return item?"/swap/?chain=base&research="+item.chain+"&researchContract="+item.contract:null;
}
export function readResearch(storage){
 const raw=JSON.parse(storage.getItem(RESEARCH_KEY)??"[]");
 if(!Array.isArray(raw))throw Error("Invalid storage");
 const seen=new Set(),rows=[];
 for(const v of raw){const item=researchIdentity(v?.chain,v?.contract);if(!item)continue;const key=item.chain+":"+item.contract;if(!seen.has(key)){seen.add(key);rows.push(item);}}
 return {raw,rows};
}
export function changeResearch(storage,chain,address,remove=false){
 const item=researchIdentity(chain,address);if(!item)throw Error("Invalid research identity");
 const {raw,rows}=readResearch(storage),same=v=>{const x=researchIdentity(v?.chain,v?.contract);return x?.chain===item.chain&&x.contract===item.contract;};
 if(remove){storage.setItem(RESEARCH_KEY,JSON.stringify(raw.filter(v=>!same(v))));return;}
 if(rows.some(same))return;
 if(rows.length>=100)throw Error("Research watchlist full");
 storage.setItem(RESEARCH_KEY,JSON.stringify([item,...raw]));
}
export function initResearchWatchlist({doc=globalThis.document,scope=globalThis.window,storage}={}){
 const list=doc?.getElementById("researchWatchItems"),status=doc?.getElementById("researchWatchStatus"),form=doc?.getElementById("researchWatchForm"),chain=doc?.getElementById("researchWatchChain"),input=doc?.getElementById("researchWatchContract");
 if(!list||!status||!form||!chain||!input)return {ready:false};
 const store=()=>storage??scope.localStorage;
 function render(){
  list.replaceChildren();
  try{const {rows}=readResearch(store());if(!rows.length){list.textContent="No saved research contracts.";return;}
   for(const item of rows){const row=doc.createElement("div"),link=doc.createElement("a"),button=doc.createElement("button");row.className="watchlist-item";link.href=researchLink(item.chain,item.contract);link.textContent=names[item.chain]+" · "+item.contract.slice(0,8)+"…"+item.contract.slice(-6);link.title=item.contract+" · research only";button.type="button";button.textContent="×";button.setAttribute("aria-label","Remove "+names[item.chain]+" contract "+item.contract);button.addEventListener("click",()=>mutate(item.chain,item.contract,true));row.appendChild(link);row.appendChild(button);list.appendChild(row);}
  }catch{status.textContent="Research watchlist storage unavailable.";}
 }
 function mutate(c,a,remove=false){try{changeResearch(store(),c,a,remove);status.textContent=remove?"Research bookmark removed.":"Research bookmark saved on this browser. No trade prepared.";render();return true;}catch(e){status.textContent=e.message==="Research watchlist full"?"Research watchlist full. Remove a bookmark first.":"Invalid contract or research storage unavailable.";return false;}}
 form.addEventListener("submit",e=>{e.preventDefault();if(mutate(chain.value,input.value))input.value="";});
 scope?.addEventListener?.("storage",e=>{if(e.key===RESEARCH_KEY||e.key===null)render();});render();return {ready:true,render};
}
if(typeof document!=="undefined"&&typeof window!=="undefined")initResearchWatchlist();
