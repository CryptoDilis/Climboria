// Offline diagnostic only. The reported receipt and header are not authenticated.
import {keccak_256} from "@noble/hashes/sha3";
import {prepareBaseReceiptTrieCandidate} from "../../dex/base-execution/receipt-trie-encoding.mjs";

export function inspectReportedReceiptBloom(expected,evidence){
 const snapshot=structuredClone({expected,evidence});
 const candidate=prepareBaseReceiptTrieCandidate(snapshot.expected,snapshot.evidence);
 const receipt=snapshot.evidence.receipt;
 const bloom=Buffer.alloc(256);
 for(const log of receipt.logs){
  for(const value of [log.address,...log.topics]){
   // Encoder already validated the exact widths, types and canonical hex.
   const hash=keccak_256(Buffer.from(value.slice(2),"hex"));
   for(let i=0;i<6;i+=2){
    const bit=((hash[i]<<8)|hash[i+1])&2047;
    bloom[255-(bit>>>3)]|=1<<(bit&7);
   }
  }
 }
 const computed="0x"+bloom.toString("hex");
 if(computed!==receipt.logsBloom)throw Error("Reported receipt bloom mismatch");
 return Object.freeze({...candidate,reportedBloomMatches:true,computedLogsBloom:computed,
  logsBloomVerified:false,receiptHeaderAuthenticated:false,receiptInclusionProofVerified:false,
  transactionInclusionProofVerified:false,receiptFinalityVerified:false,executionReady:false,executable:false});
}
