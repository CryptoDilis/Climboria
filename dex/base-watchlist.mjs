// Browser-local Base ERC-20 watchlist. Separate from existing Solana mint storage.
// No provider requests, wallet calls, or executable trades.
export const BASE_WATCHLIST_KEY="climboria:dex:watchlist:base:v1";
const MAX=100;
export function canonicalWatchContract(value){
 return typeof value==="string"&&/^0x[0-9a-f]{40}$/i.test(value.trim())&&!/^0x(?:0{40}|e{40})$/i.test(value.trim())?value.trim().toLowerCase():null;
}
export function normalizeBaseWatchlist(value){
 if(!Array.isArray(value))return [];
 const result=[];
 for(const raw of value){const address=canonicalWatchContract(raw);if(address&&!result.includes(address))result.push(address);if(result.length===MAX)break;}
 return result;
}
export function baseWatchLink(address){
 const contract=canonicalWatchContract(address);
 return contract?"/swap/?chain=base&contract="+encodeURIComponent(contract):null;
}
export function initBaseWatchlist({doc=globalThis.document,scope=globalThis.window,storage}={}){
 const get=id=>doc?.getElementById(id);
 const form=get("baseWatchForm"),input=get("baseWatchContract"),list=get("baseWatchItems"),status=get("baseWatchStatus");
 if(!form||!input||!list||!status)return {ready:false};
 function store(){return storage??scope.localStorage;}
 function read(){return normalizeBaseWatchlist(JSON.parse(store().getItem(BASE_WATCHLIST_KEY)||"[]"));}
 function render(){
  list.replaceChildren();
  let rows;try{rows=read();}catch{status.textContent="Base watchlist storage unavailable.";return;}
  if(!rows.length){const p=doc.createElement("p");p.textContent="No saved Base contracts.";list.appendChild(p);return;}
  for(const address of rows){
   const row=doc.createElement("div");row.className="watchlist-item";
   const link=doc.createElement("a");link.href=baseWatchLink(address);link.title="Base ERC-20 · "+address;link.textContent="Base · "+address.slice(0,8)+"…"+address.slice(-6);
   const remove=doc.createElement("button");remove.type="button";remove.textContent="×";remove.setAttribute("aria-label","Remove Base contract "+address);
   remove.addEventListener("click",()=>{try{store().setItem(BASE_WATCHLIST_KEY,JSON.stringify(read().filter(x=>x!==address)));status.textContent="Base contract removed.";render();}catch{status.textContent="Base watchlist storage unavailable.";}});
   row.appendChild(link);row.appendChild(remove);list.appendChild(row);
  }
 }
 function save(raw){
  const address=canonicalWatchContract(raw);
  if(!address){status.textContent="Enter an exact Base ERC-20 contract (0x + 40 hex characters).";return;}
  try{const rows=read();if(rows.includes(address)){status.textContent="Base contract already saved.";return;}
   if(rows.length>=MAX){status.textContent="Base watchlist is full. Remove a contract before adding another.";return;}
   store().setItem(BASE_WATCHLIST_KEY,JSON.stringify([address,...rows]));status.textContent="Base contract saved on this browser.";render();return true;
  }catch{status.textContent="Base watchlist storage unavailable.";}
  return false;
 }
 form.addEventListener("submit",event=>{event.preventDefault();if(save(input.value))input.value="";});
 // Delegation works for refreshed desktop rows and dynamically rendered mobile cards.
 doc.addEventListener?.("click",event=>{
  const button=event.target?.closest?.("button[data-save-base-contract]");
  if(!button)return;
  event.preventDefault();
  const panel=get("watchlistPopover");
  if(panel?.hidden)get("watchlistTrigger")?.click();
  save(button.dataset.saveBaseContract);
 });
 scope?.addEventListener?.("storage",event=>{if(event.key===BASE_WATCHLIST_KEY||event.key===null)render();});
 render();return {ready:true,render};
}
if(typeof document!=="undefined"&&typeof window!=="undefined")initBaseWatchlist();
