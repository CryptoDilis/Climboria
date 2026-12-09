// Offline candidate header hashing only. No fork schedule, chain provenance or finality authentication.
import {keccak_256} from "@noble/hashes/sha3";
import {inspectBaseReceiptCandidate} from "../../dex/base-execution/receipt-evidence.mjs";
import {inspectReportedReceiptTrieProof,inspectReportedTransactionTrieProof,inspectReportedTransactionSignature,inspectReportedMessagePasserAccount,inspectReportedBaseTimeDeposit,inspectReportedJovianL1InfoDeposit} from "./receipt-mpt.mjs";
function fail(){throw Error("Invalid reported Base header");}
function data(value,width,exact=true){
 if(typeof value!=="string"||value.length>2+width*2||!/^0x(?:[0-9a-f]{2})*$/.test(value)||(exact&&value.length!==2+width*2))fail();
 return Buffer.from(value.slice(2),"hex");
}
function quantity(value,max=32){
 if(typeof value!=="string"||value.length>2+max*2||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/.test(value))fail();
 if(value==="0x0")return Buffer.alloc(0);
 let s=value.slice(2);if(s.length%2)s="0"+s;
 return Buffer.from(s,"hex");
}
function prefix(n,s,l){
 if(n<56)return Buffer.from([s+n]);
 let h=n.toString(16);if(h.length%2)h="0"+h;
 const b=Buffer.from(h,"hex");return Buffer.concat([Buffer.from([l+b.length]),b]);
}
function rlpBytes(b){
 if(b.length===1&&b[0]<128)return b;
 return Buffer.concat([prefix(b.length,128,183),b]);
}
function headerHash(b,profile){
 if(profile!=="20-field"&&profile!=="21-field")fail();
 // Shape selected explicitly by the caller, never inferred from RPC optional fields.
 // These layouts are structural candidates, not claims about the active Base fork.
 if(profile==="20-field"&&Object.hasOwn(b,"requestsHash"))fail();
 const fields=[
  data(b.parentHash,32),data(b.sha3Uncles,32),data(b.miner,20),
  data(b.stateRoot,32),data(b.transactionsRoot,32),data(b.receiptsRoot,32),
  data(b.logsBloom,256),quantity(b.difficulty),quantity(b.number,8),
  quantity(b.gasLimit,8),quantity(b.gasUsed,8),quantity(b.timestamp,8),
  data(b.extraData,32,false),data(b.mixHash,32),data(b.nonce,8),
  quantity(b.baseFeePerGas),data(b.withdrawalsRoot,32),
  quantity(b.blobGasUsed,8),quantity(b.excessBlobGas,8),data(b.parentBeaconBlockRoot,32)
 ];
 if(profile==="21-field")fields.push(data(b.requestsHash,32));
 if(b.difficulty!=="0x0"||b.nonce!=="0x0000000000000000"||BigInt(b.gasUsed)>BigInt(b.gasLimit))fail();
 const body=Buffer.concat(fields.map(rlpBytes));
 const encoded=Buffer.concat([prefix(body.length,192,247),body]);
 return "0x"+Buffer.from(keccak_256(encoded)).toString("hex");
}
export function inspectReportedBaseHeader(expected,evidence,profile){
 const s=structuredClone({expected,evidence});
 const candidate=inspectBaseReceiptCandidate(s.expected,s.evidence);
 const b=s.evidence.canonicalBlock;
 const computed=headerHash(b,profile);
 if(computed!==candidate.blockHash)fail();
 return Object.freeze({...candidate,headerLayout:profile,reportedHeaderHashMatches:true,computedHeaderHash:computed,
  reportedStateRoot:b.stateRoot,reportedTransactionsRoot:b.transactionsRoot,reportedReceiptsRoot:b.receiptsRoot,
  headerForkVerified:false,receiptHeaderAuthenticated:false,receiptInclusionProofVerified:false,
  transactionInclusionProofVerified:false,receiptFinalityVerified:false,executionReady:false,executable:false});
}
export function inspectReportedBaseHeaderAndReceiptProof(expected,evidence,profile,proof){
 const s=structuredClone({expected,evidence,proof});
 const header=inspectReportedBaseHeader(s.expected,s.evidence,profile);
 const receipt=inspectReportedReceiptTrieProof(s.expected,s.evidence,s.proof);
 if(header.computedHeaderHash!==receipt.blockHash||header.reportedReceiptsRoot!==receipt.reportedReceiptsRoot)fail();
 return Object.freeze({...receipt,...header,reportedReceiptTriePathMatches:true,reportedHeaderHashMatches:true});
}

// Both trie commitments must refer to the same reported header and receipt position.
// This is deliberately not a consensus, signature, settlement or execution verifier.
export function inspectReportedBaseTransactionAndReceiptProof(expected,evidence,profile,rawTransaction,transactionProof,receiptProof){
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof});
 const receipt=inspectReportedBaseHeaderAndReceiptProof(s.expected,s.evidence,profile,s.receiptProof);
 const tx=inspectReportedTransactionTrieProof(s.expected,s.evidence,s.rawTransaction,s.transactionProof);
 if(tx.blockHash!==receipt.computedHeaderHash||tx.blockNumber!==receipt.blockNumber||
    tx.transactionHash!==receipt.transactionHash||tx.receiptTrieKey!==receipt.receiptTrieKey||
    tx.reportedTransactionsRoot!==receipt.reportedTransactionsRoot||
    tx.reportedReceiptsRoot!==receipt.reportedReceiptsRoot||
    BigInt(s.evidence.receipt.cumulativeGasUsed)>BigInt(s.evidence.canonicalBlock.gasUsed))fail();
 return Object.freeze({...tx,...receipt,reportedTransactionTriePathMatches:true,
  reportedRawTransactionHashMatches:true,reportedTransactionReceiptCommitmentsMatch:true,
  transactionSignatureVerified:false,transactionSenderRecovered:false,headerForkVerified:false,
  receiptHeaderAuthenticated:false,receiptInclusionProofVerified:false,
  transactionInclusionProofVerified:false,receiptFinalityVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Local cryptographic signature validity plus reported trie/header consistency.
// A recovered sender does not establish authorized wallet intent or chain finality.
export function inspectReportedBaseSignedCommitments(expected,evidence,profile,rawTransaction,transactionProof,receiptProof){
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof});
 const combined=inspectReportedBaseTransactionAndReceiptProof(s.expected,s.evidence,profile,s.rawTransaction,s.transactionProof,s.receiptProof);
 const sig=inspectReportedTransactionSignature(s.expected,s.evidence,s.rawTransaction,s.transactionProof);
 for(const key of ["blockHash","blockNumber","transactionHash","receiptTrieKey","receiptTrieValue","reportedReceiptsRoot","reportedTransactionsRoot"]){
  if(sig[key]!==combined[key])fail();
 }
 if(sig.rawTransactionSignatureValid!==true||sig.rawTransactionSenderMatches!==true||
    sig.recoveredSender!==s.expected.from)fail();
 return Object.freeze({...combined,rawTransactionSignatureValid:true,rawTransactionSenderMatches:true,
  recoveredSender:sig.recoveredSender,signingDigest:sig.signingDigest,reportedSignedCommitmentsMatch:true,
  transactionSignatureVerified:false,transactionSenderRecovered:false,headerForkVerified:false,
  receiptHeaderAuthenticated:false,receiptInclusionProofVerified:false,transactionInclusionProofVerified:false,
  receiptFinalityVerified:false,tokenSettlementVerified:false,walletAuthorizationVerified:false,
  executionReady:false,executable:false});
}

