import test from "node:test";
import assert from "node:assert/strict";
import {blobId,parseManifest,verifyManifest,verifyFrozenAnchor,required,target} from "./verify-review-manifest.mjs";
const bytes=Buffer.from("hello\n");
const prefix="https://github.com/CryptoDilis/Climboria/blob/"+target+"/";
const row=p=>"| ["+p+"]("+prefix+p+") | `"+blobId(bytes)+"` |";
const manifest=(rows=required.map(row))=>["## Frozen source identity manifest (2026-12-06 UTC)","| Exact pinned source | Git blob SHA-1 |","|---|---|",...rows,"## Next"].join("\n");
test("Git blob hash uses exact bytes and header",()=>assert.equal(blobId(bytes),"ce013625030ba8dba906f756967f9e9ca394464a"));
test("all required files verified without approving production",async()=>{
 const r=await verifyManifest(manifest(),async()=>bytes);
 assert.deepEqual(r,{checked:17,reviewTarget:target,productionApproved:false});
});
test("reject missing, duplicate, unknown, wrong ref and malformed rows",()=>{
 const rows=required.map(row);
 for(const bad of [rows.slice(1),[...rows,rows[0]],[...rows,row("unknown")],rows.map((r,i)=>i?r:r.replace(target,"main")),rows.map((r,i)=>i?r:r.replace(blobId(bytes),"0"))]){
  assert.throws(()=>parseManifest(manifest(bad)));
 }
});
test("reject changed or missing source bytes",async()=>{
 await assert.rejects(verifyManifest(manifest(),async p=>p===required[0]?Buffer.from("changed"):bytes),/Source mismatch/);
 await assert.rejects(verifyManifest(manifest(),async()=>{throw Error("missing");}),/missing/);
});

test("anchor rejects incorrect checkout identity and coordinated manifest/source change",()=>{
 assert.deepEqual(verifyFrozenAnchor(manifest(),target,()=>blobId(bytes)),{anchored:17,reviewTarget:target,productionApproved:false});
 assert.throws(()=>verifyFrozenAnchor(manifest(),"0".repeat(40),()=>blobId(bytes)),/checkout commit mismatch/);
 const forged=manifest().replace(blobId(bytes),blobId(Buffer.from("changed")));
 assert.throws(()=>verifyFrozenAnchor(forged,target,()=>blobId(bytes)),/Frozen Git object mismatch/);
 assert.throws(()=>verifyFrozenAnchor(manifest(),target,()=>{throw Error("missing object");}),/missing object/);
});
