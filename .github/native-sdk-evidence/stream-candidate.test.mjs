import assert from "node:assert/strict";
import test from "node:test";
import {chooseCandidate,configure,checkLock} from "./stream-candidate.mjs";
test("select smallest stable 3.x above recorded affected range",()=>{
  assert.equal(chooseCandidate(["3.6.0","3.6.1-beta.1","4.0.0"]),null);
  assert.equal(chooseCandidate(["3.10.0","3.7.0","3.6.2","3.6.1","3.6.0"]),"3.6.1");
  assert.throws(()=>chooseCandidate({version:"3.6.1"}));
});
test("scoped candidate must be exact and not overwrite policy",()=>{
  const manifest={private:true,dependencies:{"@solana/web3.js":"1.98.4"},devDependencies:{esbuild:"0.25.12"}};
  assert.deepEqual(configure(manifest,"3.6.1").overrides,{jayson:{uuid:"11.1.1","stream-json":"3.6.1"}});
  for(const version of ["3.6.0","^3.6.1","4.0.0","3.6.1-beta"])assert.throws(()=>configure(manifest,version));
  assert.throws(()=>configure({...manifest,overrides:{}},"3.6.1"));
  const lock={packages:{"node_modules/jayson":{version:"4.3.0"},"node_modules/uuid":{version:"11.1.1"},"node_modules/stream-json":{version:"3.6.1"}}};
  checkLock(lock,"3.6.1");
  lock.packages["node_modules/jayson/node_modules/stream-json"]={version:"3.6.0"};
  assert.throws(()=>checkLock(lock,"3.6.1"));
});
