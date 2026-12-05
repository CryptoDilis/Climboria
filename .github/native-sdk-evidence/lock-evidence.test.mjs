import assert from "node:assert/strict";
import test from "node:test";
import { inspectLock } from "./lock-evidence.mjs";

function fixture() {
  const integrity = "sha512-" + Buffer.alloc(64).toString("base64");
  const entry = (name, version) => ({ version, resolved: "https://registry.npmjs.org/" + name + "/-/" + name.split("/").at(-1) + "-" + version + ".tgz", integrity });
  return { lockfileVersion: 3, packages: {
    "": { dependencies: { "@solana/web3.js": "1.98.4" }, devDependencies: { esbuild: "0.25.12" } },
    "node_modules/@solana/web3.js": { ...entry("@solana/web3.js", "1.98.4"), license: "MIT" },
    "node_modules/esbuild": { ...entry("esbuild", "0.25.12"), dev: true },
    "node_modules/@esbuild/linux-x64": { ...entry("@esbuild/linux-x64", "0.25.12"), optional: true, dev: true },
    "node_modules/@solana/web3.js/node_modules/example": entry("example", "2.0.0")
  } };
}
test("Candidate graph preserves optional and nested dependencies and discloses missing license metadata", () => {
  const result = inspectLock(fixture());
  assert.equal(result.status, "candidate-unreviewed");
  assert.equal(result.packages.length, 4);
  assert.equal(result.missingLicenseMetadata.length, 3);
  assert.ok(result.packages.some(p => p.optional && p.dev));
});
test("Reject version changes, ranges, missing integrity, foreign registries, links and bundled dependencies", () => {
  for (const mutate of [
    l => { l.lockfileVersion = 2; },
    l => { l.packages[""].dependencies["@solana/web3.js"] = "^1.98.4"; },
    l => { l.packages["node_modules/@solana/web3.js"].version = "1.99.0"; },
    l => { l.packages["node_modules/esbuild"].version = "0.26.0"; },
    l => { l.packages["node_modules/esbuild"].integrity = "sha1-abc"; },
    l => { l.packages["node_modules/esbuild"].resolved = "https://registry.npmjs.org.evil.test/a.tgz"; },
    l => { l.packages["node_modules/esbuild"].resolved = "https://registry.npmjs.org/a.tgz?x=y"; },
    l => { l.packages["node_modules/esbuild"].link = true; },
    l => { l.packages["node_modules/esbuild"].inBundle = true; },
    l => { l.packages["node_modules/esbuild"].version = "latest"; }
  ]) {
    const lock = fixture();
    mutate(lock);
    assert.throws(() => inspectLock(lock));
  }
});
