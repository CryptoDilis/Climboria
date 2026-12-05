import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function experimentalManifest(manifest) {
  assert.deepEqual(manifest.dependencies, {"@solana/web3.js":"1.98.4"});
  assert.deepEqual(manifest.devDependencies, {esbuild:"0.25.12"});
  assert.equal(manifest.private,true);
  assert.equal(manifest.overrides,undefined,"Do not replace existing override policy");
  return {...manifest,overrides:{jayson:{"uuid":"11.1.1","stream-json":"3.6.0"}}};
}

export function verifyExperimentLock(lock) {
  const packages = lock.packages;
  assert.equal(packages["node_modules/jayson"]?.version,"4.3.0","Do not change the historical parent during this experiment");
  for (const [name,expected] of [["uuid","11.1.1"],["stream-json","3.6.0"]]) {
    const path = "node_modules/jayson/node_modules/"+name;
    const resolved = packages[path] ?? packages["node_modules/"+name];
    assert.equal(resolved?.version,expected,"Expected jayson-scoped resolution for "+name);
  }
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode,path] = process.argv.slice(2);
  assert.ok(path);
  const value=JSON.parse(readFileSync(path,"utf8"));
  if(mode==="manifest") writeFileSync(path,JSON.stringify(experimentalManifest(value),null,2)+"\n");
  else if(mode==="lock") verifyExperimentLock(value);
  else throw new Error("Unknown mode");
}
