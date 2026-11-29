import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {sourceDomain,sourceId,sourceIntentBytes} from './legacy_source_auth.mjs';
import {prepareSyntheticDestination,verifySyntheticDual} from './legacy_dual_auth.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
// PUBLIC TEST KEY ONLY, never fund or reuse on any public network.
const key='0x'+'1'.padStart(64,'0'),otherKey='0x'+'2'.padStart(64,'0');
const address='7e5f4552091a69125d5dfcb7b8c2659029395bdf';
const N=0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
function fixture(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const sourceKey=publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 const d=sourceDomain(h(1),h(2));
 const x={chainId:'31337',genesis:h(1),mint:h(2),snapshotBlockhash:h(3),sourceDomain:d,
 sourceKey,sourceId:sourceId(d,sourceKey),campaign:h(4),eligibilityCommitment:h(5),
 destinationVerifier:h(6,20),destination:address,claimContract:h(8,20),asset:h(9,20),
 cutoff:'100',acquiredSlot:'99',amount:'60',nonce:h(10),issuedAt:'1000',expiresAt:'1300'};
 const sourceSig=v=>sign(null,sourceIntentBytes(v),privateKey).toString('hex');
 return {x,sourceSig};
}
function castSign(d,k=key){
 return execFileSync('cast',['wallet','sign','--no-hash','--private-key',k,d],{encoding:'utf8',timeout:10000}).trim().toLowerCase();
}
function pair(x,sourceSig){
 const s=sourceSig(x),p=prepareSyntheticDestination(x,x,s,1001);
 return {s,d:castSign(p.destinationDigest),p};
}
test('two independent valid signatures commit deterministic evidence without authority',()=>{
 const {x,sourceSig}=fixture(),{s,d,p}=pair(x,sourceSig);
 const r=verifySyntheticDual(x,x,s,d,1001);
 assert.equal(r.authorization,false);assert.equal(r.destinationDigest,p.destinationDigest);
 assert.match(r.evidenceCommitment,/^[0-9a-f]{64}$/);
 assert.deepEqual(r,verifySyntheticDual(x,x,s,d,1002));
});
test('wrong destination signer and malformed signature fail',()=>{
 const {x,sourceSig}=fixture(),{s,p}=pair(x,sourceSig);
 assert.throws(()=>verifySyntheticDual(x,x,s,castSign(p.destinationDigest,otherKey),1001),/LOCAL_CAST_REJECTED/);
 assert.throws(()=>verifySyntheticDual(x,x,s,'0x01',1001),/INVALID_DESTINATION_SIGNATURE/);
});
test('valid source signature for changed terms cannot reuse destination signature',()=>{
 const {x,sourceSig}=fixture(),{d}=pair(x,sourceSig);
 for(const change of [{amount:'61'},{nonce:h(11)},{destinationVerifier:h(12,20)},{claimContract:h(13,20)}]){
  const y={...x,...change};assert.throws(()=>verifySyntheticDual(y,y,sourceSig(y),d,1001),/LOCAL_CAST_REJECTED/);
 }
});
test('wrong source signature or cross-source transcript cannot pass',()=>{
 const a=fixture(),b=fixture(),{s,d}=pair(a.x,a.sourceSig);
 assert.throws(()=>verifySyntheticDual(a.x,a.x,b.sourceSig(b.x),d,1001),/INVALID_SIGNATURE/);
 assert.throws(()=>verifySyntheticDual(b.x,b.x,b.sourceSig(b.x),d,1001),/LOCAL_CAST_REJECTED/);
 assert.throws(()=>verifySyntheticDual({...a.x,amount:'61'},a.x,s,d,1001),/CONTEXT_MISMATCH/);
});
test('high-s and noncanonical recovery byte rejected before recovery',()=>{
 const {x,sourceSig}=fixture(),{s,d}=pair(x,sourceSig);
 const high=(N-BigInt('0x'+d.slice(66,130))).toString(16).padStart(64,'0');
 const mal=d.slice(0,66)+high+(d.slice(130)==='1b'?'1c':'1b');
 assert.throws(()=>verifySyntheticDual(x,x,s,mal,1001),/NONCANONICAL_DESTINATION_SIGNATURE/);
 assert.throws(()=>verifySyntheticDual(x,x,s,d.slice(0,130)+'00',1001),/NONCANONICAL_DESTINATION_SIGNATURE/);
});
test('expired or early proof rejected before destination verification',()=>{
 const {x,sourceSig}=fixture(),{s,d}=pair(x,sourceSig);
 for(const now of [999,1300])assert.throws(()=>verifySyntheticDual(x,x,s,d,now),/EXPIRED_OR_EARLY/);
});
test('typed data signing independently matches packed EIP712 digest',()=>{
 const {x,sourceSig}=fixture(),s=sourceSig(x),p=prepareSyntheticDestination(x,x,s,1001);
 const types={EIP712Domain:[['name','string'],['version','string'],['chainId','uint256'],['verifyingContract','address']],
 DestinationIntent:[['campaign','bytes32'],['eligibilityCommitment','bytes32'],['sourceId','bytes32'],['sourceAuthorizationDigest','bytes32'],
 ['destination','address'],['claimContract','address'],['asset','address'],['cutoff','uint64'],['acquiredSlot','uint64'],
 ['amount','uint256'],['nonce','bytes32'],['issuedAt','uint64'],['expiresAt','uint64']]};
 for(const k of Object.keys(types))types[k]=types[k].map(([name,type])=>({name,type}));
 const typed={types,primaryType:'DestinationIntent',domain:{name:'CLIMB V4 Synthetic Destination',version:'1',chainId:31337,verifyingContract:p.source.destinationVerifier},message:p.source.destinationIntent};
 const d=execFileSync('cast',['wallet','sign','--data','--private-key',key,JSON.stringify(typed)],{encoding:'utf8',timeout:10000}).trim().toLowerCase();
 assert.equal(verifySyntheticDual(x,x,s,d,1001).destinationDigest,p.destinationDigest);
});