// Bounded contiguous ancestry to the REPORTED finalized endpoint, not proof
// that the endpoint is finalized. Each descendant has an explicit layout.
export function inspectReportedBaseHeaderAncestry(expected,evidence,profile,descendants){
 const MAX_DESCENDANTS=128;
 if(!Array.isArray(descendants)||descendants.length>MAX_DESCENDANTS)fail();
 const s=structuredClone({expected,evidence,descendants});
 const base=inspectReportedBaseHeader(s.expected,s.evidence,profile);
 const target=s.evidence.finalizedBlock;
 const distance=BigInt(target.number)-BigInt(base.blockNumber);
 if(distance!==BigInt(s.descendants.length))fail();
 let previous=s.evidence.canonicalBlock;
 let previousHash=base.computedHeaderHash,previousLayout=profile;
 for(let i=0;i<s.descendants.length;i++){
  if(!Object.hasOwn(s.descendants,i))fail();
  const entry=s.descendants[i];
  if(!entry||typeof entry!=="object"||Array.isArray(entry)||!entry.header||
     typeof entry.header!=="object"||Array.isArray(entry.header))fail();
  const b=entry.header;
  const computed=headerHash(b,entry.layout);
  if(computed!==b.hash||b.parentHash!==previousHash||
     BigInt(b.number)!==BigInt(previous.number)+1n||
     BigInt(b.timestamp)<=BigInt(previous.timestamp)||
     (previousLayout==="21-field"&&entry.layout==="20-field"))fail();
  previous=b;previousHash=computed;previousLayout=entry.layout;
 }
 if(previousHash!==target.hash||previous.number!==target.number)fail();
 return Object.freeze({...base,reportedHeaderAncestryMatches:true,
  reportedAncestryDistance:s.descendants.length,reportedAncestryEndpointHash:previousHash,
  headerForkVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  executionReady:false,executable:false});
}

// Full local consistency diagnostic, still rooted in caller-reported evidence.
// Never treat a matching endpoint or a signed transaction as consensus finality.
export function inspectReportedBaseSignedAncestry(expected,evidence,profile,rawTransaction,transactionProof,receiptProof,descendants){
 if(!Array.isArray(descendants)||descendants.length>128)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,descendants});
 const ancestry=inspectReportedBaseHeaderAncestry(s.expected,s.evidence,profile,s.descendants);
 const signed=inspectReportedBaseSignedCommitments(s.expected,s.evidence,profile,s.rawTransaction,s.transactionProof,s.receiptProof);
 for(const key of ["blockHash","blockNumber","computedHeaderHash","transactionHash","headerLayout","reportedStateRoot","reportedTransactionsRoot","reportedReceiptsRoot","reportedFinalizedBlockNumber","reportedFinalizedBlockHash"]){
  if(ancestry[key]!==signed[key])fail();
 }
 if(ancestry.reportedHeaderAncestryMatches!==true||signed.reportedSignedCommitmentsMatch!==true||
    ancestry.reportedAncestryEndpointHash!==signed.reportedFinalizedBlockHash)fail();
 return Object.freeze({...signed,reportedHeaderAncestryMatches:true,
  reportedAncestryDistance:ancestry.reportedAncestryDistance,
  reportedAncestryEndpointHash:ancestry.reportedAncestryEndpointHash,
  reportedSignedAncestryMatches:true,
  authenticatedCheckpointVerified:false,headerForkVerified:false,
  receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionSignatureVerified:false,transactionSenderRecovered:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,
  providerIndependenceVerified:false,executionReady:false,executable:false});
}

