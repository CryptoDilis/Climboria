import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Registry version evidence, not an advisory waiver. Only consider the
// smallest stable 3.x version beyond the recorded affected range <=3.6.0.
export function chooseCandidate(versions) {
  assert.ok(Array.isArray(versions) && versions.every(v=>typeof v==="string"));
  const stable = versions.filter(v=>/^3\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v))
    .map(v=>({v,parts:v.split(".").map(Number)}))
    .filter(x=>x.parts.every(Number.isSafeInteger))
    .filter(x=>x.parts[1]>6 || x.parts[1]===6 && x.parts[2]>0);
  stable.sort((a,b)=>a.parts[1]-b.parts[1] || a.parts[2]-b.parts[2]);
  return stable[0]?.v ?? null;
}
export function configure(manifest, version) {
  assert.equal(chooseCandidate([version]),version,"Expected stable 3.x candidate beyond recorded range");
  assert.equal(manifest.private,true);
  assert.deepEqual(manifest.dependencies,{"@solana/web3.js":"1.98.4"});
  assert.deepEqual(manifest.devDependencies,{esbuild:"0.25.12"});
  assert.equal(manifest.overrides,undefined);
  return {...manifest,overrides:{jayson:{uuid:"11.1.1","stream-json":version}}};
}
export function checkLock(lock, version) {
  assert.equal(chooseCandidate([version]),version);
  const p=lock.packages;
  assert.equal(p["node_modules/jayson"]?.version,"4.3.0");
  for(const [name,expected] of [["uuid","11.1.1"],["stream-json",version]]) {
    const resolved=p["node_modules/jayson/node_modules/"+name] ?? p["node_modules/"+name];
    assert.equal(resolved?.version,expected);
  }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const [mode,path,version]=process.argv.slice(2);
  const value=JSON.parse(readFileSync(path,"utf8"));
  if(mode==="select") console.log(chooseCandidate(value) ?? "none");
  else if(mode==="manifest") writeFileSync(path,JSON.stringify(configure(value,version),null,2)+"\n");
  else if(mode==="lock") checkLock(value,version);
  else throw new Error("Unknown mode");
}
