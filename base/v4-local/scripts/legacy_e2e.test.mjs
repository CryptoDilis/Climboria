import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,copyFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sourceDomain,sourceId,sourceIntentBytes} from './legacy_source_auth.mjs';
import {prepareSyntheticDestination,verifySyntheticDual} from './legacy_dual_auth.mjs';
import {checkpointBytes,publishFinalSeal,buildWitnessedProofs} from './legacy_witness.mjs';
import {initializeSignerFence,signFencedFinalSeal,buildFencedProofs} from './legacy_witness_fence.mjs';
import {reserveSyntheticDual} from './legacy_ledger.mjs';
const cwd=fileURLToPath(new URL('.',import.meta.url));
const h=(n,len=32)=>n.toString(16).padStart(2,'0').repeat(len);
const sorted=o=>Array.isArray(o)?o.map(sorted):o&&typeof o==='object'?
 Object.fromEntries(Object.keys(o).sort().map(k=>[k,sorted(o[k])])):o;
const digest=(domain,o)=>createHash('sha256').update(domain+'\0'+JSON.stringify(sorted(o)),'ascii').digest('hex');
const omit=(o,key)=>Object.fromEntries(Object.entries(o).filter(([k])=>k!==key));
const ordered=rows=>[...rows].sort((a,b)=>a.sourceId<b.sourceId?-1:a.sourceId>b.sourceId?1:0);
function python(code,args,input){
 return JSON.parse(execFileSync('python3',['-c',code,...args],{cwd,input:JSON.stringify(input),
 encoding:'utf8',timeout:30000,stdio:['pipe','pipe','pipe']}));
}
function gate(path,doc,checkpoint){
 return python('import sys,json; from legacy_manifest_gate import build_reconciled; print(json.dumps(build_reconciled(json.load(sys.stdin),sys.argv[1],sys.argv[2])))',[path,checkpoint],doc);
}
function fixture(t,addresses={}){
 const dir=mkdtempSync(join(tmpdir(),'climb-e2e-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'ledger.db'), genesis=h(1),mint=h(2),domain=sourceDomain(genesis,mint);
 // Public test keys only; never fund. Ed25519 keys generated locally per test.
 const owners=[1,2].map((n)=>{
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const sourceOwner=publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex');
  const key='0x'+String(n).padStart(64,'0');
  const destination=execFileSync('cast',['wallet','address','--private-key',key],{encoding:'utf8'}).trim().slice(2).toLowerCase();
  return {key,privateKey,row:{sourceOwner,sourceId:sourceId(domain,sourceOwner),destination,
   acquiredSlot:98+n,amountRaw:n===1?60:40,purchaseEvidence:h(10+n),ownershipEvidence:h(20+n),destinationEvidence:h(30+n)}};
 });
 const doc={schema:'climb-v4-legacy-synthetic-v1',sourceDomain:domain,cutoffSlot:100,
 cutoffEvidence:h(3),snapshotEvidence:h(4),budgetRaw:100,records:owners.map(o=>o.row)};
 const cfg={campaign:h(5),sourceDomain:domain,snapshotBlockhash:h(6),eligibilityCommitment:h(7),
 destinationVerifier:h(8,20),claimContract:addresses.claimContract??h(9,20),asset:addresses.asset??h(10,20),cutoff:100,budgetRaw:100};
 const terms={...doc,records:ordered(doc.records.map(r=>omit(r,'destinationEvidence')))};
 cfg.eligibilityCommitment=digest('climb-v4-legacy-pre-signature-v1',[omit(cfg,'eligibilityCommitment'),terms]);
 assert.equal(python('import sys,json; from legacy_manifest_gate import eligibility_commitment; a=json.load(sys.stdin); print(json.dumps(eligibility_commitment(*a)))',[],[doc,cfg]),cfg.eligibilityCommitment);
 execFileSync('python3',['legacy_ledger.py','init',path],{cwd,input:JSON.stringify(cfg)});
 const records=[];
 const proofs=owners.map((o,i)=>{
  const r=o.row,x={chainId:'31337',genesis,mint,snapshotBlockhash:cfg.snapshotBlockhash,sourceDomain:domain,
   sourceKey:r.sourceOwner,sourceId:r.sourceId,campaign:cfg.campaign,eligibilityCommitment:cfg.eligibilityCommitment,
   destinationVerifier:cfg.destinationVerifier,destination:r.destination,claimContract:cfg.claimContract,asset:cfg.asset,
   cutoff:'100',acquiredSlot:String(r.acquiredSlot),amount:String(r.amountRaw),nonce:h(40+i),issuedAt:'1000',expiresAt:'1300'};
  const s=sign(null,sourceIntentBytes(x),o.privateKey).toString('hex');
  const p=prepareSyntheticDestination(x,x,s,1001);
  const d=execFileSync('cast',['wallet','sign','--no-hash','--private-key',o.key,p.destinationDigest],{encoding:'utf8'}).trim().toLowerCase();
  const proof=verifySyntheticDual(x,x,s,d,1001);
  r.destinationEvidence=proof.evidenceCommitment;
  // Expected checkpoint derived from independently constructed verified transcripts, NOT database contents.
  records.push({...omit(cfg,'budgetRaw'),sourceId:r.sourceId,nonce:x.nonce,destination:r.destination,
   amountRaw:r.amountRaw,acquiredSlot:r.acquiredSlot,issuedAt:1000,expiresAt:1300,verifiedAt:1001,
   evidenceCommitment:proof.evidenceCommitment,sourceAuthorizationDigest:proof.sourceAuthorizationDigest,
   destinationDigest:proof.destinationDigest.slice(2)});
  return {x,s,d};
 });
 const expected=digest('climb-v4-legacy-reservation-checkpoint-v1',[cfg,ordered(records)]);
 const reserve=i=>{const {x,s,d}=proofs[i];return reserveSyntheticDual(path,x,x,s,d,1001);};
 return {path,dir,doc,cfg,expected,reserve};
}
test('dual-signed two-holder manifest reconciles into exact instance-bound proofs',t=>{
 const f=fixture(t);
 assert.equal(f.reserve(1).reservedRaw,40);assert.equal(f.reserve(0).reservedRaw,100);
 const result=gate(f.path,f.doc,f.expected);
 assert.equal(result.authorization,false);assert.equal(result.status,'SYNTHETIC_RECONCILED_PROOFS_NO_GO');
 assert.equal(result.instance,'0x'+f.cfg.claimContract);assert.equal(result.asset,'0x'+f.cfg.asset);
 assert.equal(result.reservationCheckpoint,f.expected);assert.equal(result.budgetRaw,100);
 assert.equal(result.claims.length,2);
 for(const row of f.doc.records){
  const c=result.claims.find(x=>x.sourceId===row.sourceId);
  assert.equal(c.amountRaw,row.amountRaw);assert.equal(c.destination,'0x'+row.destination);
  assert.equal(c.acquiredSlot,row.acquiredSlot);assert.equal(c.proof.length,1);
 }
 assert.throws(()=>f.reserve(0),/SYNTHETIC_LEDGER_REJECTED_OR_UNKNOWN/);
});
test('actual stale SQLite backup and incomplete reservations fail against independent full checkpoint',t=>{
 const f=fixture(t);f.reserve(0);
 const backup=join(f.dir,'stale.db');copyFileSync(f.path,backup);
 assert.throws(()=>gate(f.path,f.doc,f.expected));f.reserve(1);
 assert.throws(()=>gate(backup,f.doc,f.expected));
 assert.equal(gate(f.path,f.doc,f.expected).budgetRaw,100);
});
test('final evidence substitution and signed entitlement mutation reject',t=>{
 const f=fixture(t);f.reserve(0);f.reserve(1);
 const altered=structuredClone(f.doc);altered.records[0].destinationEvidence=h(99);
 assert.throws(()=>gate(f.path,altered,f.expected));
 const terms=structuredClone(f.doc);terms.records[0].amountRaw=59;terms.records[1].amountRaw=41;
 assert.throws(()=>gate(f.path,terms,f.expected));
 assert.equal(gate(f.path,f.doc,f.expected).authorization,false);
});

test('independent quorum seal gates complete dual-signed manifest proof generation',t=>{
 const f=fixture(t);f.reserve(0);
 const stale=join(f.dir,'stale-ledger.db');copyFileSync(f.path,stale);f.reserve(1);
 const path=join(f.dir,'witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract:f.cfg.claimContract,asset:f.cfg.asset,cutoff:'100',budgetRaw:'100'};
 const signatures=keys.slice(0,2).map((k,i)=>({key:pinned[i],signature:sign(null,checkpointBytes(cert),k.privateKey).toString('hex')}));
 const seal=publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const result=buildWitnessedProofs(path,f.path,f.doc,pinned,cert.sourceDomain);
 assert.equal(result.authorization,false);assert.equal(result.sealId,seal.sealId);
 assert.equal(result.manifest,'0x'+manifest);assert.equal(result.claims.length,2);
 assert.throws(()=>buildWitnessedProofs(path,stale,f.doc,pinned,cert.sourceDomain));
 const altered=structuredClone(f.doc);altered.records[0].destinationEvidence=h(99);
 assert.throws(()=>buildWitnessedProofs(path,f.path,altered,pinned,cert.sourceDomain));
});

test('witnessed proofs execute real local claim bytecode with conserved synthetic supply',t=>{
 // Fixed synthetic factory runtime is installed only inside the isolated Forge test.
 const factory='000000000000000000000000000000000000f123';
 const createAddress=n=>execFileSync('cast',['keccak','0xd694'+factory+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const f=fixture(t,{asset:createAddress(1),claimContract:createAddress(2)});
 f.reserve(0);f.reserve(1);
 const path=join(f.dir,'execution-witness.db');
 execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract:f.cfg.claimContract,asset:f.cfg.asset,cutoff:'100',budgetRaw:'100'};
 const signatures=keys.slice(0,2).map((k,i)=>({key:pinned[i],signature:sign(null,checkpointBytes(cert),k.privateKey).toString('hex')}));
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const result=buildWitnessedProofs(path,f.path,f.doc,pinned,cert.sourceDomain);
 assert.equal(result.authorization,false);assert.equal(result.claims.length,2);
 const vector={root:result.root,manifest:result.manifest,instance:result.instance,asset:result.asset,
 cutoff:result.cutoffSlot,budget:result.budgetRaw,
 a:{...result.claims[0],sourceId:'0x'+result.claims[0].sourceId},
 b:{...result.claims[1],sourceId:'0x'+result.claims[1].sourceId}};
 // No RPC flags, no broadcast, no FFI. Env carries only synthetic proof output.
 const output=execFileSync('forge',['test','--match-contract','V4LegacyWitnessedExecutionTest','-vv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testWitnessedLocalExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('hardened final seal requires three fenced signers before proof output',t=>{
 const f=fixture(t);f.reserve(0);f.reserve(1);
 const path=join(f.dir,'fenced-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract:f.cfg.claimContract,asset:f.cfg.asset,cutoff:'100',budgetRaw:'100'};
 const expectedSeal=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,expectedSeal);
 });
 const old=join(f.dir,'old-witness.db');execFileSync('python3',['legacy_witness.py','init',old],{cwd,input:'{}'});
 publishFinalSeal(old,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(old,f.path,f.doc,pinned,cert.sourceDomain,expectedSeal),/UNANIMOUS_SEAL_REQUIRED/);
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,expectedSeal);
 assert.equal(r.authorization,false);assert.equal(r.sealId,expectedSeal);
 assert.equal(r.claims.length,2);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
});

test('unanimous fenced witness proofs execute directly from synthetic genesis reserve 10',t=>{
 const factory='000000000000000000000000000000000000f124';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const asset=createAddress(factory,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'direct-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'direct-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,sealId:'0x'+sealId,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4LegacyDirectWitnessExecutionTest','-vv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_DIRECT_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testDirectWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('unanimous fenced witness proofs execute through governed modular Safe and reserve 10',t=>{
 const factory='000000000000000000000000000000000000f125';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const stage=createAddress(factory,1),asset=createAddress(stage,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'governed-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'governed-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
 const weak=join(f.dir,'governed-weak.db');execFileSync('python3',['legacy_witness.py','init',weak],{cwd,input:'{}'});
 publishFinalSeal(weak,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(weak,f.path,f.doc,pinned,cert.sourceDomain,sealId),/UNANIMOUS_SEAL_REQUIRED/);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,stage:'0x'+stage,sealId:'0x'+sealId,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4GovernedWitnessExecutionTest','-vvv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_GOVERNED_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testGovernedWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('unanimous fenced witness proofs execute through epoch-bound Safe and reserve 10',t=>{
 const factory='000000000000000000000000000000000000f126';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const stage=createAddress(factory,1),asset=createAddress(stage,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'epoch-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'epoch-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
 const weak=join(f.dir,'epoch-weak.db');execFileSync('python3',['legacy_witness.py','init',weak],{cwd,input:'{}'});
 publishFinalSeal(weak,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(weak,f.path,f.doc,pinned,cert.sourceDomain,sealId),/UNANIMOUS_SEAL_REQUIRED/);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,stage:'0x'+stage,sealId:'0x'+sealId,
 sourceDomain:'0x'+cert.sourceDomain,campaign:'0x'+cert.campaign,
 eligibilityCommitment:'0x'+cert.eligibilityCommitment,reservationCheckpoint:'0x'+cert.reservationCheckpoint,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4EpochWitnessExecutionTest','-vvv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_EPOCH_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testEpochWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('unanimous fenced witness proofs execute through role-separated epoch-bound Safe and reserve 10',t=>{
 const factory='000000000000000000000000000000000000f127';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const stage=createAddress(factory,1),asset=createAddress(stage,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'separated-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'separated-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
 const weak=join(f.dir,'separated-weak.db');execFileSync('python3',['legacy_witness.py','init',weak],{cwd,input:'{}'});
 publishFinalSeal(weak,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(weak,f.path,f.doc,pinned,cert.sourceDomain,sealId),/UNANIMOUS_SEAL_REQUIRED/);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,stage:'0x'+stage,sealId:'0x'+sealId,
 sourceDomain:'0x'+cert.sourceDomain,campaign:'0x'+cert.campaign,
 eligibilityCommitment:'0x'+cert.eligibilityCommitment,reservationCheckpoint:'0x'+cert.reservationCheckpoint,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4SeparatedWitnessExecutionTest','-vvv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_SEPARATED_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testSeparatedWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('unanimous fenced witness proofs execute through burn-aware epoch-bound Safe and reserve 10',t=>{
 const factory='000000000000000000000000000000000000f128';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const stage=createAddress(factory,1),asset=createAddress(stage,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'burn-aware-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'burn-aware-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
 const weak=join(f.dir,'burn-aware-weak.db');execFileSync('python3',['legacy_witness.py','init',weak],{cwd,input:'{}'});
 publishFinalSeal(weak,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(weak,f.path,f.doc,pinned,cert.sourceDomain,sealId),/UNANIMOUS_SEAL_REQUIRED/);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,stage:'0x'+stage,sealId:'0x'+sealId,
 sourceDomain:'0x'+cert.sourceDomain,campaign:'0x'+cert.campaign,
 eligibilityCommitment:'0x'+cert.eligibilityCommitment,reservationCheckpoint:'0x'+cert.reservationCheckpoint,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4BurnAwareWitnessExecutionTest','-vvv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_BURN_AWARE_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testBurnAwareWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('unanimous fenced witness proofs execute through transfer-gated epoch-bound Safe and reserve 10',t=>{
 const factory='000000000000000000000000000000000000f129';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const stage=createAddress(factory,1),asset=createAddress(stage,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'transfer-gated-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'transfer-gated-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
 const weak=join(f.dir,'transfer-gated-weak.db');execFileSync('python3',['legacy_witness.py','init',weak],{cwd,input:'{}'});
 publishFinalSeal(weak,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(weak,f.path,f.doc,pinned,cert.sourceDomain,sealId),/UNANIMOUS_SEAL_REQUIRED/);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,stage:'0x'+stage,sealId:'0x'+sealId,
 sourceDomain:'0x'+cert.sourceDomain,campaign:'0x'+cert.campaign,
 eligibilityCommitment:'0x'+cert.eligibilityCommitment,reservationCheckpoint:'0x'+cert.reservationCheckpoint,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4TransferGatedWitnessExecutionTest','-vvv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_TRANSFER_GATED_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testTransferGatedWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});

test('unanimous fenced witness proofs execute through owner-consent epoch-bound Safe and reserve 10',t=>{
 const factory='000000000000000000000000000000000000f130';
 const createAddress=(creator,n)=>execFileSync('cast',['keccak','0xd694'+creator+n.toString(16).padStart(2,'0')],{encoding:'utf8'}).trim().slice(-40).toLowerCase();
 const stage=createAddress(factory,1),asset=createAddress(stage,1),claimContract=createAddress(asset,11);
 const f=fixture(t,{asset,claimContract});f.reserve(0);f.reserve(1);
 const path=join(f.dir,'owner-consent-witness.db');execFileSync('python3',['legacy_witness.py','init',path],{cwd,input:'{}'});
 const keys=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=keys.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const manifest=digest('climb-v4-legacy-manifest-v1',{...f.doc,records:ordered(f.doc.records)});
 const cert={schema:'climb-v4-synthetic-final-seal-v1',sourceDomain:f.cfg.sourceDomain,campaign:f.cfg.campaign,
 eligibilityCommitment:f.cfg.eligibilityCommitment,reservationCheckpoint:f.expected,manifest,
 claimContract,asset,cutoff:'100',budgetRaw:'100'};
 const sealId=createHash('sha256').update(checkpointBytes(cert)).digest('hex');
 const signatures=keys.map((k,i)=>{
  const journal=join(f.dir,'owner-consent-fence-'+i+'.db');initializeSignerFence(journal,k.privateKey,pinned);
  return signFencedFinalSeal(journal,cert,k.privateKey,pinned,cert.sourceDomain,sealId);
 });
 publishFinalSeal(path,cert,signatures,pinned,cert.sourceDomain);
 const r=buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,sealId);
 assert.throws(()=>buildFencedProofs(path,f.path,f.doc,pinned,cert.sourceDomain,h(99)),/EXTERNAL_SEAL_MISMATCH/);
 const weak=join(f.dir,'owner-consent-weak.db');execFileSync('python3',['legacy_witness.py','init',weak],{cwd,input:'{}'});
 publishFinalSeal(weak,cert,signatures.slice(0,2),pinned,cert.sourceDomain);
 assert.throws(()=>buildFencedProofs(weak,f.path,f.doc,pinned,cert.sourceDomain,sealId),/UNANIMOUS_SEAL_REQUIRED/);
 assert.equal(r.authorization,false);assert.equal(r.sealId,sealId);assert.equal(r.claims.length,2);
 const vector={root:r.root,manifest:r.manifest,instance:r.instance,asset:r.asset,stage:'0x'+stage,sealId:'0x'+sealId,
 sourceDomain:'0x'+cert.sourceDomain,campaign:'0x'+cert.campaign,
 eligibilityCommitment:'0x'+cert.eligibilityCommitment,reservationCheckpoint:'0x'+cert.reservationCheckpoint,
 cutoff:r.cutoffSlot,budget:r.budgetRaw,
 a:{...r.claims[0],sourceId:'0x'+r.claims[0].sourceId},
 b:{...r.claims[1],sourceId:'0x'+r.claims[1].sourceId}};
 const output=execFileSync('forge',['test','--match-contract','V4OwnerConsentWitnessExecutionTest','-vvv'],{
 cwd:join(cwd,'..'),env:{...process.env,FOUNDRY_TEST:'integration',V4_OWNER_CONSENT_WITNESSED_VECTOR:JSON.stringify(vector)},
 encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testOwnerConsentWitnessExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
});
