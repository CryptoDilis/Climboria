import assert from "node:assert/strict";
import test from "node:test";
import { makeFixture } from "../../dex/swap-proxy/test/solana-v0-fixture.mjs";
import { prepareByteCandidate } from "./wallet-standard-byte-candidate.mjs";

function fixture(requiredSigners=2) {
  const f=makeFixture(requiredSigners);
  const account={address:f.taker,publicKey:f.keys[0],chains:["solana:mainnet"],features:["solana:signTransaction"]};
  let current=true, calls=0;
  const feature={version:"1.0.0",supportedTransactionVersions:[0],async signTransaction(input) {
    calls++;
    assert.equal(input.account,account);
    assert.equal(input.chain,"solana:mainnet");
    assert.deepEqual(Buffer.from(input.transaction),Buffer.from(f.original,"base64"));
    return [{signedTransaction:Uint8Array.from(Buffer.from(f.signed,"base64"))}];
  }};
  const wallet={version:"1.0.0",accounts:[account],chains:["solana:mainnet"],features:{"solana:signTransaction":feature}};
  const args={originalTransaction:f.original,taker:f.taker,wallet,account,isCurrent:()=>current,chain:"solana:mainnet"};
  return {f,args,account,feature,wallet,calls:()=>calls,stale:()=>{current=false;}};
}
test("offline byte signing preserves original message and signature slots; never submits",async()=>{
  for(const count of [1,2]){
    const x=fixture(count);
    const prepared=prepareByteCandidate(x.args);
    assert.equal(x.calls(),0);
    assert.equal(prepared.review.instructions[0].dataBytes,2);
    assert.equal(prepared.review.requiredSignatures,count);
    assert.equal(prepared.review.version,0);
    const result=await prepared.signOnce();
    assert.deepEqual(result,{signedTransaction:x.f.signed,submissionPerformed:false});
    assert.equal(x.calls(),1);
    await assert.rejects(prepared.signOnce(),/already consumed/);
  }
});
test("reject mismatched chain, unsupported version, identity, stale or pre-signed order before prompt",()=>{
  for(const mutate of [
    x=>{x.args.chain="solana:devnet";},
    x=>{x.wallet.version="2.0.0";},
    x=>{x.feature.version="2.0.0";},
    x=>{delete x.feature.version;},
    x=>{x.account.chains="solana:mainnet";},
    x=>{x.feature.supportedTransactionVersions={includes:()=>true};},
    x=>{x.feature.supportedTransactionVersions=["legacy"];},
    x=>{x.account.publicKey=new Uint8Array(32);},
    x=>{x.account.features=[];},
    x=>{x.wallet.accounts=[];},
    x=>x.stale(),
    x=>{x.args.originalTransaction=x.f.signed;},
    x=>{x.args.originalTransaction=x.f.original+"AA";}
  ]){
    const x=fixture();mutate(x);
    assert.throws(()=>prepareByteCandidate(x.args));
    assert.equal(x.calls(),0);
  }
});
test("reject stale order before signing, replaced feature, and context changes during wallet prompt",async()=>{
  for(const mutate of [
    x=>x.stale(),
    x=>{x.wallet.features["solana:signTransaction"]={...x.feature,signTransaction:async()=>[]};}
  ]){
    const x=fixture(),p=prepareByteCandidate(x.args);mutate(x);
    await assert.rejects(p.signOnce(),/context changed/);
    assert.equal(x.calls(),0);
  }
  const x=fixture(),original=x.feature.signTransaction;
  x.feature.signTransaction=async function(input){const result=await original(input);x.stale();return result;};
  await assert.rejects(prepareByteCandidate(x.args).signOnce(),/context changed/);
});
test("reject mutated message, missing or invalid taker signature, changed other signer, and invalid response",async()=>{
  const signed=x=>Uint8Array.from(Buffer.from(x.f.signed,"base64"));
  for(const mutate of [
    x=>{const b=signed(x);b[b.length-2]^=1;return [{signedTransaction:b}];},
    x=>[{signedTransaction:Uint8Array.from(Buffer.from(x.f.original,"base64"))}],
    x=>{const b=signed(x);b[1]^=1;return [{signedTransaction:b}];},
    x=>{const b=signed(x);b[65]^=1;return [{signedTransaction:b}];},
    x=>[{signedTransaction:"not bytes"}],
    x=>[{signedTransaction:new Uint8Array(1233)}],
    x=>[],
    x=>[{signedTransaction:signed(x)},{signedTransaction:signed(x)}]
  ]){
    const x=fixture();x.feature.signTransaction=async()=>mutate(x);
    await assert.rejects(prepareByteCandidate(x.args).signOnce());
  }
});


test("upstream-style fresh feature wrappers preserve stable signing method identity",async()=>{
  const x=fixture();
  Object.defineProperty(x.wallet,"features",{get(){return {"solana:signTransaction":{...x.feature,supportedTransactionVersions:[...x.feature.supportedTransactionVersions]}};}});
  const p=prepareByteCandidate(x.args);
  assert.deepEqual(await p.signOnce(),{signedTransaction:x.f.signed,submissionPerformed:false});
  assert.equal(x.calls(),1);
});
test("fresh wrappers still reject feature version, method, and capability changes before or after prompt",async()=>{
  for(const mutate of [
    x=>{x.feature.version="2.0.0";},
    x=>{x.feature.signTransaction=async()=>[];},
    x=>{x.feature.supportedTransactionVersions=["legacy"];},
    x=>{x.wallet.version="2.0.0";}
  ]){
    const x=fixture();
    Object.defineProperty(x.wallet,"features",{get(){return {"solana:signTransaction":{...x.feature}};}});
    const p=prepareByteCandidate(x.args);
    mutate(x);
    await assert.rejects(p.signOnce(),/context changed/);
    assert.equal(x.calls(),0);
  }
  const x=fixture(),original=x.feature.signTransaction;
  x.feature.signTransaction=async function(input){const result=await original(input);x.feature.version="2.0.0";return result;};
  Object.defineProperty(x.wallet,"features",{get(){return {"solana:signTransaction":{...x.feature}};}});
  await assert.rejects(prepareByteCandidate(x.args).signOnce(),/context changed/);
});
