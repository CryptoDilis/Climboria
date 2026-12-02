import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {manifestBytes,manifestId,verifyStagedManifest} from './staged_manifest_auth.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
const pair=()=>{const k=generateKeyPairSync('ed25519');return {...k,hex:k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex')};};
function doc(){
 return {schema:'climb-v4-local-staged-manifest-v1',chainId:'31337',releaseStatus:'TESTNET_NO_GO_MAINNET_NO_GO',
 sourceCommit:h(1,20),compilerEvidenceSha256:h(2),bootstrap:h(3,20),bootstrapRecord:h(4),
 controller:h(5,20),controllerHash:h(6),wallet:h(7,20),ownersHash:h(8),nonce:'0',epoch:'1',
 stage:h(9,20),plan:h(10),record:h(11),asset:h(12,20),assetHash:h(13),manifest:h(14),
 marketing:h(15,20),team:h(16,20),advisor:h(17,20),legacyCommitment:h(18),calendar:'1000',
 admission:h(19,20),admissionHash:h(20),admissionEvidence:h(21),observationBlock:'123',
 observationHash:h(22),observationTimestamp:'1100',issuedAt:'1150',expiresAt:'1450'};
}
function fixture(){
 const x=doc(),ks=[pair(),pair(),pair()],keys=ks.map(k=>k.hex);
 const signed=y=>ks.map(k=>({key:k.hex,signature:sign(null,manifestBytes(y),k.privateKey).toString('hex')}));
 const rows=signed(x),id=manifestId(x);
 const verify=(d=x,s=rows,e=x,p=keys,i=id,t='1200')=>verifyStagedManifest(d,s,e,p,i,t);
 return {x,ks,keys,rows,id,signed,verify};
}
test('exact independently pinned manifest and unanimous signatures produce evidence only',()=>{
 const f=fixture(),result=f.verify();
 assert.equal(result.authorization,false);assert.equal(result.status,'LOCAL_AUTHENTICATED_EVIDENCE_ONLY_NO_GO');
 assert.equal(result.manifestId,f.id);assert.equal(result.observationHash,f.x.observationHash);
 assert.equal(result.admissionEvidence,f.x.admissionEvidence);assert.deepEqual(result.reviewers,[...f.keys].sort());
 assert.ok(Object.isFrozen(result)&&Object.isFrozen(result.reviewers));
 const reordered=Object.fromEntries(Object.entries(f.x).reverse());
 assert.equal(f.verify(reordered,[...f.rows].reverse()).manifestId,f.id);
});
test('even unanimously signed substitute manifest cannot replace external expected record',()=>{
 const f=fixture(),y={...f.x,record:h(40)};
 assert.throws(()=>f.verify(y,f.signed(y)),/EXTERNAL_MANIFEST_MISMATCH/);
 assert.throws(()=>f.verify(y,f.signed(y),y),/EXTERNAL_MANIFEST_MISMATCH/);
 assert.throws(()=>f.verify(f.x,f.rows,y,f.keys,f.id),/EXTERNAL_MANIFEST_MISMATCH/);
});
test('missing, duplicate and unknown review keys fail closed',()=>{
 const f=fixture();
 assert.throws(()=>f.verify(f.x,f.rows.slice(0,2)),/INVALID_SHAPE/);
 assert.throws(()=>f.verify(f.x,[f.rows[0],f.rows[0],f.rows[2]]),/UNTRUSTED_OR_DUPLICATE_REVIEWER/);
 assert.throws(()=>f.verify(f.x,f.rows,f.x,[f.keys[0],f.keys[0],f.keys[2]]),/DUPLICATE_REVIEW_KEY/);
 const k=pair(),row={key:k.hex,signature:sign(null,manifestBytes(f.x),k.privateKey).toString('hex')};
 assert.throws(()=>f.verify(f.x,[f.rows[0],f.rows[1],row]),/UNTRUSTED_OR_DUPLICATE_REVIEWER/);
});
test('signature from different record or reviewer cannot authenticate exact manifest',()=>{
 const f=fixture(),other={...f.x,nonce:'1'};
 assert.throws(()=>f.verify(f.x,f.signed(other)),/INVALID_REVIEW_SIGNATURE/);
 const rows=[...f.rows];rows[0]={...rows[0],signature:rows[1].signature};
 assert.throws(()=>f.verify(f.x,rows),/INVALID_REVIEW_SIGNATURE/);
});
test('observation and consent validity windows reject stale, future and noncanonical time',()=>{
 const f=fixture();
 for(const now of ['1149','1450','01400','18446744073709551616'])assert.throws(()=>f.verify(f.x,f.rows,f.x,f.keys,f.id,now));
 for(const patch of [{calendar:'1101'},{issuedAt:'1500',expiresAt:'1600'},{expiresAt:'4751'},{epoch:'0'},{nonce:'00'}])
  assert.throws(()=>manifestBytes({...f.x,...patch}));
 assert.equal(f.verify(f.x,f.rows,f.x,f.keys,f.id,'1150').authorization,false);
});
test('public chains, production authorization and noncanonical hash/address denied',()=>{
 const x=doc();
 for(const patch of [{chainId:'8453'},{chainId:'84532'},{releaseStatus:'GO'},{record:'0'.repeat(64)},
  {asset:x.wallet},{asset:'0'.repeat(36)+'0001'},{sourceCommit:h(171,20).toUpperCase()},{admissionHash:'0x'+h(20)}])
  assert.throws(()=>manifestBytes({...x,...patch}));
});
test('strict snapshots reject extra fields and accessor/proxy inputs without invoking code',()=>{
 const f=fixture();let calls=0;const x={...f.x};Object.defineProperty(x,'record',{get(){calls++;return f.x.record;}});
 assert.throws(()=>f.verify(x),/INVALID_SHAPE/);
 assert.throws(()=>f.verify({...f.x,authorization:'true'}),/INVALID_SHAPE/);
 const p=new Proxy(f.x,{getPrototypeOf(){calls++;return Object.prototype;}});
 assert.throws(()=>f.verify(p),/INVALID_SHAPE/);
 const rows=[...f.rows];Object.defineProperty(rows,'0',{get(){calls++;return f.rows[0];}});
 assert.throws(()=>f.verify(f.x,rows),/INVALID_SHAPE/);assert.equal(calls,0);
});
test('weak reviewer keys and malformed signature points/scalars are rejected',()=>{
 const f=fixture(),identity='01'+'00'.repeat(31);
 assert.throws(()=>f.verify(f.x,f.rows,f.x,[f.keys[0],f.keys[1],identity]),/INVALID_SOURCE_KEY/);
 const bad=[...f.rows];bad[0]={...bad[0],signature:identity+'00'.repeat(32)};
 assert.throws(()=>f.verify(f.x,bad),/INVALID_SIGNATURE/);
});
