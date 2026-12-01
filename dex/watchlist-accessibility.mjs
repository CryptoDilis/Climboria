// Non-modal disclosure: no focus trap and no wallet/provider interaction.
export function initWatchlistAccessibility({doc=globalThis.document}={}){
 const get=id=>doc?.getElementById(id);
 const panel=get("watchlistPopover"),trigger=get("watchlistTrigger"),close=get("watchlistClose"),mobile=get("dexMobileWatchlist");
 if(!panel||!trigger||!close)return {ready:false};
 let opener=null;
 const visible=el=>!!el&&el.isConnected!==false&&(!el.getClientRects||el.getClientRects().length>0);
 function sync(){for(const el of [trigger,mobile])el?.setAttribute("aria-expanded",String(!panel.hidden));}
 function restore(){const target=[opener,trigger,mobile].find(visible);opener=null;target?.focus();}
 function onTrigger(){sync();if(!panel.hidden){if(!opener)opener=trigger;close.focus();}else restore();}
 trigger.addEventListener("click",onTrigger);
 mobile?.addEventListener("click",()=>{if(panel.hidden)opener=mobile;});
 close.addEventListener("click",()=>{sync();restore();});
 doc.addEventListener("keydown",event=>{
  if(event.key!=="Escape"||panel.hidden||event.defaultPrevented)return;
  const target=event.target;
  if(target!==trigger&&target!==mobile&&!panel.contains(target))return;
  event.preventDefault();close.click();
 });
 sync();return {ready:true};
}
if(typeof document!=="undefined")initWatchlistAccessibility();