// Candidate v0 output commitment, not an authenticated L1 output proposal.
// Bind the account path to the endpoint header, not the earlier receipt header.
export function inspectReportedBaseOutputRoot(expected,evidence,profile,descendants,output){
 if(!Array.isArray(descendants)||descendants.length>128)fail();
 const s=structuredClone({expected,evidence,descendants,output});
 const ancestry=inspectReportedBaseHeaderAncestry(s.expected,s.evidence,profile,s.descendants);
 const endpoint=s.descendants.length?s.descendants.at(-1).header:s.evidence.canonicalBlock;
 const o=s.output;
 if(!o||typeof o!=="object"||Array.isArray(o)||o.version!=="0x"+"00".repeat(32)||
    o.blockNumber!==endpoint.number||o.blockHash!==ancestry.reportedAncestryEndpointHash||
    o.stateRoot!==endpoint.stateRoot)fail();
 const account=inspectReportedMessagePasserAccount(endpoint.stateRoot,o.accountRlp,o.accountProof);
 if(account.reportedMessagePasserStorageRoot!==o.messagePasserStorageRoot)fail();
 const preimage=Buffer.concat([data(o.version,32),data(endpoint.stateRoot,32),
  data(account.reportedMessagePasserStorageRoot,32),data(endpoint.hash,32)]);
 const computed="0x"+Buffer.from(keccak_256(preimage)).toString("hex");
 if(computed!==o.outputRoot)fail();
 return Object.freeze({...ancestry,...account,reportedOutputRootMatches:true,
  computedOutputRoot:computed,reportedOutputBlockHash:endpoint.hash,
  reportedOutputBlockNumber:endpoint.number,reportedOutputStateRoot:endpoint.stateRoot,
  outputRootVersionVerified:false,l1OutputCommitmentAuthenticated:false,
  messagePasserDeploymentVerified:false,authenticatedCheckpointVerified:false,
  headerForkVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Complete reported output candidate chain: not an L1-authenticated commitment.
export function inspectReportedBaseSignedOutput(expected,evidence,profile,rawTransaction,transactionProof,receiptProof,descendants,output){
 if(!Array.isArray(descendants)||descendants.length>128)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,descendants,output});
 const signed=inspectReportedBaseSignedAncestry(s.expected,s.evidence,profile,s.rawTransaction,s.transactionProof,s.receiptProof,s.descendants);
 const root=inspectReportedBaseOutputRoot(s.expected,s.evidence,profile,s.descendants,s.output);
 for(const key of ["blockHash","blockNumber","computedHeaderHash","transactionHash","headerLayout","reportedStateRoot","reportedTransactionsRoot","reportedReceiptsRoot","reportedFinalizedBlockNumber","reportedFinalizedBlockHash","reportedAncestryDistance","reportedAncestryEndpointHash"]){
  if(signed[key]!==root[key])fail();
 }
 if(signed.reportedSignedAncestryMatches!==true||root.reportedOutputRootMatches!==true||
    root.reportedMessagePasserAccountPathMatches!==true||
    root.reportedOutputBlockHash!==signed.reportedAncestryEndpointHash||
    root.reportedOutputBlockNumber!==signed.reportedFinalizedBlockNumber)fail();
 return Object.freeze({...signed,...root,reportedSignedOutputMatches:true,
  outputRootVersionVerified:false,l1OutputCommitmentAuthenticated:false,
  messagePasserDeploymentVerified:false,authenticatedCheckpointVerified:false,
  headerForkVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionSignatureVerified:false,transactionSenderRecovered:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,
  providerIndependenceVerified:false,executionReady:false,executable:false});
}

// Narrow historical source-backed profile, not a current Base consensus verifier.
// base/base@8ab2a3f18bfb969da43708b889d528a5669c39a5
// ChainConfig::MAINNET, BaseFeature::{L2ToL1MessageRoot,EmptyRequestsHash}.
// Deliberately exclude Jovian and later upgrades until independently reviewed.
const ISTHMUS_START=1746806401n,JOVIAN_START=1764691201n;
const EMPTY_EXECUTION_REQUESTS_HASH="0xe3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
export function inspectReportedBaseIsthmusSignedOutput(expected,evidence,profile,rawTransaction,transactionProof,receiptProof,descendants,output){
 if(!Array.isArray(descendants)||descendants.length>128)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,descendants,output});
 const signed=inspectReportedBaseSignedOutput(s.expected,s.evidence,profile,s.rawTransaction,s.transactionProof,s.receiptProof,s.descendants,s.output);
 const entries=[{layout:profile,header:s.evidence.canonicalBlock},...s.descendants];
 for(const {layout,header} of entries){
  const timestamp=BigInt(header.timestamp);
  if(layout!=="21-field"||timestamp<ISTHMUS_START||timestamp>=JOVIAN_START||
     header.requestsHash!==EMPTY_EXECUTION_REQUESTS_HASH)fail();
 }
 const endpoint=entries.at(-1).header;
 if(endpoint.withdrawalsRoot!==signed.reportedMessagePasserStorageRoot)fail();
 return Object.freeze({...signed,reportedIsthmusHistoricalProfileMatches:true,
  reportedEndpointWithdrawalsRootMatchesAccount:true,
  reportedEmptyExecutionRequestsHashesMatch:true,
  sourceProfile:"base-mainnet-isthmus-before-jovian",
  sourceCommit:"8ab2a3f18bfb969da43708b889d528a5669c39a5",
  outputRootVersionVerified:false,headerForkVerified:false,messagePasserDeploymentVerified:false,
  l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,
  receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionSignatureVerified:false,transactionSenderRecovered:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,
  providerIndependenceVerified:false,executionReady:false,executable:false});
}

// Narrow static-schedule Jovian profile. This checks selected header fields,
// not effective activation, DA footprint accounting or base-fee transitions.
const AZUL_START=1779991200n;
export function inspectReportedBaseJovianSignedOutput(expected,evidence,profile,rawTransaction,transactionProof,receiptProof,descendants,output){
 if(!Array.isArray(descendants)||descendants.length>128)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,descendants,output});
 const signed=inspectReportedBaseSignedOutput(s.expected,s.evidence,profile,s.rawTransaction,s.transactionProof,s.receiptProof,s.descendants,s.output);
 const entries=[{layout:profile,header:s.evidence.canonicalBlock},...s.descendants];
 for(const {layout,header} of entries){
  const timestamp=BigInt(header.timestamp);
  if(layout!=="21-field"||timestamp<JOVIAN_START||timestamp>=AZUL_START||
     header.requestsHash!==EMPTY_EXECUTION_REQUESTS_HASH||header.excessBlobGas!=="0x0"||
     header.blockAccessListHash!=null||header.slotNumber!=null)fail();
  const extra=data(header.extraData,17);
  if(extra[0]!==1)fail();
  // blobGasUsed is the reported DA footprint here, not Ethereum blob gas.
  // Its actual execution-derived value is not established by a header hash.
 }
 const endpoint=entries.at(-1).header;
 if(endpoint.withdrawalsRoot!==signed.reportedMessagePasserStorageRoot)fail();
 const extra=data(endpoint.extraData,17);
 return Object.freeze({...signed,reportedJovianHistoricalProfileMatches:true,
  reportedEndpointWithdrawalsRootMatchesAccount:true,
  reportedEmptyExecutionRequestsHashesMatch:true,
  reportedJovianExtraDataShapeMatches:true,reportedZeroExcessBlobGas:true,
  reportedEndpointDaFootprint: endpoint.blobGasUsed,
  reportedEndpointFeeDenominator: extra.readUInt32BE(1),
  reportedEndpointFeeElasticity: extra.readUInt32BE(5),
  reportedEndpointMinBaseFee: extra.readBigUInt64BE(9).toString(),
  sourceProfile:"base-mainnet-jovian-before-azul",
  sourceCommit:"8ab2a3f18bfb969da43708b889d528a5669c39a5",
  daFootprintVerified:false,baseFeeTransitionVerified:false,
  outputRootVersionVerified:false,headerForkVerified:false,messagePasserDeploymentVerified:false,
  l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,
  receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionSignatureVerified:false,transactionSenderRecovered:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,
  providerIndependenceVerified:false,executionReady:false,executable:false});
}

