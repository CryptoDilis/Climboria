import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {checkpointBytes,verifyFinalSeal} from './legacy_witness.mjs';
import {initializeSignerFence,signFencedFinalSeal,verifyUnanimousFinalSeal} from './legacy_witness_fence.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
const id=c=>createHash('sha256').update(checkpointBytes(c)).digest('hex');
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'climb-fence-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const paths=keys.map((k,i)=>{const p=join(dir,'signer-'+i+'.db');initializeSignerFence(p,k.privateKey,pinned);return p;});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:h(1),campaign:h(2),
 eligibilityCommitment:h(3),reservationCheckpoint:h(4),manifest:h(5),claimContract:h(6,20),asset:h(7,20),cutoff:'100',budgetRaw:'100'};
 const issue=(i,c=cert,p=paths[i])=>signFencedFinalSeal(p,c,keys[i].privateKey,pinned,c.sourceDomain,id(c));
 return {dir,keys,pinned,paths,cert,issue};
}
test('unanimous certificate succeeds and same seal retry is deterministic',t=>{
 const f=fixture(t),s=[0,1,2].map(i=>f.issue(i));
 assert.deepEqual(f.issue(0),s[0]);
 assert.equal(verifyUnanimousFinalSeal(f.cert,s,f.pinned,f.cert.sourceDomain,id(f.cert)).authorization,false);
});
test('two-of-three legacy certificate is not sufficient for hardened path',t=>{
 const f=fixture(t),s=[f.issue(0),f.issue(1)];
 assert.equal(verifyFinalSeal(f.cert,s,f.pinned,f.cert.sourceDomain).authorization,false);
 assert.throws(()=>verifyUnanimousFinalSeal(f.cert,s,f.pinned,f.cert.sourceDomain,id(f.cert)),/UNANIMOUS_SEAL_REQUIRED/);
});
test('durable signer locks reject conflicting same-domain or reused campaign',t=>{
 const f=fixture(t);f.issue(0);
 for(const c of [{...f.cert,manifest:h(99)},{...f.cert,campaign:h(99)},{...f.cert,sourceDomain:h(99)}])
 assert.throws(()=>f.issue(0,c),/SIGNER_FENCE_REJECTED_OR_UNKNOWN/);
 assert.throws(()=>initializeSignerFence(f.paths[0],f.keys[0].privateKey,f.pinned),/SIGNER_FENCE_REJECTED_OR_UNKNOWN/);
});
test('wrong signer journal, changed trust root and missing journal denied',t=>{
 const f=fixture(t);
 assert.throws(()=>f.issue(0,f.cert,f.paths[1]),/SIGNER_FENCE_REJECTED_OR_UNKNOWN/);
 assert.throws(()=>f.issue(0,f.cert,join(f.dir,'missing.db')),/SIGNER_FENCE_REJECTED_OR_UNKNOWN/);
 const other=generateKeyPairSync('ed25519').publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 assert.throws(()=>signFencedFinalSeal(f.paths[0],f.cert,f.keys[0].privateKey,[f.pinned[0],f.pinned[1],other],f.cert.sourceDomain,id(f.cert)),/SIGNER_FENCE_REJECTED_OR_UNKNOWN/);
});
test('external pin rejects alternate valid unanimous certificate after local backup rollback',t=>{
 const f=fixture(t),backup=join(f.dir,'before.db');copyFileSync(f.paths[0],backup);
 const s=[0,1,2].map(i=>f.issue(i)),c={...f.cert,manifest:h(99)};
 // A rolled-back journal alone can sign a fork: it cannot obtain other intact locks.
 const fork=f.issue(0,c,backup);assert.equal(fork.key,f.pinned[0]);
 assert.throws(()=>f.issue(1,c),/SIGNER_FENCE_REJECTED_OR_UNKNOWN/);
 // Even all compromised signers cannot pass an intact independently pinned exact seal.
 const forged=f.keys.map((k,i)=>({key:f.pinned[i],signature:sign(null,checkpointBytes(c),k.privateKey).toString('hex')}));
 assert.throws(()=>verifyUnanimousFinalSeal(c,forged,f.pinned,c.sourceDomain,id(f.cert)),/EXTERNAL_SEAL_MISMATCH/);
 assert.equal(verifyUnanimousFinalSeal(f.cert,s,f.pinned,f.cert.sourceDomain,id(f.cert)).sealId,id(f.cert));
});
test('wrong independent approval is rejected before journal lock',t=>{
 const f=fixture(t);
 assert.throws(()=>signFencedFinalSeal(f.paths[0],f.cert,f.keys[0].privateKey,f.pinned,f.cert.sourceDomain,h(99)),/UNAPPROVED_SEAL_CONTEXT/);
 assert.equal(f.issue(0).key,f.pinned[0]);
});

test('unanimous signature list rejects proxy and accessor without invoking traps',t=>{
 const f=fixture(t),s=[0,1,2].map(i=>f.issue(i));let calls=0;
 const proxy=new Proxy(s,{get(target,key){calls++;return Reflect.get(target,key);}});
 const arr=[...s];Object.defineProperty(arr,'0',{get(){calls++;return s[0];}});
 for(const bad of [proxy,arr])assert.throws(()=>verifyUnanimousFinalSeal(f.cert,bad,f.pinned,f.cert.sourceDomain,id(f.cert)),/INVALID_SHAPE/);
 assert.equal(calls,0);
});
