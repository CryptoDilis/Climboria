import test from "node:test";
import assert from "node:assert/strict";
import {makeFixture} from "../../dex/swap-proxy/test/solana-v0-fixture.mjs";
import {prepareByteCandidate} from "./wallet-standard-byte-candidate.mjs";
import {createDiscovery} from "./wallet-standard-discovery.mjs";
import {encodeBase58} from "../../dex/swap-proxy/src/transaction-validation.mjs";
function fixture(key=new Uint8Array(32)){
 const target=new EventTarget(), listeners=new Set();
 const account={address:encodeBase58(key),publicKey:key,chains:["solana:mainnet"],features:["solana:signTransaction"]};
 const wallet={version:"1.0.0",accounts:[account],chains:["solana:mainnet"],features:{
 "solana:signTransaction":{version:"1.0.0",supportedTransactionVersions:[0],signTransaction(){throw Error("must not sign");}},
 "standard:events":{version:"1.0.0",on(event,cb){assert.equal(event,"change");listeners.add(cb);return()=>listeners.delete(cb);}}}};
 let unregister;
 target.addEventListener("wallet-standard:app-ready",e=>{unregister=e.detail.register(wallet);});
 const discovery=createDiscovery(target);
 return {target,wallet,account,discovery,listeners,unregister,change(){for(const cb of [...listeners])cb({accounts:wallet.accounts});}};
}
test("early and late announcements, identity deduplication, cleanup",()=>{
 const x=fixture();assert.equal(x.discovery.list().length,1);
 const e=new Event("wallet-standard:register-wallet");Object.defineProperty(e,"detail",{value:api=>api.register(x.wallet)});
 x.target.dispatchEvent(e);assert.equal(x.discovery.list().length,1);
 const s=x.discovery.select(x.wallet,x.account);assert.equal(s.isCurrent(),true);
 x.unregister();assert.equal(s.isCurrent(),false);assert.equal(x.listeners.size,0);
 x.target.dispatchEvent(e);assert.equal(x.discovery.list().length,1);x.discovery.close();assert.equal(x.discovery.list().length,0);
});
test("change and disconnect invalidate irreversibly, even after restoration",()=>{
 for(const mutate of [x=>{x.wallet.accounts=[];},x=>{x.wallet.chains=[];},x=>{}]){
 const x=fixture(),s=x.discovery.select(x.wallet,x.account);mutate(x);x.change();
 x.wallet.accounts=[x.account];x.wallet.chains=["solana:mainnet"];
 assert.equal(s.isCurrent(),false);assert.equal(x.listeners.size,0);x.discovery.close();}
});
test("silent disconnect, replaced method, unsupported feature and explicit close",()=>{
 const x=fixture(),s=x.discovery.select(x.wallet,x.account);x.wallet.accounts=[];assert.equal(s.isCurrent(),false);
 x.wallet.accounts=[x.account];x.wallet.features["solana:signTransaction"].signTransaction=()=>{};assert.equal(s.isCurrent(),false);
 x.discovery.close();assert.equal(x.listeners.size,0);
 const y=fixture();delete y.wallet.features["standard:events"];assert.equal(y.discovery.list().length,0);
 assert.throws(()=>y.discovery.select(y.wallet,y.account));y.discovery.close();
});
test("synchronous event during subscription fails closed",()=>{
 const x=fixture();let cleaned=0;x.wallet.features["standard:events"].on=(_,cb)=>{cb({});return()=>cleaned++;};
 assert.throws(()=>x.discovery.select(x.wallet,x.account),/changed/);assert.equal(cleaned,1);x.discovery.close();
});

test("observed silent disconnect cannot revive even when account returns",()=>{
 const x=fixture(),s=x.discovery.select(x.wallet,x.account);x.wallet.accounts=[];
 assert.equal(s.isCurrent(),false);assert.equal(x.listeners.size,0);
 x.wallet.accounts=[x.account];assert.equal(s.isCurrent(),false);x.discovery.close();
});
test("discovered session guards signing before and during mock wallet prompt",async()=>{
 for(const mode of ["valid","before","during","unregister"]){
  const f=makeFixture(2),x=fixture(f.keys[0]);let calls=0;
  x.wallet.features["solana:signTransaction"].signTransaction=async()=>{
   calls++;
   if(mode==="during"){x.wallet.accounts=[];x.change();x.wallet.accounts=[x.account];}
   if(mode==="unregister")x.unregister();
   return [{signedTransaction:Uint8Array.from(Buffer.from(f.signed,"base64"))}];
  };
  const s=x.discovery.select(x.wallet,x.account);
  try{
   const p=prepareByteCandidate({originalTransaction:f.original,taker:f.taker,wallet:s.wallet,account:s.account,isCurrent:s.isCurrent,chain:"solana:mainnet"});
   if(mode==="before")x.change();
   if(mode==="valid")assert.deepEqual(await p.signOnce(),{signedTransaction:f.signed,submissionPerformed:false});
   else await assert.rejects(p.signOnce(),/context changed/);
   assert.equal(calls,mode==="before"?0:1);
  }finally{s.close();x.discovery.close();}
  assert.equal(x.listeners.size,0);
 }
});
