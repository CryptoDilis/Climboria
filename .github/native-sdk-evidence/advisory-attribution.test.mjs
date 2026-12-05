import assert from "node:assert/strict";
import test from "node:test";
import { attributeAdvisories } from "./advisory-attribution.mjs";
function fixture(){
  const lock={packages:{"node_modules/sdk":{version:"1.0.0"},"node_modules/dep":{version:"2.0.0"}}};
  const meta={outputs:{"out/native-sdk.mjs":{exports:["VersionedTransaction"],imports:[],inputs:{
    "node_modules/sdk/index.js":{bytesInOutput:20},"node_modules/dep/index.js":{bytesInOutput:0}
  }}}};
  const audit={auditReportVersion:2,vulnerabilities:{
    sdk:{name:"sdk",severity:"moderate",nodes:["node_modules/sdk"],via:["dep"]},
    dep:{name:"dep",severity:"moderate",nodes:["node_modules/dep"],via:[{url:"https://github.com/advisories/example",title:"Example",severity:"moderate"}]}
  },metadata:{vulnerabilities:{info:0,low:0,moderate:2,high:0,critical:0,total:2}}};
  return {audit,lock,meta};
}
test("Keep all direct and dependency-linked findings unresolved, including zero-output nodes",()=>{
  const {audit,lock,meta}=fixture();
  const r=attributeAdvisories(audit,lock,meta);
  assert.equal(r.nativeReleaseApproved,false);
  assert.equal(r.findings.length,2);
  assert.equal(r.findings[0].nodes[0].bytesInOutput,0);
  assert.equal(r.findings[0].directAdvisories.length,1);
  assert.equal(r.findings[1].nodes[0].bytesInOutput,20);
  assert.deepEqual(r.findings[1].dependencyLinks,["dep"]);
  assert.ok(r.findings.every(f=>f.disposition==="unresolved"));
});
test("Reject mismatched node identities, unavailable evidence, broken links and inconsistent totals",()=>{
  for(const mutate of [
    f=>delete f.lock.packages["node_modules/dep"],
    f=>f.audit.vulnerabilities.dep.nodes=["node_modules/sdk"],
    f=>f.audit.vulnerabilities.sdk.via=["unknown"],
    f=>f.audit.metadata.vulnerabilities.total=0,
    f=>f.audit.error={message:"unavailable"},
    f=>f.meta.outputs["out/native-sdk.mjs"].imports.push({path:"external"})
  ]){
    const f=fixture();mutate(f);
    assert.throws(()=>attributeAdvisories(f.audit,f.lock,f.meta));
  }
});
test("A zero-finding audit is evidence only, never native approval",()=>{
  const {audit,lock,meta}=fixture();
  audit.vulnerabilities={};
  audit.metadata.vulnerabilities.moderate=0;
  audit.metadata.vulnerabilities.total=0;
  const r=attributeAdvisories(audit,lock,meta);
  assert.equal(r.nativeReleaseApproved,false);
  assert.equal(r.status,"candidate-unreviewed");
});
