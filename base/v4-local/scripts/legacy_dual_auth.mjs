// Synthetic offline verification only. No wallet prompts, RPC, payout, or durable reservation.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {verifySourceIntent} from './legacy_source_auth.mjs';
const DOMAIN_TYPE='EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)';
const INTENT_TYPE='DestinationIntent(bytes32 campaign,bytes32 eligibilityCommitment,bytes32 sourceId,bytes32 sourceAuthorizationDigest,address destination,address claimContract,address asset,uint64 cutoff,uint64 acquiredSlot,uint256 amount,bytes32 nonce,uint64 issuedAt,uint64 expiresAt)';
const HALF_N=0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;
const fail=code=>{throw new Error(code);};
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function cast(args){
 try{return execFileSync('cast',args,{encoding:'utf8',timeout:10000,maxBuffer:65536,stdio:['ignore','pipe','pipe']}).trim();}
 catch{fail('LOCAL_CAST_REJECTED');}
}
function k(b){
 const s=cast(['keccak','0x'+b.toString('hex')]);
 if(!/^0x[0-9a-f]{64}$/.test(s))fail('INVALID_KECCAK_OUTPUT');
 return Buffer.from(s.slice(2),'hex');
}
const word=v=>Buffer.from(BigInt(v).toString(16).padStart(64,'0'),'hex');
const txt=s=>Buffer.from(s,'ascii');
// Called only on verified source projection; no arbitrary caller-supplied destination tuple.
function typedDigest(result){
 const x=result.destinationIntent;
 const domain=k(Buffer.concat([k(txt(DOMAIN_TYPE)),k(txt('CLIMB V4 Synthetic Destination')),k(txt('1')),word(31337),word(result.destinationVerifier)]));
 const body=k(Buffer.concat([k(txt(INTENT_TYPE)),word(x.campaign),word(x.eligibilityCommitment),word(x.sourceId),
 word(x.sourceAuthorizationDigest),word(x.destination),word(x.claimContract),word(x.asset),word(x.cutoff),
 word(x.acquiredSlot),word(x.amount),word(x.nonce),word(x.issuedAt),word(x.expiresAt)]));
 return '0x'+k(Buffer.concat([Buffer.from('1901','hex'),domain,body])).toString('hex');
}
export function prepareSyntheticDestination(expected,presented,sourceSignature,now){
 const source=verifySourceIntent(expected,presented,sourceSignature,now);
 return Object.freeze({source,destinationDigest:typedDigest(source)});
}
function canonicalSignature(s){
 if(typeof s!=='string'||!/^0x[0-9a-f]{130}$/.test(s))fail('INVALID_DESTINATION_SIGNATURE');
 const r=BigInt('0x'+s.slice(2,66)),scalar=BigInt('0x'+s.slice(66,130));
 const v=s.slice(130);
 if(r===0n||scalar===0n||scalar>HALF_N||(v!=='1b'&&v!=='1c'))fail('NONCANONICAL_DESTINATION_SIGNATURE');
 return s;
}
export function verifySyntheticDual(expected,presented,sourceSignature,destinationSignature,now){
 const {source,destinationDigest}=prepareSyntheticDestination(expected,presented,sourceSignature,now);
 const sig=canonicalSignature(destinationSignature);
 // Pinned Foundry v1.5.0 wallet verify rejects wrong recovered address with nonzero exit.
 const output=cast(['wallet','verify','--no-hash','--address',source.destinationIntent.destination,destinationDigest,sig]);
 if(!output.startsWith('Validation succeeded.'))fail('DESTINATION_VERIFICATION_FAILED');
 const evidence=sha(Buffer.concat([txt('CLIMB_V4_SYNTHETIC_DUAL_EVIDENCE_V1\0'),
 Buffer.from(source.sourceAuthorizationDigest,'hex'),Buffer.from(destinationDigest.slice(2),'hex'),
 Buffer.from(sourceSignature,'hex'),Buffer.from(sig.slice(2),'hex')]));
 return Object.freeze({status:'SYNTHETIC_DUAL_SIGNATURES_ONLY_NO_GO',authorization:false,
 sourceId:source.destinationIntent.sourceId,sourceAuthorizationDigest:source.sourceAuthorizationDigest,
 destinationDigest,evidenceCommitment:evidence});
}
