import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const script=fileURLToPath(new URL("./jayson-loopback.mjs",import.meta.url));
test("only observed missing legacy module yields explicit rejection exit code",()=>{
  const root=mkdtempSync(join(tmpdir(),"sdk-parent-test-"));
  try {
    mkdirSync(join(root,"node_modules/jayson"),{recursive:true});
    writeFileSync(join(root,"package.json"),"{}");
    const entry=join(root,"node_modules/jayson/index.js");
    for(const [code,message,expected] of [
      ["MODULE_NOT_FOUND","Cannot find module '/tmp/stream-json/src/streamers/StreamValues'",42],
      ["MODULE_NOT_FOUND","Cannot find module 'unrelated'",1],
      ["ERR_OTHER","Cannot find module '/tmp/stream-json/src/streamers/StreamValues'",1]
    ]){
      writeFileSync(entry,"throw Object.assign(new Error("+JSON.stringify(message)+"),{code:"+JSON.stringify(code)+"});");
      const run=spawnSync(process.execPath,[script,root],{encoding:"utf8",timeout:5000});
      assert.equal(run.status,expected,run.stderr);
      assert.equal(run.stderr.includes("REJECTED: parent jayson"),expected===42);
    }
  } finally {rmSync(root,{recursive:true,force:true});}
});
