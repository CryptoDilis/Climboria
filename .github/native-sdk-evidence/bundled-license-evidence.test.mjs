import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contributingPackages, collectLicenseEvidence, inventoryContributions } from "./bundled-license-evidence.mjs";

const fixture = () => ({ outputs: { "out/native-sdk.mjs": {
  exports:["VersionedTransaction"], imports:[], inputs:{
    "entry.mjs":{bytesInOutput:5},
    "node_modules/@scope/sdk/a.js":{bytesInOutput:10},
    "node_modules/@scope/sdk/b.js":{bytesInOutput:20},
    "node_modules/@scope/sdk/node_modules/nested/index.js":{bytesInOutput:5},
    "node_modules/unused/index.js":{bytesInOutput:0}
  }
} } });
test("Only contributing packages are included; nested identities stay distinct",()=>{
  assert.deepEqual(contributingPackages(fixture()),[["node_modules/@scope/sdk",30],["node_modules/@scope/sdk/node_modules/nested",5]]);
});
test("Reject external output imports, unexpected export or traversal",()=>{
  for (const change of [
    o=>o.imports.push({path:"remote"}),
    o=>o.exports.push("extra"),
    o=>o.inputs["node_modules/../escape.js"]={bytesInOutput:1}
  ]) {
    const meta=fixture();change(meta.outputs["out/native-sdk.mjs"]);
    assert.throws(()=>contributingPackages(meta));
  }
});
test("Record actual license bytes and disclose missing files and version drift",()=>{
  const root=mkdtempSync(join(tmpdir(),"sdk-license-test-"));
  try {
    const paths=["node_modules/@scope/sdk","node_modules/@scope/sdk/node_modules/nested"];
    const lock={packages:{}};
    for (const [i,path] of paths.entries()) {
      mkdirSync(join(root,path),{recursive:true});
      writeFileSync(join(root,path,"package.json"),JSON.stringify({name:i?"nested":"@scope/sdk",version:"1.0.0",license:"MIT"}));
      lock.packages[path]={version:"1.0.0",license:"MIT"};
    }
    writeFileSync(join(root,paths[0],"LICENSE"),"fixture license");
    const output=join(root,"report");
    const r=collectLicenseEvidence(root,output,fixture(),lock);
    assert.equal(r.status,"candidate-unreviewed");
    assert.deepEqual(r.missingLicenseFiles,[paths[1]]);
    assert.equal(readFileSync(join(output,r.packages[0].files[0].archiveName),"utf8"),"fixture license");
    lock.packages[paths[0]].version="2.0.0";
    assert.throws(()=>collectLicenseEvidence(root,join(root,"second"),fixture(),lock),/installed version/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});


test("Attribute disabled browser stubs to their locked package and retain synthetic evidence",()=>{
  const meta=fixture();
  const input="(disabled):node_modules/@scope/sdk/browser.js";
  meta.inputs={[input]:{bytes:0,imports:[]}};
  meta.outputs["out/native-sdk.mjs"].inputs[input]={bytesInOutput:91};
  assert.deepEqual(inventoryContributions(meta),{
    packages:[["node_modules/@scope/sdk",121],["node_modules/@scope/sdk/node_modules/nested",5]],
    synthetic:[{input,packagePath:"node_modules/@scope/sdk",bytesInOutput:91}]
  });
  for(const original of [undefined,{bytes:1,imports:[]},{bytes:0,imports:[{path:"external"}]}]){
    meta.inputs[input]=original;
    assert.throws(()=>inventoryContributions(meta),/Unexpected disabled module metadata/);
  }
});
