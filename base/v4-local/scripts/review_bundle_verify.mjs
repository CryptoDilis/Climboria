// Offline historical review of LOCAL synthetic evidence. No network or release authority.
// External expected manifest, reviewer keys, source SHA and bundle digest are mandatory.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {manifestId,verifyStagedManifest} from './staged_manifest_auth.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const fail=s=>{throw new Error(s);};
const check=(b,s)=>{if(!b)fail(s);};
const hex=(s,n)=>typeof s==='string'&&s.length===n*2&&/^[0-9a-f]+$/.test(s)&&!/^0+$/.test(s);
const word=n=>BigInt(n).toString(16).padStart(64,'0');
const addr=a=>'0'.repeat(24)+a;
const hash=h=>execFileSync('cast',['keccak','0x'+h],{encoding:'utf8',timeout:10000,maxBuffer:1024}).trim().slice(2);
const NAMES=['build-a.json','build-b.json','factory-pin-candidate.json','observed-manifest.json','admission-runtime.hex'];
const PINS={'openzeppelin-contracts':'dc44c9f1a4c3b10af99492eed84f83ed244203f6','safe-contracts':'bf943f80fec5ac647159d26161446ac5d716a294'};
// Match the Python producer's canonical JSON (numeric object keys must not
// be reordered by JavaScript). Reject duplicate keys and nonfinite numbers.
function parse(raw,pretty=false){
 check(Buffer.isBuffer(raw)&&raw.length>0&&raw.length<=16*1024*1024,'EVIDENCE_SIZE');
 const code=`import json,sys
def pairs(items):
 d={}
 for k,v in items:
  if k in d: raise ValueError("duplicate key")
  d[k]=v
 return d
def invalid(x): raise ValueError("nonfinite")
raw=sys.stdin.buffer.read()
x=json.loads(raw,object_pairs_hook=pairs,parse_constant=invalid)
if sys.argv[1]=="compact":
 if raw != (json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=True)+"\\n").encode(): raise ValueError("noncanonical")
`;
 try{execFileSync('python3',['-c',code,pretty?'pretty':'compact'],{input:raw,timeout:10000,maxBuffer:1024,stdio:['pipe','pipe','pipe']});}
 catch{fail('NONCANONICAL_JSON');}
 const x=JSON.parse(raw.toString('utf8'));
 if(pretty)check(Buffer.from(JSON.stringify(x,null,2)+'\n').equals(raw),'NONCANONICAL_JSON');
 return x;
}
export function readReviewTrust(path){
 const st=statSync(path);check(st.isFile()&&st.size>0&&st.size<=1048576,'TRUST_SIZE');
 return parse(readFileSync(path),true);
}
export function verifyReviewBundle(dir,trust){
 check(trust&&Object.keys(trust).length===7&&trust.schema==='climb-v4-local-review-trust-v1'&&
  hex(trust.sourceCommit,20)&&hex(trust.compilerEvidenceSha256,32)&&hex(trust.manifestId,32)&&
  typeof trust.verifiedAt==='string','EXTERNAL_TRUST_REQUIRED');
 const read=n=>{
  const path=join(dir,n),stat=statSync(path);
  check(stat.isFile()&&stat.size>0&&stat.size<=16*1024*1024,'EVIDENCE_SIZE');
  return readFileSync(path);
 };
 const raw=Object.fromEntries(NAMES.map(n=>[n,read(n)]));
 const checksum=read('SHA256SUMS').toString('ascii');
 const expectedChecksums=NAMES.map(n=>sha(raw[n])+'  '+n+'\n').join('');
 check(checksum===expectedChecksums,'CHECKSUM_MISMATCH');
 check(raw[NAMES[0]].equals(raw[NAMES[1]]),'BUILD_MISMATCH');
 check(sha(raw[NAMES[0]])===trust.compilerEvidenceSha256,'EXTERNAL_BUILD_MISMATCH');
 const a=parse(raw[NAMES[0]]),pins=parse(raw[NAMES[2]]),e=parse(raw[NAMES[3]],true);
 check(a.schema==='climb-v4-local-artifacts-v1'&&a.releaseStatus==='TESTNET_NO_GO_MAINNET_NO_GO'&&
  a.commit===trust.sourceCommit&&isDeepStrictEqual(a.dependencies,PINS)&&Object.keys(a.contracts).length===81,
  'BUILD_DOMAIN_MISMATCH');
 check(pins.schema==='climb-v4-factory-pin-candidate-v1'&&pins.status==='LOCAL_REPRODUCIBLE_EVIDENCE_ONLY_NO_GO'&&
  pins.authorization===false&&pins.commit===a.commit&&pins.compilerEvidenceSha256===sha(raw[NAMES[0]].subarray(0,-1)),
  'FACTORY_EVIDENCE_MISMATCH');
 check(e.schema==='climb-v4-local-observed-manifest-evidence-v1'&&e.authorization===false&&
  e.status==='SYNTHETIC_EVIDENCE_ONLY_NO_GO'&&e.observationKind==='FORGE_SYNTHETIC_NOT_CHAIN_HEADER'&&
  e.compilerEvidenceKind==='EXACT_BUILD_A_FILE_SHA256','ENVELOPE_DOMAIN_MISMATCH');
 const factories=['V4ModularStakeFactoryLocal','V4ModularDistributionFactoryLocal','V4ModularGovernanceFactoryLocal','V4ModularLegacyFactoryLocal'];
 const expectedFactories=factories.map((name,index)=>{
  const item=a.contracts['V4ModularFactoriesLocal.sol:'+name],rt=item.runtimeTemplate;
  check(hex(rt.sha256,32)&&typeof rt.keccak256==='string'&&rt.keccak256.startsWith('0x')&&hex(rt.keccak256.slice(2),32)&&
   Number.isInteger(rt.bytes)&&rt.bytes>0&&rt.bytes<=24576&&hex(item.metadataSha256,32)&&
   isDeepStrictEqual(rt.linkReferences,{})&&isDeepStrictEqual(rt.immutableReferences,{}),'FACTORY_ENTRY_INVALID');
  return {index,name,runtimeKeccak256:rt.keccak256,runtimeSha256:rt.sha256,runtimeBytes:rt.bytes,metadataSha256:item.metadataSha256};
 });
 check(isDeepStrictEqual(pins.factories,expectedFactories),'FACTORY_ROWS_MISMATCH');
 check(Object.keys(e).length===11,'ENVELOPE_SHAPE');
 const x=e.manifest;
 check(e.manifestId===trust.manifestId&&e.verifiedAt===trust.verifiedAt&&
  manifestId(x)===trust.manifestId&&x.sourceCommit===trust.sourceCommit&&
  x.compilerEvidenceSha256===trust.compilerEvidenceSha256,'EXTERNAL_MANIFEST_MISMATCH');
 check(isDeepStrictEqual([...e.reviewerPublicKeys].sort(),[...trust.reviewerPublicKeys].sort()),'REVIEWER_MISMATCH');
 const result=verifyStagedManifest(x,e.signatures,trust.manifest,trust.reviewerPublicKeys,trust.manifestId,trust.verifiedAt);
 check(isDeepStrictEqual(result,e.result),'REPORTED_RESULT_MISMATCH');
 const entry=a.contracts['V4StagedGenesisAdmissionLocal.sol:V4StagedGenesisAdmissionLocal'];
 const runtime=raw[NAMES[4]].toString('ascii');
 check(/^0x(?:[0-9a-f]{2})+\n$/.test(runtime),'INVALID_RUNTIME');
 const bytes=Buffer.from(runtime.slice(2,-1),'hex');
 check(entry.compiler.startsWith('0.8.19+')&&entry.settings.evmVersion==='london'&&
  isDeepStrictEqual(entry.settings.optimizer,{enabled:true,runs:200})&&
  isDeepStrictEqual(entry.runtimeTemplate.immutableReferences,{})&&isDeepStrictEqual(entry.runtimeTemplate.linkReferences,{})&&
  bytes.length===entry.runtimeTemplate.bytes&&bytes.length<=24576&&sha(bytes)===entry.runtimeTemplate.sha256&&
  hash(bytes.toString('hex'))===x.admissionHash,'ADMISSION_RUNTIME_MISMATCH');
 const abi=[addr(x.controller),x.controllerHash,addr(x.wallet),x.ownersHash,word(x.nonce),word(x.epoch),addr(x.stage),
  x.plan,x.record,addr(x.asset),x.assetHash,x.manifest,addr(x.marketing),addr(x.team),addr(x.advisor),
  x.legacyCommitment,word(x.calendar)].join('');
 const domain=Buffer.from('CLIMB_V4_LOCAL_STAGED_ADMISSION_EVIDENCE_V1','ascii');
 const tail=word(domain.length)+domain.toString('hex').padEnd(Math.ceil(domain.length/32)*64,'0');
 check(hash(word(640)+word(31337)+addr(x.admission)+abi+tail)===x.admissionEvidence,'ADMISSION_DIGEST_MISMATCH');
 const meta=[addr(x.bootstrap),x.bootstrapRecord,addr(x.admission),x.admissionHash,x.admissionEvidence,
  word(x.observationBlock),word(x.observationTimestamp)].join('');
 check(sha(Buffer.from('CLIMB_V4_SYNTHETIC_FORGE_OBSERVATION_V1\0'+abi+meta,'ascii'))===x.observationHash,
  'OBSERVATION_DIGEST_MISMATCH');
 return Object.freeze({schema:'climb-v4-local-review-result-v1',status:'HISTORICAL_SYNTHETIC_EVIDENCE_ONLY_NO_GO',
  authorization:false,sourceCommit:x.sourceCommit,manifestId:e.manifestId,compilerEvidenceSha256:x.compilerEvidenceSha256,
  admissionEvidence:x.admissionEvidence,verifiedAt:trust.verifiedAt});
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.argv.length!==4)fail('usage: node scripts/review_bundle_verify.mjs BUNDLE_DIR EXTERNAL_TRUST_JSON');
  const result=verifyReviewBundle(process.argv[2],readReviewTrust(process.argv[3]));
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
 }catch(e){process.stderr.write('REVIEW_REJECTED: '+e.message+'\n');process.exitCode=1;}
}
