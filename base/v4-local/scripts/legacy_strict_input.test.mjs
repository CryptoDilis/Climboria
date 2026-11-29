import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,createPrivateKey,createPublicKey,verify} from 'node:crypto';
import {strictEd25519Key,strictEd25519Signature,snapshotStrings,snapshotArray} from './legacy_strict_input.mjs';
import {verifySourceIntent,sourceDomain,sourceId,sourceIntentBytes} from './legacy_source_auth.mjs';
import {checkpointBytes,verifyFinalSeal} from './legacy_witness.mjs';
import {reserveSyntheticDual} from './legacy_ledger.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
const identity='01'+'00'.repeat(31);
const keypair=()=>{const k=generateKeyPairSync('ed25519');return {...k,hex:k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex')};};
function intent(key){
 const d=sourceDomain(h(1),h(2));
 return {chainId:'31337',genesis:h(1),mint:h(2),snapshotBlockhash:h(3),sourceDomain:d,sourceKey:key,sourceId:sourceId(d,key),
 campaign:h(4),eligibilityCommitment:h(5),destinationVerifier:h(6,20),destination:h(7,20),claimContract:h(8,20),asset:h(9,20),
 cutoff:'100',acquiredSlot:'99',amount:'60',nonce:h(10),issuedAt:'1000',expiresAt:'1300'};
}
function cert(){return {schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:h(1),campaign:h(2),eligibilityCommitment:h(3),reservationCheckpoint:h(4),manifest:h(5),claimContract:h(6,20),asset:h(7,20),cutoff:'100',budgetRaw:'100'};}
test('RFC 8032 canonical key and signature plus generated signatures pass admission',()=>{
 const publicHex='d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';
 // RFC 8032 section 7.1, TEST 1 (public test seed, never a funded key).
 const seed='9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
 const signatureHex='e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e06522490155'+
 '5fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b';
 assert.equal(signatureHex.length,128);
 const key=createPrivateKey({key:Buffer.from('302e020100300506032b657004220420'+seed,'hex'),format:'der',type:'pkcs8'});
 const publicKey=createPublicKey(key),message=Buffer.alloc(0),signature=Buffer.from(signatureHex,'hex');
 assert.equal(publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'),publicHex);
 assert.equal(sign(null,message,key).toString('hex'),signatureHex);
 assert.equal(verify(null,message,publicKey,signature),true);
 strictEd25519Key(Buffer.from(publicHex,'hex'));
 strictEd25519Signature(signature);
 const k=keypair(),x=intent(k.hex),s=sign(null,sourceIntentBytes(x),k.privateKey).toString('hex');
 assert.equal(verifySourceIntent(x,x,s,1001).authorization,false);
});
test('identity, noncanonical and mixed-order keys fail strict admission',()=>{
 const p=(1n<<255n)-19n;
 const enc=n=>Buffer.from(n.toString(16).padStart(64,'0'),'hex').reverse();
 const k=keypair(),v=BigInt('0x'+Buffer.from(k.hex,'hex').reverse().toString('hex'));
 const mixed=enc((p-(v&((1n<<255n)-1n)))|(((v>>255n)^1n)<<255n));
 for(const b of [Buffer.from(identity,'hex'),enc(p),enc(1n|(1n<<255n)),enc(p-1n),mixed])
 assert.throws(()=>strictEd25519Key(b),/INVALID_SOURCE_KEY/);
});
test('weak source key and invalid signature point or scalar denied',()=>{
 const x=intent(identity);
 assert.throws(()=>verifySourceIntent(x,x,identity+'00'.repeat(32),1001),/INVALID_SOURCE_KEY/);
 const k=keypair(),y=intent(k.hex),s=sign(null,sourceIntentBytes(y),k.privateKey);
 assert.throws(()=>strictEd25519Signature(Buffer.concat([Buffer.from(identity,'hex'),s.subarray(32)])),/INVALID_SIGNATURE/);
 const L=(1n<<252n)+27742317777372353535851937790883648493n;
 const scalar=Buffer.from(L.toString(16).padStart(64,'0'),'hex').reverse();
 assert.throws(()=>strictEd25519Signature(Buffer.concat([s.subarray(0,32),scalar])),/INVALID_SIGNATURE/);
});
test('source and ledger reject getters and proxies without invoking user code',()=>{
 const k=keypair(),x=intent(k.hex),s=sign(null,sourceIntentBytes(x),k.privateKey).toString('hex');
 let calls=0;const a={...x};Object.defineProperty(a,'amount',{get(){calls++;return '60';}});
 const p=new Proxy(x,{getPrototypeOf(){calls++;return Object.prototype;}});
 for(const b of [a,p]){
  assert.throws(()=>verifySourceIntent(b,x,s,1001),/INVALID_SHAPE/);
  assert.throws(()=>reserveSyntheticDual('unused',b,x,s,'unused',1001),/INVALID_SHAPE/);
 }
 assert.equal(calls,0);
});
test('witness rejects weak unused trust root and accessor or proxy certificate',()=>{
 const ks=[keypair(),keypair(),keypair()],c=cert(),pinned=ks.map(k=>k.hex);
 const sigs=ks.slice(0,2).map(k=>({key:k.hex,signature:sign(null,checkpointBytes(c),k.privateKey).toString('hex')}));
 assert.equal(verifyFinalSeal(c,sigs,pinned,c.sourceDomain).authorization,false);
 assert.throws(()=>verifyFinalSeal(c,sigs,[pinned[0],pinned[1],identity],c.sourceDomain),/INVALID_SOURCE_KEY/);
 let calls=0;const a={...c};Object.defineProperty(a,'budgetRaw',{get(){calls++;return '100';}});
 assert.throws(()=>verifyFinalSeal(a,sigs,pinned,c.sourceDomain),/INVALID_SHAPE/);
 const arr=[...sigs];Object.defineProperty(arr,'0',{get(){calls++;return sigs[0];}});
 assert.throws(()=>verifyFinalSeal(c,arr,pinned,c.sourceDomain),/INVALID_SHAPE/);
 assert.equal(calls,0);
});
test('snapshot rejects extra keys and sparse or accessor arrays, copies immutable strings',()=>{
 const a={x:'1'};const b=snapshotStrings(a,['x']);a.x='2';assert.equal(b.x,'1');assert.ok(Object.isFrozen(b));
 assert.throws(()=>snapshotStrings({x:'1',y:'2'},['x']));
 assert.throws(()=>snapshotArray(Array(2),2,2,x=>x));
 assert.throws(()=>snapshotArray(new Proxy(['1','2'],{}),2,2,x=>x));
});
