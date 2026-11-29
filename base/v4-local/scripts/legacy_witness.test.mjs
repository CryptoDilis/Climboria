import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {checkpointBytes,verifyFinalSeal,publishFinalSeal,readFinalSeal} from './legacy_witness.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'climb-witness-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'witness.db'),script=fileURLToPath(new URL('./legacy_witness.py',import.meta.url));
 execFileSync('python3',[script,'init',path],{input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:h(1),campaign:h(2),
 eligibilityCommitment:h(3),reservationCheckpoint:h(4),manifest:h(5),claimContract:h(6,20),
 asset:h(7,20),cutoff:'100',budgetRaw:'100'};
 const signatures=(c,indices=[0,1])=>indices.map(i=>({key:pinned[i],signature:sign(null,checkpointBytes(c),keys[i].privateKey).toString('hex')}));
 return {dir,path,script,pinned,cert,signatures};
}
test('two-of-three seal persists and alternate signer quorum preserves identity',t=>{
 const f=fixture(t),{cert,pinned,signatures,path}=f;
 const r=publishFinalSeal(path,cert,signatures(cert),pinned,cert.sourceDomain);
 assert.equal(r.authorization,false);
 assert.equal(readFinalSeal(path,pinned,cert.sourceDomain).sealId,r.sealId);
 assert.equal(verifyFinalSeal(cert,signatures(cert,[1,2]),pinned,cert.sourceDomain).sealId,r.sealId);
});
test('insufficient, repeated, untrusted or invalid signatures denied',t=>{
 const {cert,pinned,signatures}=fixture(t),s=signatures(cert);
 for(const bad of [[s[0]],[s[0],s[0]],[s[0],{...s[1],key:h(99)}],[s[0],{...s[1],signature:h(99,64)}]])
 assert.throws(()=>verifyFinalSeal(cert,bad,pinned,cert.sourceDomain));
 assert.throws(()=>verifyFinalSeal(cert,s,[pinned[0],pinned[0],pinned[2]],cert.sourceDomain));
});
test('every certificate field is bound',t=>{
 const {cert,pinned,signatures}=fixture(t),s=signatures(cert);
 for(const [k,v] of Object.entries({campaign:h(99),eligibilityCommitment:h(99),reservationCheckpoint:h(99),
 manifest:h(99),claimContract:h(99,20),asset:h(99,20),cutoff:'101',budgetRaw:'101'}))
 assert.throws(()=>verifyFinalSeal({...cert,[k]:v},s,pinned,cert.sourceDomain),/INVALID_SIGNATURE/);
 assert.throws(()=>verifyFinalSeal(cert,s,pinned,h(99)),/WRONG_SOURCE_DOMAIN/);
});
test('second valid seal and cross-campaign replay refused by independent registry',t=>{
 const {cert,pinned,signatures,path}=fixture(t);
 publishFinalSeal(path,cert,signatures(cert),pinned,cert.sourceDomain);
 for(const next of [{...cert,reservationCheckpoint:h(99)},{...cert,campaign:h(99)}])
 assert.throws(()=>publishFinalSeal(path,next,signatures(next),pinned,next.sourceDomain),/WITNESS_REJECTED_OR_UNKNOWN/);
 const next={...cert,sourceDomain:h(99)};
 assert.throws(()=>publishFinalSeal(path,next,signatures(next),pinned,next.sourceDomain),/WITNESS_REJECTED_OR_UNKNOWN/);
});
test('missing or pre-seal backup fails closed; no silent database creation',t=>{
 const {cert,pinned,signatures,path,dir}=fixture(t);
 const stale=join(dir,'stale.db');copyFileSync(path,stale);
 publishFinalSeal(path,cert,signatures(cert),pinned,cert.sourceDomain);
 for(const p of [stale,join(dir,'missing.db')])assert.throws(()=>readFinalSeal(p,pinned,cert.sourceDomain),/WITNESS_REJECTED_OR_UNKNOWN/);
});
test('stored signature tampering fails verification',t=>{
 const {cert,pinned,signatures,path}=fixture(t);
 publishFinalSeal(path,cert,signatures(cert),pinned,cert.sourceDomain);
 execFileSync('python3',['-c','import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); e=json.loads(c.execute("SELECT envelope FROM seals").fetchone()[0]); e["signatures"][0]["signature"]="11"*64; c.execute("UPDATE seals SET envelope=?",(json.dumps(e),)); c.commit()',path]);
 assert.throws(()=>readFinalSeal(path,pinned,cert.sourceDomain),/INVALID_SIGNATURE/);
});
