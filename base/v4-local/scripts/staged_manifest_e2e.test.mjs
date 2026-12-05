// Local synthetic composition. The test observes a Forge state, not a finalized chain header.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {manifestBytes,manifestId,verifyStagedManifest} from './staged_manifest_auth.mjs';
const cwd=fileURLToPath(new URL('..',import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const keccak=h=>execFileSync('cast',['keccak','0x'+h],{cwd,encoding:'utf8',timeout:10000}).trim().slice(2);
const word=n=>BigInt(n).toString(16).padStart(64,'0');
function extract(output,label,count){
 const matches=Array.from(output.matchAll(new RegExp('^\\s*'+label+': (0x[0-9a-f]+)\\s*$','gm')));
 assert.equal(matches.length,1,label+' cardinality');
 const hex=matches[0][1].slice(2);assert.equal(hex.length,count*64);
 return {hex,words:hex.match(/.{64}/g)};
}
function address(w){assert.match(w,/^0{24}[0-9a-f]{40}$/);return w.slice(24);}
function number(w){return BigInt('0x'+w).toString();}
test('actual local staged admission ABI is recomputed and unanimously authenticated offline',()=>{
 const output=execFileSync('forge',['test','--match-contract','V4ObservedManifestExecutionTest','-vvv'],{
  cwd,env:{...process.env,FOUNDRY_TEST:'integration'},encoding:'utf8',timeout:120000,maxBuffer:1048576});
 assert.match(output,/\[PASS\] testObservedManifestExecution\(/);
 assert.match(output,/1 tests passed, 0 failed, 0 skipped/);
 const a=extract(output,'V4_OBSERVED_EXPECTED_ABI',17),b=extract(output,'V4_OBSERVED_METADATA_ABI',7);
 const [controller,controllerHash,wallet,ownersHash,nonce,epoch,stage,plan,record,asset,assetHash,manifest,
  marketing,team,advisor,legacyCommitment,calendar]=a.words;
 const [bootstrap,bootstrapRecord,admission,admissionHash,admissionEvidence,observationBlock,observationTimestamp]=b.words;
 // Independent ABI layout: dynamic string head offset, chain, admission address,
 // 17 static Expected words, then length and zero-padded UTF-8 domain.
 const domain=Buffer.from('CLIMB_V4_LOCAL_STAGED_ADMISSION_EVIDENCE_V1','ascii');
 const tail=word(domain.length)+domain.toString('hex').padEnd(Math.ceil(domain.length/32)*64,'0');
 assert.equal(keccak(word(20*32)+word(31337)+admission+a.hex+tail),admissionEvidence);
 assert.equal(number(nonce),'0');assert.equal(number(epoch),'1');
 assert.equal(number(calendar),number(observationTimestamp));assert.equal(number(observationBlock),'123');
 const sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim();
 // Require both clean capture files from this exact CI checkout; no fallback to
 // a standalone raw artifact digest. Compare the actual integration build too.
 const buildA=readFileSync(process.env.V4_BUILD_A),buildB=readFileSync(process.env.V4_BUILD_B);
 assert.ok(buildA.equals(buildB),'clean compiler evidence mismatch');
 const bundle=JSON.parse(buildA);
 assert.equal(bundle.schema,'climb-v4-local-artifacts-v1');
 assert.equal(bundle.releaseStatus,'TESTNET_NO_GO_MAINNET_NO_GO');
 assert.equal(bundle.commit,sourceCommit);
 assert.equal(Object.keys(bundle.contracts).length,81);
 assert.deepEqual(bundle.dependencies,{'openzeppelin-contracts':'dc44c9f1a4c3b10af99492eed84f83ed244203f6',
  'safe-contracts':'bf943f80fec5ac647159d26161446ac5d716a294'});
 const name='V4StagedGenesisAdmissionLocal',entry=bundle.contracts[name+'.sol:'+name];
 const artifact=JSON.parse(readFileSync(join(cwd,'out',name+'.sol',name+'.json')));
 const code=artifact.deployedBytecode.object;
 assert.match(code,/^0x(?:[0-9a-fA-F]{2})+$/);
 assert.deepEqual(entry.runtimeTemplate.immutableReferences,{});
 assert.deepEqual(entry.runtimeTemplate.linkReferences,{});
 assert.deepEqual(artifact.deployedBytecode.immutableReferences??{},{});
 assert.deepEqual(artifact.deployedBytecode.linkReferences??{},{});
 const raw=Buffer.from(code.slice(2),'hex');
 assert.equal(raw.length,entry.runtimeTemplate.bytes);
 assert.equal(sha(raw),entry.runtimeTemplate.sha256);
 assert.equal(keccak(raw.toString('hex')),admissionHash);
 assert.equal(entry.compiler.startsWith('0.8.19+'),true);
 assert.equal(entry.settings.evmVersion,'london');
 assert.deepEqual(entry.settings.optimizer,{enabled:true,runs:200});
 const compilerEvidenceSha256=sha(buildA);
 // Explicitly synthetic observation identifier, NOT an Ethereum block hash.
 const observationHash=sha(Buffer.from('CLIMB_V4_SYNTHETIC_FORGE_OBSERVATION_V1\0'+a.hex+b.hex,'ascii'));
 const t=BigInt(number(observationTimestamp));
 const x={schema:'climb-v4-local-staged-manifest-v1',chainId:'31337',releaseStatus:'TESTNET_NO_GO_MAINNET_NO_GO',
  sourceCommit,compilerEvidenceSha256,bootstrap:address(bootstrap),bootstrapRecord,controller:address(controller),controllerHash,
  wallet:address(wallet),ownersHash,nonce:number(nonce),epoch:number(epoch),stage:address(stage),plan,record,asset:address(asset),assetHash,
  manifest,marketing:address(marketing),team:address(team),advisor:address(advisor),legacyCommitment,calendar:number(calendar),
  admission:address(admission),admissionHash,admissionEvidence,observationBlock:number(observationBlock),observationHash,
  observationTimestamp:t.toString(),issuedAt:(t+1n).toString(),expiresAt:(t+301n).toString()};
 const ks=Array.from({length:3},()=>generateKeyPairSync('ed25519'));
 const pinned=ks.map(k=>k.publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'));
 const signed=y=>ks.map((k,i)=>({key:pinned[i],signature:sign(null,manifestBytes(y),k.privateKey).toString('hex')}));
 const expected=Object.freeze({...x}),id=manifestId(expected),now=(t+2n).toString();
 const signatures=signed(x);
 const result=verifyStagedManifest(x,signatures,expected,pinned,id,now);
 assert.equal(result.authorization,false);assert.equal(result.admissionEvidence,admissionEvidence);
 assert.equal(result.manifestId,id);
 const changed={...x,admissionEvidence:sha(Buffer.from('different observation'))};
 assert.throws(()=>verifyStagedManifest(changed,signed(changed),expected,pinned,id,now),/EXTERNAL_MANIFEST_MISMATCH/);
 assert.throws(()=>verifyStagedManifest(x,signed(x),expected,pinned,id,x.expiresAt),/STALE_MANIFEST/);
 const changedBuild={...x,compilerEvidenceSha256:sha(Buffer.from('different compiler evidence'))};
 assert.throws(()=>verifyStagedManifest(changedBuild,signed(changedBuild),expected,pinned,id,now),/EXTERNAL_MANIFEST_MISMATCH/);
 // Export only fixture public keys and signatures. Never export private keys.
 writeFileSync(join(dirname(process.env.V4_OBSERVED_MANIFEST_OUTPUT),'admission-runtime.hex'),'0x'+raw.toString('hex')+'\n',{flag:'wx'});
 // Fixture trust is deliberately outside the evidence bundle, not an independent approval.
 writeFileSync(process.env.V4_SYNTHETIC_REVIEW_TRUST,JSON.stringify({schema:'climb-v4-local-review-trust-v1',
  sourceCommit,compilerEvidenceSha256,manifestId:id,verifiedAt:now,reviewerPublicKeys:pinned,manifest:expected
 },null,2)+'\n',{flag:'wx'});
 writeFileSync(process.env.V4_OBSERVED_MANIFEST_OUTPUT,JSON.stringify({
  schema:'climb-v4-local-observed-manifest-evidence-v1',status:'SYNTHETIC_EVIDENCE_ONLY_NO_GO',
  authorization:false,observationKind:'FORGE_SYNTHETIC_NOT_CHAIN_HEADER',compilerEvidenceKind:'EXACT_BUILD_A_FILE_SHA256',
  manifest:x,manifestId:id,reviewerPublicKeys:pinned,signatures,verifiedAt:now,result
 },null,2)+'\n',{flag:'wx'});
});
