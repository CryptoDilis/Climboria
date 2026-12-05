import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { inventoryContributions } from "./bundled-license-evidence.mjs";

const severities = ["info", "low", "moderate", "high", "critical"];

export function attributeAdvisories(audit, lock, meta) {
  assert.equal(audit?.auditReportVersion, 2);
  assert.ok(!audit.error && audit.vulnerabilities && audit.metadata?.vulnerabilities);
  const totals = Object.fromEntries(severities.map(s=>[s,0]));
  const inventory = inventoryContributions(meta);
  const contributions = new Map(inventory.packages);
  const findings = [];
  for (const [name, entry] of Object.entries(audit.vulnerabilities).sort(([a],[b])=>a.localeCompare(b,"en"))) {
    assert.equal(entry.name,name);
    assert.ok(severities.includes(entry.severity));
    assert.ok(Array.isArray(entry.nodes) && entry.nodes.length > 0 && new Set(entry.nodes).size === entry.nodes.length);
    assert.ok(Array.isArray(entry.via) && entry.via.length > 0);
    totals[entry.severity]++;
    const nodes = entry.nodes.map(path => {
      const pkg = lock.packages[path];
      assert.ok(pkg && typeof pkg.version === "string", "Audit node missing from exact lock: " + path);
      const suffix = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
      assert.equal(pkg.name ?? suffix,name,"Audit identity differs from lock node");
      const bytesInOutput = contributions.get(path) ?? 0;
      return {path,version:pkg.version,bytesInOutput,
        attribution:bytesInOutput > 0 ? "positive-output-attribution" : "no-positive-output-attribution"};
    });
    const directAdvisories = [];
    const dependencyLinks = [];
    for (const via of entry.via) {
      if (typeof via === "string") {
        assert.ok(Object.hasOwn(audit.vulnerabilities,via),"Unresolved audit dependency link");
        dependencyLinks.push(via);
      } else {
        assert.ok(via && typeof via.url === "string" && typeof via.title === "string" &&
          severities.includes(via.severity),"Malformed advisory");
        directAdvisories.push({url:via.url,title:via.title,severity:via.severity,range:via.range ?? null});
      }
    }
    findings.push({name,severity:entry.severity,nodes,directAdvisories,dependencyLinks,
      fixAvailable:entry.fixAvailable ?? null,disposition:"unresolved"});
  }
  for (const severity of severities) assert.equal(audit.metadata.vulnerabilities[severity],totals[severity],"Audit severity count mismatch");
  assert.equal(audit.metadata.vulnerabilities.total,findings.length,"Audit total mismatch");
  return {schema:1,status:"candidate-unreviewed",nativeReleaseApproved:false,
    totals:{...totals,total:findings.length},findings,
    limitations:["Package output attribution is not function reachability or exploitability proof.",
      "Absence of positive output attribution does not waive installation or build-time risk.",
      "A clean registry response alone cannot approve native release."]};
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [audit,lock,meta,output] = process.argv.slice(2);
  assert.ok(audit && lock && meta && output,"Usage: advisory-attribution.mjs AUDIT LOCK META OUTPUT");
  const read = path=>JSON.parse(readFileSync(path,"utf8"));
  const report = attributeAdvisories(read(audit),read(lock),read(meta));
  writeFileSync(output,JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify({status:report.status,totals:report.totals,nativeReleaseApproved:false}));
}
