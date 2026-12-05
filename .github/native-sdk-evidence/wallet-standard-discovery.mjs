// Isolated evidence only; no connect, sign, submit, or production imports.
import { encodeBase58 } from "../../dex/swap-proxy/src/transaction-validation.mjs";
const CHAIN="solana:mainnet", SIGN="solana:signTransaction", EVENTS="standard:events", VERSION="1.0.0";
const has=(a,v)=>Array.isArray(a)&&a.includes(v);
function eligible(wallet,account){
  try {
    const f=wallet.features[SIGN], e=wallet.features[EVENTS];
    return wallet.version===VERSION && has(wallet.accounts,account) &&
      account.publicKey instanceof Uint8Array && account.publicKey.length===32 &&
      encodeBase58(account.publicKey)===account.address &&
      has(wallet.chains,CHAIN)&&has(account.chains,CHAIN)&&has(account.features,SIGN)&&
      f.version===VERSION&&typeof f.signTransaction==="function"&&has(f.supportedTransactionVersions,0)&&
      e.version===VERSION&&typeof e.on==="function";
  } catch { return false; }
}
export function createDiscovery(target){
  if(!target || typeof target.addEventListener!=="function" || typeof target.dispatchEvent!=="function")
    throw new TypeError("Explicit browser event target required");
  const wallets=new Set(), sessions=new Set();
  let closed=false;
  const invalidate=(wallet)=>{for(const session of [...sessions]) if(!wallet||session.wallet===wallet) session.close();};
  function register(...items){
    if(closed)return ()=>{};
    const added=[...new Set(items)].filter(w=>w&&typeof w==="object"&&!wallets.has(w));
    for(const w of added)wallets.add(w);
    let active=true;
    return ()=>{if(!active)return;active=false;for(const w of added){wallets.delete(w);invalidate(w);}};
  }
  const api=Object.freeze({register});
  const listener=event=>{try{if(!closed&&typeof event.detail==="function")event.detail(api);}catch{/* malformed announcement */}};
  target.addEventListener("wallet-standard:register-wallet",listener);
  try {
    const ready=new Event("wallet-standard:app-ready");
    Object.defineProperty(ready,"detail",{value:api});
    target.dispatchEvent(ready);
  } catch(error){closed=true;wallets.clear();target.removeEventListener("wallet-standard:register-wallet",listener);throw error;}
  return Object.freeze({
    list(){return Object.freeze([...wallets].flatMap(wallet=>{try{return Array.isArray(wallet.accounts)?wallet.accounts.filter(a=>eligible(wallet,a)).map(account=>Object.freeze({wallet,account})):[];}catch{return [];}}));},
    select(wallet,account){
      if(closed||!wallets.has(wallet)||!eligible(wallet,account)||closed||!wallets.has(wallet))throw new Error("Ineligible wallet account");
      const e=wallet.features[EVENTS], on=e.on, sign=wallet.features[SIGN].signTransaction, address=account.address;
      if(closed||!wallets.has(wallet))throw new Error("Wallet context changed before subscription");
      let active=true, off;
      const session={wallet,close(){if(!active)return;active=false;sessions.delete(session);if(typeof off==="function"){try{off();}catch{/* already invalid */}}}};
      sessions.add(session);
      try{
        off=on.call(e,"change",()=>session.close());
        if(typeof off!=="function")throw new Error("Missing unsubscribe");
        if(!active){try{off();}catch{} throw new Error("Wallet changed during subscription");}
      }catch(error){session.close();throw error;}
      function isCurrent(){
        if(!active)return false;
        try {
          if(!closed&&wallets.has(wallet)&&eligible(wallet,account)&&account.address===address&&wallet.features[EVENTS].on===on&&wallet.features[SIGN].signTransaction===sign&&active&&!closed&&wallets.has(wallet))return true;
        }catch{/* fail closed */}
        session.close();
        return false;
      }
      if(!isCurrent()){session.close();throw new Error("Wallet context changed");}
      return Object.freeze({wallet,account,isCurrent,close:()=>session.close()});
    },
    close(){if(closed)return;closed=true;target.removeEventListener("wallet-standard:register-wallet",listener);invalidate();wallets.clear();}
  });
}
