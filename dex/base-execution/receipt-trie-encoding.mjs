// Offline EIP-2718 type-2 receipt payload preparation only.
// Does not authenticate a block header, receipt root, transaction or trie proof.
import {inspectBaseReceiptCandidate} from "./receipt-evidence.mjs";
const MAX_BYTES=1048576;
function quantity(v){
 if(typeof v!=="string"||!/^0x(?:0|[1-9a-f][0-9a-f]{0,63})$/.test(v))throw Error("Invalid receipt quantity");
 return BigInt(v);
}
function bytes(v,max,exact){
 if(typeof v!=="string"||v.length>2+max*2||!/^0x(?:[0-9a-f]{2})*$/.test(v)||(exact!==undefined&&v.length!==2+exact*2))throw Error("Invalid receipt bytes");
 return v.slice(2);
}
// Reject sparse arrays rather than silently omitting entries during map/join.
function denseArray(value,max,label){
 if(!Array.isArray(value)||value.length>max)throw Error("Invalid "+label);
 for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i))throw Error("Sparse "+label);
 return value;
}
function integer(n){
 if(n===0n)return "";
 const h=n.toString(16);return h.length%2?"0"+h:h;
}
function prefix(n,short,long){
 if(n<=55)return (short+n).toString(16).padStart(2,"0");
 const length=integer(BigInt(n));
 return (long+length.length/2).toString(16)+length;
}
function string(hex){
 const n=hex.length/2;
 if(n===1&&parseInt(hex,16)<128)return hex;
 return prefix(n,128,183)+hex;
}
function list(items){
 const n=items.reduce((sum,h)=>sum+h.length/2,0);
 if(n>MAX_BYTES)throw Error("Receipt encoding too large");
 return prefix(n,192,247)+items.join("");
}
export function prepareBaseReceiptTrieCandidate(expected,evidence){
 const s=structuredClone({expected,evidence});
 const candidate=inspectBaseReceiptCandidate(s.expected,s.evidence);
 const {receipt:r,transaction:tx,canonicalBlock:block}=s.evidence;
 // Narrow support: ordinary successful EIP-1559 calls only. OP deposit and
 // other typed/legacy receipts require separate reviewed encoding rules.
 if(r.type!=="0x2"||tx.type!=="0x2")throw Error("Unsupported receipt type");
 const index=quantity(r.transactionIndex),cumulative=quantity(r.cumulativeGasUsed);
 if(cumulative<quantity(r.gasUsed))throw Error("Invalid cumulative receipt gas");
 const root=bytes(block.receiptsRoot,32,32);
 if(/^0{64}$/.test(root))throw Error("Invalid reported receipt root");
 const bloom=bytes(r.logsBloom,256,256);
 denseArray(r.logs,512,"receipt logs");
 let last=-1n,total=0;
 const encoded=r.logs.map(log=>{
  if(!log||typeof log!=="object"||Array.isArray(log)||log.removed!==false||
   log.transactionHash!==r.transactionHash||log.blockHash!==r.blockHash||
   log.blockNumber!==r.blockNumber||log.transactionIndex!==r.transactionIndex)throw Error("Unrelated receipt log");
  const i=quantity(log.logIndex);
  if(i<=last)throw Error("Unordered receipt logs");last=i;
  denseArray(log.topics,4,"receipt topics");
  const address=bytes(log.address,20,20),topics=log.topics.map(t=>string(bytes(t,32,32))),data=bytes(log.data,32768);
  total+=20+32*topics.length+data.length/2;
  if(total>MAX_BYTES)throw Error("Receipt encoding too large");
  return list([string(address),list(topics),string(data)]);
 });
 // The trie value excludes RPC metadata (gasUsed, l1Fee, logIndex, etc.).
 // Trie key is RLP(transactionIndex), not a hashed address or raw index.
 const payload="02"+list([string("01"),string(integer(cumulative)),string(bloom),list(encoded)]);
 if(payload.length/2>MAX_BYTES)throw Error("Receipt encoding too large");
 return Object.freeze({...candidate,reportedReceiptsRoot:"0x"+root,receiptTrieKey:"0x"+string(integer(index)),receiptTrieValue:"0x"+payload,
  receiptEncodingPrepared:true,logsBloomVerified:false,receiptHeaderAuthenticated:false,
  receiptInclusionProofVerified:false,transactionInclusionProofVerified:false,executionReady:false,executable:false});
}
