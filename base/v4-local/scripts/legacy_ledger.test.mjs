import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sourceDomain,sourceId,sourceIntentBytes} from './legacy_source_auth.mjs';
import {prepareSyntheticDestination} from './legacy_dual_auth.mjs';
import {reserveSyntheticDual} from './legacy_ledger.mjs';
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'climb-local-ledger-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'ledger.db'),{publicKey,privateKey}=generateKeyPairSync('ed25519');
 const sourceKey=publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
 const d=sourceDomain(h(1),h(2));
 const x={chainId:'31337',genesis:h(1),mint:h(2),snapshotBlockhash:h(3),sourceDomain:d,
 sourceKey,sourceId:sourceId(d,sourceKey),campaign:h(4),eligibilityCommitment:h(5),
 destinationVerifier:h(6,20),destination:'7e5f4552091a69125d5dfcb7b8c2659029395bdf',
 claimContract:h(8,20),asset:h(9,20),cutoff:'100',acquiredSlot:'99',amount:'60',
 nonce:h(10),issuedAt:'1000',expiresAt:'1300'};
 const cfg={campaign:x.campaign,sourceDomain:d,snapshotBlockhash:x.snapshotBlockhash,
 eligibilityCommitment:x.eligibilityCommitment,destinationVerifier:x.destinationVerifier,
 claimContract:x.claimContract,asset:x.asset,cutoff:100,budgetRaw:100};
 execFileSync('python3',[fileURLToPath(new URL('./legacy_ledger.py',import.meta.url)),'init',path],{input:JSON.stringify(cfg)});
 const pair=y=>{
  const s=sign(null,sourceIntentBytes(y),privateKey).toString('hex');
  const p=prepareSyntheticDestination(y,y,s,1001);
  // Public fixture key only; never fund.
  const d=execFileSync('cast',['wallet','sign','--no-hash','--private-key','0x'+'1'.padStart(64,'0'),p.destinationDigest],{encoding:'utf8'}).trim().toLowerCase();
  return {s,d};
 };
 return {path,x,pair};
}
test('dual verification precedes persistent reservation, fresh nonce cannot replay source',t=>{
 const {path,x,pair}=fixture(t),{s,d}=pair(x);
 assert.throws(()=>reserveSyntheticDual(path,x,x,s,'0x01',1001),/INVALID_DESTINATION_SIGNATURE/);
 const r=reserveSyntheticDual(path,x,x,s,d,1001);
 assert.equal(r.reservedRaw,60);assert.equal(r.authorization,false);
 const y={...x,nonce:h(11)},p=pair(y);
 // Use smaller amount to exercise uniqueness rather than the remaining-budget guard.
 const z={...y,amount:'40'},q=pair(z);
 assert.throws(()=>reserveSyntheticDual(path,z,z,q.s,q.d,1001),/SYNTHETIC_LEDGER_REJECTED_OR_UNKNOWN/);
 assert.throws(()=>reserveSyntheticDual(path,y,y,p.s,p.d,1001),/SYNTHETIC_LEDGER_REJECTED_OR_UNKNOWN/);
});
test('valid dual proof with different campaign context cannot reserve',t=>{
 const {path,x,pair}=fixture(t),y={...x,eligibilityCommitment:h(20)},p=pair(y);
 assert.throws(()=>reserveSyntheticDual(path,y,y,p.s,p.d,1001),/SYNTHETIC_LEDGER_REJECTED_OR_UNKNOWN/);
 const {s,d}=pair(x);
 assert.equal(reserveSyntheticDual(path,x,x,s,d,1001).reservedRaw,60);
});
