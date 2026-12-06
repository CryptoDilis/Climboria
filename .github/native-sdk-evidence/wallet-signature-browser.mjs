import {prepareByteCandidate} from "./wallet-standard-byte-candidate.mjs";
import {createDiscovery} from "./wallet-standard-discovery.mjs";
import {fixtures} from "./generated-signature-fixtures.mjs";
const bytes=b64=>Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
const assert=(condition,label)=>{if(!condition)throw Error(label);};
const cases=["valid","mutated-message","invalid-signature","other-slot","change","replay"];
const completed=[];
try{
 for(const fixture of fixtures){
  for(const mode of cases){
   if(mode==="other-slot"&&fixture.count===1)continue;
   const listeners=new Set();
   const account={address:fixture.taker,publicKey:Uint8Array.from(fixture.key),chains:["solana:mainnet"],features:["solana:signTransaction"]};
   let calls=0;
   const wallet={version:"1.0.0",accounts:[account],chains:["solana:mainnet"],features:{
    "standard:events":{version:"1.0.0",on(_,fn){listeners.add(fn);return()=>listeners.delete(fn);}},
    "solana:signTransaction":{version:"1.0.0",supportedTransactionVersions:[0],async signTransaction(input){
     calls++;assert(input.account===account&&input.chain==="solana:mainnet","input identity");
     assert(btoa(String.fromCharCode(...input.transaction))===fixture.original,"input bytes");
     const result=bytes(fixture.signed);
     if(mode==="mutated-message")result[result.length-2]^=1;
     if(mode==="invalid-signature")result[1]^=1;
     if(mode==="other-slot")result[65]^=1;
     if(mode==="change"){wallet.accounts=[];for(const fn of [...listeners])fn({accounts:[]});wallet.accounts=[account];}
     return [{signedTransaction:result}];
    }}
   }};
   const discovery=createDiscovery(window);
   try{
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet",{detail:api=>api.register(wallet)}));
    const s=discovery.select(wallet,account);
    const p=prepareByteCandidate({originalTransaction:fixture.original,taker:fixture.taker,wallet,account,isCurrent:s.isCurrent,chain:"solana:mainnet"});
    let result,error;
    try{result=await p.signOnce();}catch(e){error=e;}
    if(mode==="valid"||mode==="replay"){
     assert(!error&&result?.signedTransaction===fixture.signed&&result.submissionPerformed===false,"valid signature rejected: "+error);
     if(mode==="replay"){let rejected=false;try{await p.signOnce();}catch{rejected=true;}assert(rejected,"replay accepted");}
    }else{assert(error&&!result,"unsafe output accepted: "+mode);}
    assert(calls===1,"unexpected wallet call count");
   }finally{discovery.close();}
   assert(listeners.size===0,"listener cleanup");
   completed.push(fixture.count+":"+mode);
  }
 }
 await fetch("./signature-report",{method:"POST",body:JSON.stringify({status:"passed",completed})});
}catch(error){await fetch("./signature-report",{method:"POST",body:JSON.stringify({status:"failed",error:String(error),completed})});}
