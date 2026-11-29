import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {sourceDomain,sourceId,sourceIntentBytes,verifySourceIntent} from './legacy_source_auth.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
function fixture(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const sourceKey=publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 const d=sourceDomain(h(1),h(2));
 const x={chainId:'31337',genesis:h(1),mint:h(2),snapshotBlockhash:h(3),sourceDomain:d,
 sourceKey,sourceId:sourceId(d,sourceKey),campaign:h(4),eligibilityCommitment:h(5),
 destinationVerifier:h(6,20),destination:h(7,20),claimContract:h(8,20),asset:h(9,20),
 cutoff:'100',acquiredSlot:'99',amount:'60',nonce:h(10),issuedAt:'1000',expiresAt:'1300'};
 const sig=v=>sign(null,sourceIntentBytes(v),privateKey).toString('hex');
 return {x,sig};
}
test('valid raw Ed25519 proof never authorizes payout',()=>{
 const {x,sig}=fixture(),r=verifySourceIntent(x,{...x},sig(x),1000);
 assert.equal(r.status,'SYNTHETIC_SOURCE_ONLY_NO_GO');assert.equal(r.authorization,false);
 assert.equal(r.sourceAuthorizationDigest,createHash('sha256').update(sourceIntentBytes(x)).digest('hex'));
});
test('canonical source ID matches Python SHA256 domain convention',()=>{
 const d=h(1),k=h(2);
 const expected=createHash('sha256').update('climb-v4-legacy-source-id-v1\0'+JSON.stringify([d,k])).digest('hex');
 assert.equal(sourceId(d,k),expected);
});
test('destination tuple exactly binds verified source fields',()=>{
 const {x,sig}=fixture(),r=verifySourceIntent(x,x,sig(x),1001);
 assert.deepEqual(r.destinationIntent,{campaign:'0x'+x.campaign,eligibilityCommitment:'0x'+x.eligibilityCommitment,
 sourceId:'0x'+x.sourceId,sourceAuthorizationDigest:'0x'+r.sourceAuthorizationDigest,
 destination:'0x'+x.destination,claimContract:'0x'+x.claimContract,asset:'0x'+x.asset,
 cutoff:x.cutoff,acquiredSlot:x.acquiredSlot,amount:x.amount,nonce:'0x'+x.nonce,
 issuedAt:x.issuedAt,expiresAt:x.expiresAt});
 assert.equal(r.destinationVerifier,'0x'+x.destinationVerifier);
 assert.ok(Object.isFrozen(r.destinationIntent));
});
test('field ordering cannot change signed bytes',()=>{
 const {x}=fixture();assert.deepEqual(sourceIntentBytes(x),sourceIntentBytes(Object.fromEntries(Object.entries(x).reverse())));
});
test('every bound term rejects substitution even with a fresh valid source signature',()=>{
 const {x,sig}=fixture();
 for(const [k,v] of Object.entries({snapshotBlockhash:h(20),campaign:h(20),eligibilityCommitment:h(20),
 destinationVerifier:h(20,20),destination:h(20,20),claimContract:h(20,20),asset:h(20,20),
 cutoff:'101',acquiredSlot:'98',amount:'61',nonce:h(20),issuedAt:'999',expiresAt:'1301'})){
  const y={...x,[k]:v};assert.throws(()=>verifySourceIntent(x,y,sig(y),1001),/CONTEXT_MISMATCH/);
 }
});
test('alternate source domain or key cannot preserve source ID',()=>{
 const {x}=fixture();
 for(const change of [{genesis:h(20)},{mint:h(20)},{sourceKey:h(20)},{sourceDomain:h(20)},{sourceId:h(20)}])
 assert.throws(()=>sourceIntentBytes({...x,...change}),/SOURCE_ID_MISMATCH/);
});
test('wrong signer and tampered signature denied',()=>{
 const {x,sig}=fixture(),other=fixture();
 assert.throws(()=>verifySourceIntent(x,x,other.sig(x),1001),/INVALID_SIGNATURE/);
 const s=Buffer.from(sig(x),'hex');s[0]^=1;
 assert.throws(()=>verifySourceIntent(x,x,s.toString('hex'),1001),/INVALID_SIGNATURE/);
});
test('half-open time window and maximum duration',()=>{
 const {x,sig}=fixture(),s=sig(x);
 for(const now of [999,1300,NaN,1000.5])assert.throws(()=>verifySourceIntent(x,x,s,now),/EXPIRED_OR_EARLY/);
 assert.doesNotThrow(()=>verifySourceIntent(x,x,s,1299));
 assert.throws(()=>sourceIntentBytes({...x,expiresAt:'1601'}),/INVALID_WINDOW/);
});
test('public chain, invalid raw integers, cutoff and address collisions denied',()=>{
 const {x}=fixture();
 for(const change of [{chainId:'8453'},{chainId:'84532'},{amount:'8888888880001'},{amount:60},
 {amount:'060'},{amount:'0'},{acquiredSlot:'101'},{cutoff:'18446744073709551616'},
 {destination:x.claimContract},{destinationVerifier:x.asset},{destination:h(0,20)},{extra:true}])
 assert.throws(()=>sourceIntentBytes({...x,...change}));
});
test('verification is intentionally repeatable, not replay consumption',()=>{
 const {x,sig}=fixture(),s=sig(x);
 assert.deepEqual(verifySourceIntent(x,x,s,1001),verifySourceIntent(x,x,s,1002));
});