// Static configuration snapshot only; runtime activation overrides are not verified.
// Pinned Base ChainConfig::MAINNET and DenimTimestampSchedule.
const MAINNET_GENESIS_TIME=1686789347n,BERYL_START=1782410400n,COBALT_START=1790791200n,DENIM_START=1793901600n;
const DENIM_FIRST_HEIGHT=(DENIM_START-MAINNET_GENESIS_TIME+1n)/2n;
const DENIM_FIRST_MILLIS=(MAINNET_GENESIS_TIME+DENIM_FIRST_HEIGHT*2n)*1000n;
export function describePinnedBaseTimestamp(blockNumber){
 quantity(blockNumber,8);
 const height=BigInt(blockNumber);
 const subsecond=height>=DENIM_FIRST_HEIGHT;
 const millis=subsecond?DENIM_FIRST_MILLIS+(height-DENIM_FIRST_HEIGHT)*200n:(MAINNET_GENESIS_TIME+height*2n)*1000n;
 // Reject overflow instead of modeling saturated arithmetic as a meaningful timestamp.
 if(millis>0xffffffffffffffffn)fail();
 return Object.freeze({blockNumber,staticExpectedTimestamp:"0x"+(millis/1000n).toString(16),
  staticExpectedMillisPart:Number(millis%1000n),staticDenimHeight:"0x"+DENIM_FIRST_HEIGHT.toString(16),
  staticSubsecondSchedule:subsecond,sourceCommit:"8ab2a3f18bfb969da43708b889d528a5669c39a5",
  effectiveForkActivationVerified:false,headerForkVerified:false,authenticatedCheckpointVerified:false,
  executionReady:false,executable:false});
}
// Strict selected header rules under the pinned static schedule, through Cobalt only.
// Denim needs a separate metadata-aware ancestry verifier: same-second blocks are valid.
export function inspectReportedBaseStaticPreDenimSignedOutput(expected,evidence,profile,rawTransaction,transactionProof,receiptProof,descendants,output){
 if(!Array.isArray(descendants)||descendants.length>128)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,descendants,output});
 const signed=inspectReportedBaseSignedOutput(s.expected,s.evidence,profile,s.rawTransaction,s.transactionProof,s.receiptProof,s.descendants,s.output);
 const entries=[{layout:profile,header:s.evidence.canonicalBlock},...s.descendants];
 let endpointFork;
 for(const {layout,header} of entries){
  const schedule=describePinnedBaseTimestamp(header.number),timestamp=BigInt(header.timestamp);
  if(schedule.staticSubsecondSchedule||schedule.staticExpectedTimestamp!==header.timestamp||
     timestamp<ISTHMUS_START||layout!=="21-field"||header.requestsHash!==EMPTY_EXECUTION_REQUESTS_HASH||
     header.excessBlobGas!=="0x0"||header.blockAccessListHash!=null||header.slotNumber!=null)fail();
  const jovian=timestamp>=JOVIAN_START;
  const extra=data(header.extraData,jovian?17:9);
  if(extra[0]!==Number(jovian)||extra.readUInt32BE(1)===0||extra.readUInt32BE(5)===0||
     (!jovian&&header.blobGasUsed!=="0x0"))fail();
  endpointFork=timestamp>=COBALT_START?"cobalt":timestamp>=BERYL_START?"beryl":timestamp>=AZUL_START?"azul":jovian?"jovian":"isthmus";
 }
 const endpoint=entries.at(-1).header;
 if(endpoint.withdrawalsRoot!==signed.reportedMessagePasserStorageRoot)fail();
 return Object.freeze({...signed,reportedStaticPreDenimSelectedRulesMatch:true,
  reportedStaticTimestampScheduleMatches:true,reportedEndpointWithdrawalsRootMatchesAccount:true,
  staticEndpointForkLabel:endpointFork,sourceCommit:"8ab2a3f18bfb969da43708b889d528a5669c39a5",
  effectiveForkActivationVerified:false,daFootprintVerified:false,baseFeeTransitionVerified:false,
  headerForkVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,
  transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Single-header Denim metadata diagnostic under the pinned static configuration.
// Do not extend the old strict-second ancestry verifier or infer effective activation.
export function inspectReportedBaseStaticDenimHeader(header,rawTransaction,proof){
 const s=structuredClone({header,rawTransaction,proof}),b=s.header;
 if(!b||typeof b!=="object"||Array.isArray(b))fail();
 const schedule=describePinnedBaseTimestamp(b.number),computed=headerHash(b,"21-field");
 if(!schedule.staticSubsecondSchedule||b.timestamp!==schedule.staticExpectedTimestamp||
    b.hash!==computed||b.requestsHash!==EMPTY_EXECUTION_REQUESTS_HASH||
    b.excessBlobGas!=="0x0"||b.blockAccessListHash!=null||b.slotNumber!=null)fail();
 const extra=data(b.extraData,17);
 if(extra[0]!==1||extra.readUInt32BE(1)===0||extra.readUInt32BE(5)===0)fail();
 const metadata=inspectReportedBaseTimeDeposit(b.transactionsRoot,b.number,schedule.staticExpectedMillisPart,s.rawTransaction,s.proof);
 return Object.freeze({...schedule,...metadata,computedHeaderHash:computed,
  reportedStaticDenimHeaderMatches:true,reportedStaticDenimMetadataMatches:true,
  reportedHeaderHashMatches:true,reportedTimestamp:b.timestamp,
  effectiveForkActivationVerified:false,headerForkVerified:false,baseTimeExecutionVerified:false,
  receiptHeaderAuthenticated:false,transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  authenticatedCheckpointVerified:false,receiptFinalityVerified:false,tokenSettlementVerified:false,
  walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Bounded Denim-only ancestry of reported metadata commitments. The endpoint
// is caller-reported, not authenticated; this does not replace legacy ancestry.
export function inspectReportedBaseStaticDenimAncestry(entries,endpoint){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129)fail();
 const s=structuredClone({entries,endpoint});
 let previous=null,first=null;
 for(let i=0;i<s.entries.length;i++){
  if(!Object.hasOwn(s.entries,i))fail();
  const e=s.entries[i];
  if(!e||typeof e!=="object"||Array.isArray(e))fail();
  const r=inspectReportedBaseStaticDenimHeader(e.header,e.rawTransaction,e.proof);
  const millis=BigInt(r.reportedTimestamp)*1000n+BigInt(r.staticExpectedMillisPart);
  if(previous&&(e.header.parentHash!==previous.hash||
    BigInt(e.header.number)!==previous.height+1n||millis!==previous.millis+200n))fail();
  previous={hash:r.computedHeaderHash,height:BigInt(e.header.number),millis};
  if(i===0)first=r.computedHeaderHash;
 }
 if(!s.endpoint||s.endpoint.hash!==previous.hash||
    s.endpoint.number!==s.entries.at(-1).header.number)fail();
 return Object.freeze({reportedStaticDenimAncestryMatches:true,
  reportedAncestryDistance:s.entries.length-1,reportedAncestryStartHash:first,
  reportedAncestryEndpointHash:previous.hash,
  effectiveForkActivationVerified:false,headerForkVerified:false,baseTimeExecutionVerified:false,
  receiptHeaderAuthenticated:false,transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  authenticatedCheckpointVerified:false,receiptFinalityVerified:false,tokenSettlementVerified:false,
  walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Compose signed receipt commitments with Denim metadata ancestry and the
// endpoint account proof. All roots remain caller-reported, not authenticated.
export function inspectReportedBaseStaticDenimSignedOutput(expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output});
 const signed=inspectReportedBaseSignedCommitments(s.expected,s.evidence,"21-field",s.rawTransaction,s.transactionProof,s.receiptProof);
 // Pinned BaseTime execution ordering: L1-info at tx[0], BaseTime at tx[1].
 // A type-2 user transaction cannot occupy either reserved position.
 if(BigInt(s.evidence.receipt.transactionIndex)<2n)fail();
 const ancestry=inspectReportedBaseStaticDenimAncestry(s.entries,s.evidence.finalizedBlock);
 const start=s.entries[0].header,endpoint=s.entries.at(-1).header,o=s.output;
 if(ancestry.reportedAncestryStartHash!==signed.computedHeaderHash||
    start.number!==signed.blockNumber||start.transactionsRoot!==signed.reportedTransactionsRoot||
    start.receiptsRoot!==signed.reportedReceiptsRoot||start.stateRoot!==signed.reportedStateRoot||
    ancestry.reportedAncestryEndpointHash!==signed.reportedFinalizedBlockHash||
    endpoint.number!==signed.reportedFinalizedBlockNumber||
    !o||typeof o!=="object"||Array.isArray(o)||o.version!=="0x"+"00".repeat(32)||
    o.blockNumber!==endpoint.number||o.blockHash!==endpoint.hash||o.stateRoot!==endpoint.stateRoot)fail();
 const account=inspectReportedMessagePasserAccount(endpoint.stateRoot,o.accountRlp,o.accountProof);
 if(account.reportedMessagePasserStorageRoot!==o.messagePasserStorageRoot||
    endpoint.withdrawalsRoot!==account.reportedMessagePasserStorageRoot)fail();
 const computed="0x"+Buffer.from(keccak_256(Buffer.concat([data(o.version,32),
  data(endpoint.stateRoot,32),data(account.reportedMessagePasserStorageRoot,32),data(endpoint.hash,32)]))).toString("hex");
 if(computed!==o.outputRoot)fail();
 return Object.freeze({...signed,...ancestry,...account,
  reportedStaticDenimSignedOutputMatches:true,reportedOutputRootMatches:true,
  computedOutputRoot:computed,reportedOutputBlockHash:endpoint.hash,reportedOutputBlockNumber:endpoint.number,
  reportedOutputStateRoot:endpoint.stateRoot,reportedEndpointWithdrawalsRootMatchesAccount:true,
  effectiveForkActivationVerified:false,baseTimeExecutionVerified:false,daFootprintVerified:false,baseFeeTransitionVerified:false,
  outputRootVersionVerified:false,l1OutputCommitmentAuthenticated:false,messagePasserDeploymentVerified:false,
  authenticatedCheckpointVerified:false,headerForkVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionSignatureVerified:false,transactionSenderRecovered:false,transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,providerIndependenceVerified:false,executionReady:false,executable:false});
}

// Offline JSON fixture boundary. Provenance declarations are not attestations.
// Never use an imported fixture as wallet authorization or a live execution gate.
export function inspectReportedDenimFixtureJson(json){
 if(typeof json!=="string"||Buffer.byteLength(json,"utf8")>8*1024*1024)fail();
 const f=JSON.parse(json);
 if(!f||typeof f!=="object"||Array.isArray(f)||f.schema!=="climboria-denim-fixture-v1"||
    !f.provenance||typeof f.provenance!=="object"||Array.isArray(f.provenance)||
    !["synthetic","client-devnet","client-mainnet-reported"].includes(f.provenance.kind)||
    typeof f.provenance.clientRevision!=="string"||!/^[0-9a-f]{40}$/.test(f.provenance.clientRevision)||
    typeof f.provenance.configurationSha256!=="string"||!/^[0-9a-f]{64}$/.test(f.provenance.configurationSha256)||
    !f.commitments||typeof f.commitments!=="object"||Array.isArray(f.commitments))fail();
 const c=f.commitments;
 const r=inspectReportedBaseStaticDenimSignedOutput(c.expected,c.evidence,c.rawTransaction,c.transactionProof,c.receiptProof,c.entries,c.output);
 return Object.freeze({...r,reportedFixtureSchema:f.schema,reportedFixtureKind:f.provenance.kind,
  reportedClientRevision:f.provenance.clientRevision,reportedConfigurationSha256:f.provenance.configurationSha256,
  fixtureProvenanceAuthenticated:false,executionClientReplayVerified:false,actualExecutionEvidenceVerified:false,
  effectiveForkActivationVerified:false,baseTimeExecutionVerified:false,authenticatedCheckpointVerified:false,
  receiptFinalityVerified:false,tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Both reserved protocol deposits must commit to the same reconstructed
// Denim header. The L1 origin is still reported, not authenticated.
export function inspectReportedBaseStaticDenimProtocolDeposits(header,l1InfoRaw,l1InfoProof,baseTimeRaw,baseTimeProof){
 const s=structuredClone({header,l1InfoRaw,l1InfoProof,baseTimeRaw,baseTimeProof});
 const metadata=inspectReportedBaseStaticDenimHeader(s.header,s.baseTimeRaw,s.baseTimeProof);
 const origin=inspectReportedJovianL1InfoDeposit(s.header.transactionsRoot,s.l1InfoRaw,s.l1InfoProof);
 if(origin.reportedTransactionsRoot!==metadata.reportedTransactionsRoot||
    BigInt(origin.reportedL1OriginTimestamp)>BigInt(metadata.reportedTimestamp))fail();
 return Object.freeze({...metadata,...origin,reportedStaticDenimProtocolDepositsMatch:true,
  l1OriginAuthenticated:false,l1InfoExecutionVerified:false,l1DerivationVerified:false,
  effectiveForkActivationVerified:false,baseTimeExecutionVerified:false,headerForkVerified:false,
  receiptHeaderAuthenticated:false,transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  authenticatedCheckpointVerified:false,receiptFinalityVerified:false,tokenSettlementVerified:false,
  walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Every header in this bounded diagnostic must carry both protocol proofs.
// Origin transitions and derivation are deliberately not authenticated here.
export function inspectReportedBaseStaticDenimProtocolAncestry(entries,endpoint){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129)fail();
 const s=structuredClone({entries,endpoint});
 const ancestry=inspectReportedBaseStaticDenimAncestry(s.entries,s.endpoint);
 let first,last;
 for(const e of s.entries){
  const r=inspectReportedBaseStaticDenimProtocolDeposits(e.header,e.l1InfoRaw,e.l1InfoProof,e.rawTransaction,e.proof);
  if(!first)first=r;
  last=r;
 }
 if(first.computedHeaderHash!==ancestry.reportedAncestryStartHash||
    last.computedHeaderHash!==ancestry.reportedAncestryEndpointHash)fail();
 return Object.freeze({...ancestry,reportedStaticDenimProtocolAncestryMatches:true,
  reportedProtocolHeaderCount:s.entries.length,
  reportedStartL1OriginHash:first.reportedL1OriginHash,
  reportedEndpointL1OriginHash:last.reportedL1OriginHash,
  reportedEndpointL1OriginNumber:last.reportedL1OriginNumber,
  reportedEndpointL1SequenceNumber:last.reportedL1SequenceNumber,
  l1OriginAuthenticated:false,l1InfoExecutionVerified:false,l1DerivationVerified:false,
  l1OriginTransitionsVerified:false,effectiveForkActivationVerified:false,headerForkVerified:false,
  baseTimeExecutionVerified:false,receiptHeaderAuthenticated:false,transactionInclusionProofVerified:false,
  receiptInclusionProofVerified:false,authenticatedCheckpointVerified:false,receiptFinalityVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Strict composition, separate from the older metadata-only diagnostic.
// Both paths consume the same detached snapshot of the reported evidence.
export function inspectReportedBaseStaticDenimProtocolSignedOutput(expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output});
 const signed=inspectReportedBaseStaticDenimSignedOutput(s.expected,s.evidence,s.rawTransaction,s.transactionProof,s.receiptProof,s.entries,s.output);
 const protocol=inspectReportedBaseStaticDenimProtocolAncestry(s.entries,s.evidence.finalizedBlock);
 if(protocol.reportedAncestryStartHash!==signed.computedHeaderHash||
    protocol.reportedAncestryEndpointHash!==signed.reportedOutputBlockHash||
    protocol.reportedAncestryDistance!==signed.reportedAncestryDistance||
    protocol.reportedProtocolHeaderCount!==s.entries.length)fail();
 return Object.freeze({...signed,...protocol,reportedStaticDenimProtocolSignedOutputMatches:true,
  l1OriginAuthenticated:false,l1OriginTransitionsVerified:false,l1InfoExecutionVerified:false,l1DerivationVerified:false,
  effectiveForkActivationVerified:false,baseTimeExecutionVerified:false,daFootprintVerified:false,baseFeeTransitionVerified:false,
  outputRootVersionVerified:false,l1OutputCommitmentAuthenticated:false,messagePasserDeploymentVerified:false,
  authenticatedCheckpointVerified:false,headerForkVerified:false,receiptHeaderAuthenticated:false,receiptFinalityVerified:false,
  transactionSignatureVerified:false,transactionSenderRecovered:false,transactionInclusionProofVerified:false,receiptInclusionProofVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,providerIndependenceVerified:false,executionReady:false,executable:false});
}

// Selected reported origin transitions, not proof of L1 parent linkage.
// Source: base/base@8ab2a3f18bfb969da43708b889d528a5669c39a5,
// crates/consensus/derive/src/attributes/stateful.rs.
export function inspectReportedBaseStaticDenimOriginAncestry(entries,endpoint){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129)fail();
 const s=structuredClone({entries,endpoint});
 const ancestry=inspectReportedBaseStaticDenimProtocolAncestry(s.entries,s.endpoint);
 let previous=null,transitions=0;
 for(const e of s.entries){
  const r=inspectReportedJovianL1InfoDeposit(e.header.transactionsRoot,e.l1InfoRaw,e.l1InfoProof);
  const current={hash:r.reportedL1OriginHash,number:BigInt(r.reportedL1OriginNumber),
   timestamp:BigInt(r.reportedL1OriginTimestamp),sequence:BigInt(r.reportedL1SequenceNumber)};
  if(previous){
   if(current.number===previous.number){
    if(current.hash!==previous.hash||current.timestamp!==previous.timestamp||
       current.sequence!==previous.sequence+1n)fail();
   }else{
    if(current.number!==previous.number+1n||current.hash===previous.hash||
       current.timestamp<=previous.timestamp||current.sequence!==0n)fail();
    transitions++;
   }
  }
  previous=current;
 }
 return Object.freeze({...ancestry,reportedL1OriginTransitionsConsistent:true,
  reportedL1OriginTransitionCount:transitions,reportedL1AdjacentPairsChecked:s.entries.length-1,
  l1OriginParentLinkAuthenticated:false,l1OriginAuthenticated:false,l1OriginTransitionsVerified:false,
  l1InfoExecutionVerified:false,l1DerivationVerified:false,effectiveForkActivationVerified:false,
  authenticatedCheckpointVerified:false,receiptFinalityVerified:false,tokenSettlementVerified:false,
  walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Origin-consistent signed output diagnostic. No L1 header authentication.
export function inspectReportedBaseStaticDenimOriginSignedOutput(expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output});
 const signed=inspectReportedBaseStaticDenimProtocolSignedOutput(s.expected,s.evidence,s.rawTransaction,s.transactionProof,s.receiptProof,s.entries,s.output);
 const origin=inspectReportedBaseStaticDenimOriginAncestry(s.entries,s.evidence.finalizedBlock);
 if(origin.reportedAncestryStartHash!==signed.computedHeaderHash||
    origin.reportedAncestryEndpointHash!==signed.reportedOutputBlockHash||
    origin.reportedAncestryDistance!==signed.reportedAncestryDistance||
    origin.reportedL1AdjacentPairsChecked!==s.entries.length-1||
    origin.reportedProtocolHeaderCount!==s.entries.length)fail();
 return Object.freeze({...signed,...origin,reportedStaticDenimOriginSignedOutputMatches:true,
  l1OriginParentLinkAuthenticated:false,l1OriginAuthenticated:false,l1OriginTransitionsVerified:false,
  l1InfoExecutionVerified:false,l1DerivationVerified:false,effectiveForkActivationVerified:false,
  baseTimeExecutionVerified:false,authenticatedCheckpointVerified:false,l1OutputCommitmentAuthenticated:false,
  receiptFinalityVerified:false,tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Narrow post-Merge Ethereum execution-header layouts, not a fork schedule.
// Field order pinned to go-ethereum@c76d4bb6f04a2720920872fa60fddb5241f33bc1
// core/types/block.go. Unsupported later header fields fail closed.
export function inspectReportedEthereumL1Header(header,layout){
 const b=structuredClone(header);
 if(!b||typeof b!=="object"||Array.isArray(b)||
    (layout!=="20-field"&&layout!=="21-field")||
    Object.hasOwn(b,"blockAccessListHash")||Object.hasOwn(b,"slotNumber")||
    b.sha3Uncles!=="0x1dcc4de8dec75d7aab85b567b6ccd41ad312451b948a7413f0a142fd40d49347")fail();
 const computed=headerHash(b,layout);
 if(b.hash!==computed)fail();
 return Object.freeze({reportedEthereumL1HeaderHashMatches:true,reportedEthereumL1HeaderLayout:layout,
  reportedEthereumL1HeaderHash:computed,reportedEthereumL1ParentHash:b.parentHash,
  reportedEthereumL1Number:b.number,reportedEthereumL1Timestamp:b.timestamp,reportedEthereumL1StateRoot:b.stateRoot,
  l1HeaderForkVerified:false,l1HeaderAuthenticated:false,l1OriginAuthenticated:false,
  l1OriginParentLinkAuthenticated:false,l1StateRootAuthenticated:false,authenticatedCheckpointVerified:false,
  receiptFinalityVerified:false,tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Bind the L1 origin named by the committed L1-info deposit to a separately
// reported execution header. Hash agreement does not establish canonicality.
export function inspectReportedDenimL1OriginHeader(entry,l1Header,l1Layout){
 const s=structuredClone({entry,l1Header,l1Layout}),e=s.entry;
 if(!e||typeof e!=="object"||Array.isArray(e))fail();
 const protocol=inspectReportedBaseStaticDenimProtocolDeposits(e.header,e.l1InfoRaw,e.l1InfoProof,e.rawTransaction,e.proof);
 const l1=inspectReportedEthereumL1Header(s.l1Header,s.l1Layout);
 if(l1.reportedEthereumL1HeaderHash!==protocol.reportedL1OriginHash||
    l1.reportedEthereumL1Number!==protocol.reportedL1OriginNumber||
    l1.reportedEthereumL1Timestamp!==protocol.reportedL1OriginTimestamp)fail();
 return Object.freeze({...protocol,...l1,reportedDenimL1OriginHeaderMatches:true,
  l1HeaderAuthenticated:false,l1OriginAuthenticated:false,l1OriginParentLinkAuthenticated:false,
  l1InfoExecutionVerified:false,l1DerivationVerified:false,effectiveForkActivationVerified:false,
  l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,receiptFinalityVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// One reported execution header per distinct origin epoch, ordered by first use.
// Parent linkage is internal consistency only; no external trust anchor.
export function inspectReportedDenimL1OriginHeaderAncestry(entries,endpoint,l1Headers){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129||
    !Array.isArray(l1Headers)||l1Headers.length<1||l1Headers.length>entries.length)fail();
 const s=structuredClone({entries,endpoint,l1Headers});
 const ancestry=inspectReportedBaseStaticDenimOriginAncestry(s.entries,s.endpoint);
 if(s.l1Headers.length!==ancestry.reportedL1OriginTransitionCount+1)fail();
 let previous=null,current=null,index=0;
 for(const e of s.entries){
  const origin=inspectReportedJovianL1InfoDeposit(e.header.transactionsRoot,e.l1InfoRaw,e.l1InfoProof);
  if(!current||current.reportedEthereumL1HeaderHash!==origin.reportedL1OriginHash){
   if(!Object.hasOwn(s.l1Headers,index))fail();
   const item=s.l1Headers[index++];
   if(!item||typeof item!=="object"||Array.isArray(item))fail();
   current=inspectReportedDenimL1OriginHeader(e,item.header,item.layout);
   if(previous&&(current.reportedEthereumL1ParentHash!==previous.reportedEthereumL1HeaderHash||
      BigInt(current.reportedEthereumL1Number)!==BigInt(previous.reportedEthereumL1Number)+1n||
      BigInt(current.reportedEthereumL1Timestamp)<=BigInt(previous.reportedEthereumL1Timestamp)))fail();
   previous=current;
  }
  if(current.reportedEthereumL1HeaderHash!==origin.reportedL1OriginHash||
     current.reportedEthereumL1Number!==origin.reportedL1OriginNumber||
     current.reportedEthereumL1Timestamp!==origin.reportedL1OriginTimestamp)fail();
 }
 if(index!==s.l1Headers.length)fail();
 return Object.freeze({...ancestry,reportedDenimL1OriginHeaderAncestryMatches:true,
  reportedL1OriginHeaderCount:index,reportedL1ParentLinksChecked:index-1,
  reportedL1ParentLinksConsistent:true,
  l1HeaderForkVerified:false,l1HeaderAuthenticated:false,l1StateRootAuthenticated:false,
  l1OriginParentLinkAuthenticated:false,l1OriginAuthenticated:false,l1OriginTransitionsVerified:false,
  l1InfoExecutionVerified:false,l1DerivationVerified:false,effectiveForkActivationVerified:false,
  l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,receiptFinalityVerified:false,
  tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Bind the full reported L1 origin header chain to the same signed output
// evidence. This is not an Ethereum finality or execution verifier.
export function inspectReportedDenimL1HeaderSignedOutput(expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output,l1Headers){
 if(!Array.isArray(entries)||entries.length<1||entries.length>129||
    !Array.isArray(l1Headers)||l1Headers.length<1||l1Headers.length>entries.length)fail();
 const s=structuredClone({expected,evidence,rawTransaction,transactionProof,receiptProof,entries,output,l1Headers});
 const signed=inspectReportedBaseStaticDenimOriginSignedOutput(s.expected,s.evidence,s.rawTransaction,s.transactionProof,s.receiptProof,s.entries,s.output);
 const l1=inspectReportedDenimL1OriginHeaderAncestry(s.entries,s.evidence.finalizedBlock,s.l1Headers);
 if(l1.reportedAncestryStartHash!==signed.computedHeaderHash||
    l1.reportedAncestryEndpointHash!==signed.reportedOutputBlockHash||
    l1.reportedAncestryDistance!==signed.reportedAncestryDistance||
    l1.reportedStartL1OriginHash!==signed.reportedStartL1OriginHash||
    l1.reportedEndpointL1OriginHash!==signed.reportedEndpointL1OriginHash||
    l1.reportedL1OriginTransitionCount!==signed.reportedL1OriginTransitionCount||
    l1.reportedL1ParentLinksChecked!==signed.reportedL1OriginTransitionCount)fail();
 return Object.freeze({...signed,...l1,reportedDenimL1HeaderSignedOutputMatches:true,
  l1HeaderForkVerified:false,l1HeaderAuthenticated:false,l1StateRootAuthenticated:false,
  l1OriginParentLinkAuthenticated:false,l1OriginAuthenticated:false,l1OriginTransitionsVerified:false,
  l1InfoExecutionVerified:false,l1DerivationVerified:false,effectiveForkActivationVerified:false,
  baseTimeExecutionVerified:false,l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,
  receiptFinalityVerified:false,tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Explicit strict fixture version; never fall back to the weaker v1 reader.
// Provenance labels identify claims only, not authenticated client evidence.
export function inspectReportedDenimL1HeaderFixtureJson(json){
 if(typeof json!=="string"||Buffer.byteLength(json,"utf8")>8*1024*1024)fail();
 const f=JSON.parse(json);
 if(!f||typeof f!=="object"||Array.isArray(f)||f.schema!=="climboria-denim-fixture-v2"||
    !f.provenance||typeof f.provenance!=="object"||Array.isArray(f.provenance)||
    !["synthetic","client-devnet","client-mainnet-reported"].includes(f.provenance.kind)||
    typeof f.provenance.clientRevision!=="string"||!/^[0-9a-f]{40}$/.test(f.provenance.clientRevision)||
    typeof f.provenance.configurationSha256!=="string"||!/^[0-9a-f]{64}$/.test(f.provenance.configurationSha256)||
    !f.commitments||typeof f.commitments!=="object"||Array.isArray(f.commitments))fail();
 const c=f.commitments;
 const r=inspectReportedDenimL1HeaderSignedOutput(c.expected,c.evidence,c.rawTransaction,c.transactionProof,c.receiptProof,c.entries,c.output,c.l1Headers);
 return Object.freeze({...r,reportedFixtureSchema:f.schema,reportedFixtureKind:f.provenance.kind,
  reportedClientRevision:f.provenance.clientRevision,reportedConfigurationSha256:f.provenance.configurationSha256,
  fixtureProvenanceAuthenticated:false,executionClientReplayVerified:false,actualExecutionEvidenceVerified:false,
  l1HeaderForkVerified:false,l1HeaderAuthenticated:false,l1StateRootAuthenticated:false,
  l1OriginParentLinkAuthenticated:false,l1OriginAuthenticated:false,l1OriginTransitionsVerified:false,
  l1InfoExecutionVerified:false,l1DerivationVerified:false,effectiveForkActivationVerified:false,
  baseTimeExecutionVerified:false,l1OutputCommitmentAuthenticated:false,authenticatedCheckpointVerified:false,
  receiptFinalityVerified:false,tokenSettlementVerified:false,walletAuthorizationVerified:false,executionReady:false,executable:false});
}

// Reconstruct an ordered Ethereum transaction trie from raw values. Values are
// opaque wire bytes here; this does not validate execution or all tx envelopes.
export function computeReportedOrderedTransactionRoot(rawTransactions){
 if(!Array.isArray(rawTransactions)||rawTransactions.length>4096)fail();
 let bytes=0;
 const rows=[];
 for(let i=0;i<rawTransactions.length;i++){
  if(!Object.hasOwn(rawTransactions,i))fail();
  const value=data(rawTransactions[i],1024*1024,false);
  bytes+=value.length;
  if(!value.length||bytes>8*1024*1024)fail();
  const key=rlpBytes(quantity("0x"+i.toString(16),8));
  rows.push({key:Array.from(key).flatMap(b=>[b>>>4,b&15]),value});
 }
 const hash=b=>Buffer.from(keccak_256(b));
 const list=parts=>{const body=Buffer.concat(parts);return Buffer.concat([prefix(body.length,192,247),body]);};
 const compact=(path,leaf)=>{
  const flag=leaf?2:0,odd=path.length%2;
  const ns=odd?[flag+1,...path]:[flag,0,...path],out=Buffer.alloc(ns.length/2);
  for(let i=0;i<out.length;i++)out[i]=(ns[i*2]<<4)|ns[i*2+1];
  return out;
 };
 const ref=node=>node.length<32?node:rlpBytes(hash(node));
 function build(group,depth){
  if(group.length===1)return list([rlpBytes(compact(group[0].key.slice(depth),true)),rlpBytes(group[0].value)]);
  let common=0;
  while(group.every(x=>x.key.length>depth+common&&x.key[depth+common]===group[0].key[depth+common]))common++;
  if(common)return list([rlpBytes(compact(group[0].key.slice(depth,depth+common),false)),ref(build(group,depth+common))]);
  const buckets=Array.from({length:16},()=>[]);
  let value=Buffer.alloc(0);
  for(const row of group){
   if(row.key.length===depth)value=row.value;
   else buckets[row.key[depth]].push(row);
  }
  return list([...buckets.map(bucket=>bucket.length?ref(build(bucket,depth+1)):rlpBytes(Buffer.alloc(0))),rlpBytes(value)]);
 }
 return "0x"+hash(rows.length?build(rows,0):rlpBytes(Buffer.alloc(0))).toString("hex");
}

// Accept a normalized complete ordered transaction export for a single
// reported Denim header, not a claim that the export came from a real client.
export function inspectReportedDenimBlockTransactions(entry,rawTransactions){
 if(!Array.isArray(rawTransactions)||rawTransactions.length<2||rawTransactions.length>4096)fail();
 const s=structuredClone({entry,rawTransactions}),e=s.entry;
 if(!e||typeof e!=="object"||Array.isArray(e))fail();
 const protocol=inspectReportedBaseStaticDenimProtocolDeposits(e.header,e.l1InfoRaw,e.l1InfoProof,e.rawTransaction,e.proof);
 if(s.rawTransactions[0]!==e.l1InfoRaw||s.rawTransactions[1]!==e.rawTransaction)fail();
 const root=computeReportedOrderedTransactionRoot(s.rawTransactions);
 if(root!==e.header.transactionsRoot)fail();
 return Object.freeze({...protocol,reportedCompleteOrderedTransactionRootMatches:true,
  reportedOrderedTransactionCount:s.rawTransactions.length,computedOrderedTransactionRoot:root,
  fixtureProvenanceAuthenticated:false,executionClientReplayVerified:false,actualExecutionEvidenceVerified:false,
  transactionExecutionVerified:false,transactionInclusionProofVerified:false,
  l1OriginAuthenticated:false,baseTimeExecutionVerified:false,effectiveForkActivationVerified:false,
  authenticatedCheckpointVerified:false,receiptFinalityVerified:false,tokenSettlementVerified:false,
  walletAuthorizationVerified:false,executionReady:false,executable:false});
}
