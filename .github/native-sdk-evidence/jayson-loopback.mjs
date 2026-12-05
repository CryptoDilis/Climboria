import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { once } from "node:events";

const work=process.argv[2];
assert.ok(work,"Supply isolated build directory");
const require=createRequire(resolve(work,"package.json"));
let jayson;
try {
  jayson=require("jayson");
} catch(error) {
  // Only the observed missing legacy entry is an expected experimental
  // rejection. All other loading or runtime errors still fail the job.
  const missingLegacyEntry = error?.code === "MODULE_NOT_FOUND" &&
    /Cannot find module ['"][^'"]*\/stream-json\/src\/streamers\/StreamValues['"]/.test(error.message);
  if (!missingLegacyEntry) throw error;
  console.error("REJECTED: parent jayson cannot load legacy stream-json StreamValues entry");
  process.exit(42);
}
const server=new jayson.Server({
  echo(args,callback){callback(null,args[0]);}
});
const listener=server.http();
try {
  listener.listen(0,"127.0.0.1");
  await once(listener,"listening");
  const client=jayson.Client.http({host:"127.0.0.1",port:listener.address().port});
  const response=await new Promise((resolve,reject)=>{
    client.request("echo",["climboria-sdk-fixture"],(err,result)=>err?reject(err):resolve(result));
  });
  assert.equal(response.result,"climboria-sdk-fixture");
  assert.equal(response.jsonrpc,"2.0");
  console.log("PASS: parent jayson HTTP JSON-RPC loopback request/response");
} finally {
  await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));
}
// The browser transaction round trip and HTTP smoke do not establish all
// jayson transport compatibility or absence of vulnerabilities.
