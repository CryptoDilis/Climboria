// Local synthetic raw Ed25519 verification. No RPC, prompts, eligibility oracle or claim authority.
import {createHash,createPublicKey,verify} from 'node:crypto';
import {strictEd25519Key,strictEd25519Signature,snapshotStrings} from './legacy_strict_input.mjs';
const DOMAIN=Buffer.from('CLIMB_V4_SYNTHETIC_SOURCE_INTENT_V1\0','ascii');
const SPKI=Buffer.from('302a300506032b6570032100','hex');
const MAX=8888888880000n;
const fields=['chainId','genesis','mint','snapshotBlockhash','sourceDomain','sourceKey','sourceId','campaign',
 'eligibilityCommitment','destinationVerifier','destination','claimContract','asset','cutoff','acquiredSlot',
 'amount','nonce','issuedAt','expiresAt'];
const fail=msg=>{throw new Error(msg);};
const sha=b=>createHash('sha256').update(b).digest('hex');
function hex(v,n){
 if(typeof v!=='string'||v.length!==n*2||!/^[0-9a-f]+$/.test(v)||/^0+$/.test(v))fail('INVALID_HEX');
 return Buffer.from(v,'hex');
}
function uint(v,n){
 if(typeof v!=='string'||!/^[1-9][0-9]{0,77}$/.test(v))fail('INVALID_UINT');
 let x=BigInt(v);if(x>=1n<<BigInt(n*8))fail('INVALID_UINT');
 const b=Buffer.alloc(n);for(let i=n-1;i>=0;i--){b[i]=Number(x&255n);x>>=8n;}return b;
}
function domainHash(label,arr){return sha(Buffer.concat([Buffer.from(label+'\0','ascii'),Buffer.from(JSON.stringify(arr),'ascii')]));}
export function sourceDomain(genesis,mint){
 hex(genesis,32);hex(mint,32);return domainHash('climb-v4-legacy-source-domain-v1',[genesis,mint]);
}
export function sourceId(domain,key){
 hex(domain,32);hex(key,32);return domainHash('climb-v4-legacy-source-id-v1',[domain,key]);
}
export function snapshotSourceIntent(x){return snapshotStrings(x,fields);}
export function sourceIntentBytes(x){return bytesFor(snapshotSourceIntent(x));}
function bytesFor(x){
 if(x.chainId!=='31337')fail('WRONG_CHAIN');
 const bytes=Buffer.concat([DOMAIN,uint(x.chainId,8),hex(x.genesis,32),hex(x.mint,32),
 hex(x.snapshotBlockhash,32),hex(x.sourceDomain,32),hex(x.sourceKey,32),hex(x.sourceId,32),
 hex(x.campaign,32),hex(x.eligibilityCommitment,32),hex(x.destinationVerifier,20),
 hex(x.destination,20),hex(x.claimContract,20),hex(x.asset,20),uint(x.cutoff,8),
 uint(x.acquiredSlot,8),uint(x.amount,32),hex(x.nonce,32),uint(x.issuedAt,8),uint(x.expiresAt,8)]);
 if(x.sourceDomain!==sourceDomain(x.genesis,x.mint)||x.sourceId!==sourceId(x.sourceDomain,x.sourceKey))fail('SOURCE_ID_MISMATCH');
 if(new Set([x.destinationVerifier,x.destination,x.claimContract,x.asset]).size!==4)fail('ADDRESS_COLLISION');
 if(BigInt(x.acquiredSlot)>BigInt(x.cutoff)||BigInt(x.amount)>MAX)fail('INELIGIBLE_TERMS');
 if(BigInt(x.expiresAt)<=BigInt(x.issuedAt)||BigInt(x.expiresAt)-BigInt(x.issuedAt)>600n)fail('INVALID_WINDOW');
 return bytes;
}
// expected must be derived from trusted, independently reconciled eligibility and challenge state.
// This module does not establish that provenance. No mutable or durable replay ledger here.
export function verifySourceIntent(expected,presented,signatureHex,now){
 expected=snapshotSourceIntent(expected);presented=snapshotSourceIntent(presented);
 const a=bytesFor(expected),b=bytesFor(presented);
 if(!a.equals(b))fail('CONTEXT_MISMATCH');
 if(!Number.isSafeInteger(now)||now<=0||BigInt(now)<BigInt(expected.issuedAt)||BigInt(now)>=BigInt(expected.expiresAt))fail('EXPIRED_OR_EARLY');
 const signature=hex(signatureHex,64);
 const rawKey=hex(expected.sourceKey,32);strictEd25519Key(rawKey);strictEd25519Signature(signature);
 const key=createPublicKey({key:Buffer.concat([SPKI,rawKey]),format:'der',type:'spki'});
 if(!verify(null,b,key,signature))fail('INVALID_SIGNATURE');
 // Digest commits exact signed bytes, not a final manifest which would create a circular dependency.
 const digest=sha(b);
 // All uint values remain canonical decimal strings; addresses/bytes32 get ABI hex prefix.
 const h=v=>'0x'+v;
 const destinationIntent=Object.freeze({
 campaign:h(expected.campaign),eligibilityCommitment:h(expected.eligibilityCommitment),
 sourceId:h(expected.sourceId),sourceAuthorizationDigest:h(digest),destination:h(expected.destination),
 claimContract:h(expected.claimContract),asset:h(expected.asset),cutoff:expected.cutoff,
 acquiredSlot:expected.acquiredSlot,amount:expected.amount,nonce:h(expected.nonce),
 issuedAt:expected.issuedAt,expiresAt:expected.expiresAt});
 return Object.freeze({status:'SYNTHETIC_SOURCE_ONLY_NO_GO',authorization:false,
 sourceAuthorizationDigest:digest,destinationVerifier:h(expected.destinationVerifier),destinationIntent});
}
