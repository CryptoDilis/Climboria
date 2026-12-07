// Offline path verification against an UNAUTHENTICATED reported receipt root.
import {keccak_256} from "@noble/hashes/sha3";
import {inspectReportedReceiptBloom} from "./receipt-bloom.mjs";
const MAX=2*1024*1024;
const hash=b=>Buffer.from(keccak_256(b));
function fail(){throw Error("Invalid receipt trie proof");}
function hex(s,max=MAX){
 if(typeof s!=="string"||s.length>2+2*max||!/^0x(?:[0-9a-f]{2})*$/.test(s))fail();
 return Buffer.from(s.slice(2),"hex");
}
// Canonical, bounded RLP. Each item retains its encoded span for inline children.
function decode(buf){
 let budget=1024;
 function item(i,end,depth){
  if(i>=end||depth>16||--budget<0)fail();
  const start=i,b=buf[i++];
  let n,list=false;
  if(b<128)return {bytes:buf.subarray(start,i),raw:buf.subarray(start,i),next:i};
  if(b<=183)n=b-128;
  else if(b<=191||b>=248){
   list=b>=248;
   const k=b-(list?247:183);
   if(k>3||i+k>end||buf[i]===0)fail();
   n=0;for(let j=0;j<k;j++)n=n*256+buf[i++];
   if(n<56)fail();
  }else{list=true;n=b-192;}
  if(n>end-i)fail();
  const stop=i+n,raw=buf.subarray(start,stop);
  if(!list){
   if(n===1&&buf[i]<128)fail();
   return {bytes:buf.subarray(i,stop),raw,next:stop};
  }
  const children=[];
  while(i<stop){const child=item(i,stop,depth+1);children.push(child);i=child.next;}
  return {children,raw,next:stop};
 }
 const out=item(0,buf.length,0);
 if(out.next!==buf.length)fail();
 return out;
}
const nibbles=b=>Array.from(b).flatMap(x=>[x>>>4,x&15]);
function compact(node){
 const b=node.bytes;
 if(!b||!b.length)fail();
 const path=nibbles(b),flag=path[0];
 if(flag>3||(!(flag&1)&&path[1]!==0))fail();
 return {leaf:!!(flag&2),path:path.slice(flag&1?1:2)};
}
export function inspectReportedReceiptTrieProof(expected,evidence,proof){
 const candidate=inspectReportedReceiptBloom(expected,evidence);
 if(!Array.isArray(proof)||proof.length===0||proof.length>70)fail();
 const nodes=[];let bytes=0;
 for(let i=0;i<proof.length;i++){
  if(!Object.hasOwn(proof,i))fail();
  const node=hex(proof[i]);
  bytes+=node.length;if(!node.length||bytes>MAX)fail();
  nodes.push(node);
 }
 const key=nibbles(hex(candidate.receiptTrieKey,34)),value=hex(candidate.receiptTrieValue);
 let index=0,pos=0,steps=0;
 function hashed(ref,root=false){
  const raw=nodes[index++];
  if(!raw||(!root&&raw.length<32)||!hash(raw).equals(ref))fail();
  return decode(raw);
 }
 function child(ref){
  if(ref.children){
   if(ref.raw.length>=32)fail();
   return ref;
  }
  if(ref.bytes?.length!==32)fail();
  return hashed(ref.bytes);
 }
 let node=hashed(hex(candidate.reportedReceiptsRoot,32),true),needBranch=false;
 for(;;){
  if(++steps>key.length+2||!node.children)fail();
  const parts=node.children;
  if(needBranch&&parts.length!==17)fail();
  needBranch=false;
  if(parts.length===17){
   // Reject invalid branch reference shapes, including off-path entries.
   for(const ref of parts.slice(0,16)){
    if(ref.children?ref.raw.length>=32:![0,32].includes(ref.bytes?.length))fail();
   }
   if(!parts[16].bytes)fail();
   const occupied=parts.slice(0,16).filter(x=>x.children||x.bytes.length).length+(parts[16].bytes.length?1:0);
   if(occupied<2)fail();
   if(pos===key.length){if(!parts[16].bytes.equals(value))fail();break;}
   node=child(parts[key[pos++]]);continue;
  }
  if(parts.length!==2)fail();
  const p=compact(parts[0]);
  if(pos+p.path.length>key.length||p.path.some((x,i)=>x!==key[pos+i]))fail();
  pos+=p.path.length;
  if(p.leaf){
   if(pos!==key.length||!parts[1].bytes?.equals(value))fail();
   break;
  }
  if(!p.path.length||pos>=key.length)fail();
  node=child(parts[1]);needBranch=true;
 }
 if(index!==nodes.length)fail();
 return Object.freeze({...candidate,reportedReceiptTriePathMatches:true,
  receiptHeaderAuthenticated:false,receiptInclusionProofVerified:false,
  transactionInclusionProofVerified:false,receiptFinalityVerified:false,
  executionReady:false,executable:false});
}
