import {createDiscovery} from "./wallet-standard-discovery.mjs";
import {encodeBase58} from "../../dex/swap-proxy/src/transaction-validation.mjs";
const output=document.getElementById("result");
const assert=(ok,label)=>{if(!ok)throw new Error(label);};
function mock(){
 const key=new Uint8Array(32);key[0]=7;
 const account={address:encodeBase58(key),publicKey:key,chains:["solana:mainnet"],features:["solana:signTransaction"]};
 const listeners=new Set();
 const sign=()=>{throw new Error("Discovery must never sign");};
 const on=(event,fn)=>{assert(event==="change","event name");listeners.add(fn);return()=>listeners.delete(fn);};
 const wallet={version:"1.0.0",accounts:[account],chains:["solana:mainnet"],get features(){return {
  "standard:events":{version:"1.0.0",on},
  "solana:signTransaction":{version:"1.0.0",supportedTransactionVersions:[0],signTransaction:sign}
 };}};
 return {wallet,account,listeners,change(){for(const fn of [...listeners])fn({accounts:wallet.accounts});}};
}
function announce(w){let off;window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet",{detail:api=>{off=api.register(w);}}));return off;}
let discovery;
try{
 const early=mock(),late=mock();let unregisterEarly;
 window.addEventListener("wallet-standard:app-ready",e=>{unregisterEarly=e.detail.register(early.wallet);},{once:true});
 discovery=createDiscovery(window);
 assert(discovery.list().length===1,"early registration");
 const unregisterLate=announce(late.wallet);
 assert(typeof unregisterLate==="function"&&discovery.list().length===2,"late registration");
 announce(late.wallet)();assert(discovery.list().length===2,"duplicate ownership");
 const a=discovery.select(early.wallet,early.account),b=discovery.select(late.wallet,late.account);
 assert(a.isCurrent()&&b.isCurrent(),"initial sessions");
 early.wallet.accounts=[];early.change();early.wallet.accounts=[early.account];
 assert(!a.isCurrent()&&b.isCurrent(),"account change isolation");
 assert(early.listeners.size===0,"early cleanup");
 unregisterEarly();assert(discovery.list().length===1,"unregister early");
 late.wallet.accounts=[];assert(!b.isCurrent(),"silent disconnect");late.wallet.accounts=[late.account];
 assert(!b.isCurrent()&&late.listeners.size===0,"irreversible invalidation");
 const c=discovery.select(late.wallet,late.account);
 unregisterLate();assert(!c.isCurrent()&&late.listeners.size===0,"unregister invalidation");
 discovery.close();assert(announce(late.wallet)===undefined&&discovery.list().length===0,"closed registry");
 output.textContent="Browser mock discovery passed";
 output.dataset.status="passed";
}catch(error){output.textContent=String(error);output.dataset.status="failed";}
finally{discovery?.close();}
