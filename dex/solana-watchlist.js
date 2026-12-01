/* Shared legacy Solana watchlist; no provider or wallet activity. */
(function(root){
"use strict";
const KEY="climboria:dex:watchlist:v1", MAX=100, alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function validMint(v){
 if(typeof v!=="string"||v.length<32||v.length>44||!/^[1-9A-HJ-NP-Za-km-z]+$/.test(v))return false;
 let n=0n;for(const c of v)n=n*58n+BigInt(alphabet.indexOf(c));
 let bytes=0;while(n>0n){bytes++;n>>=8n;}
 let zeros=0;while(v[zeros]==="1")zeros++;
 return zeros+bytes===32;
}
function readRaw(storage){
 const raw=storage.getItem(KEY);if(raw===null)return [];
 const values=JSON.parse(raw);if(!Array.isArray(values))throw Error("Invalid watchlist storage");
 return values;
}
function normalize(values){return [...new Set(values.filter(validMint))];}
function read(storage){return normalize(readRaw(storage));}
function change(storage,mint,action){
 if(!validMint(mint))throw Error("Invalid Solana mint");
 const raw=readRaw(storage),rows=normalize(raw),exists=rows.includes(mint);
 if(action==="remove"){
  if(exists)storage.setItem(KEY,JSON.stringify(raw.filter(v=>v!==mint)));
  return "removed";
 }
 if(action!=="add")throw Error("Invalid watchlist action");
 if(exists)return "saved";
 if(rows.length>=MAX)throw Error("Watchlist full");
 storage.setItem(KEY,JSON.stringify([mint,...raw]));
 return "saved";
}
root.ClimboriaSolanaWatchlist=Object.freeze({KEY,MAX,validMint,read,change});
})(globalThis);
