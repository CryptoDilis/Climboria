import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
export const target="367aef52097a8a0a453e60fbcf2d7c5221e43a6a";
export const required=Object.freeze([
 ".github/native-sdk-evidence/wallet-standard-byte-candidate.mjs",
 ".github/native-sdk-evidence/wallet-standard-discovery.mjs",
 ".github/native-sdk-evidence/wallet-standard-byte-candidate.test.mjs",
 ".github/native-sdk-evidence/wallet-standard-discovery.test.mjs",
 ".github/native-sdk-evidence/wallet-signature-browser.mjs",
 ".github/native-sdk-evidence/run-wallet-signature-browser.mjs",
 ".github/native-sdk-evidence/wallet-discovery-browser.mjs",
 ".github/native-sdk-evidence/run-wallet-discovery-browser.mjs",
 ".github/native-sdk-evidence/wallet-signature-browser.html",
 ".github/native-sdk-evidence/wallet-discovery-browser.html",
 "dex/swap-proxy/src/transaction-validation.mjs",
 "dex/swap-proxy/test/solana-v0-fixture.mjs",
 ".github/workflows/dex-swap-native-sdk-evidence.yml",
 "docs/DEX_SWAP_EXECUTION_SETTLEMENT_STATE_MACHINE.md",
 "swap-config.js",
 ".github/native-sdk-evidence/package-lock.json",
 ".github/native-sdk-evidence/package.json"
]);
export function blobId(bytes){
 return createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
}
export function parseManifest(markdown){
 const sections=markdown.split("## Frozen source identity manifest (2026-12-06 UTC)");
 if(sections.length!==2)throw Error("Missing or duplicate manifest section");
 const section=sections[1].split("\n## ")[0];
 const lines=section.split(/\r?\n/).filter(line=>line.startsWith("|"));
 if(lines.shift()!=="| Exact pinned source | Git blob SHA-1 |"||lines.shift()!=="|---|---|")throw Error("Invalid manifest header");
 const result=new Map();
 const prefix="https://github.com/CryptoDilis/Climboria/blob/"+target+"/";
 for(const line of lines){
  const m=/^\| \[([^\]]+)\]\(([^)]+)\) \| `([0-9a-f]{40})` \|$/.exec(line);
  if(!m||!required.includes(m[1])||m[2]!==prefix+m[1]||result.has(m[1]))throw Error("Invalid or duplicate manifest row: "+line);
  result.set(m[1],m[3]);
 }
 if(result.size!==required.length)throw Error("Incomplete manifest");
 return result;
}
// A candidate and its Markdown hashes can change together; independently compare
// the manifest to Git objects at the immutable review target.
export function verifyFrozenAnchor(markdown,commit,readObjectId){
 if(commit!==target)throw Error("Frozen checkout commit mismatch");
 const expected=parseManifest(markdown);
 for(const [path,hash] of expected){
  if(readObjectId(path)!==hash)throw Error("Frozen Git object mismatch: "+path);
 }
 return {anchored:expected.size,reviewTarget:target,productionApproved:false};
}
export async function verifyManifest(markdown,read){
 const expected=parseManifest(markdown);
 for(const [path,hash] of expected){
  const actual=blobId(await read(path));
  if(actual!==hash)throw Error("Source mismatch: "+path+" expected "+hash+" got "+actual);
 }
 return {checked:expected.size,reviewTarget:target,productionApproved:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const root=new URL("../../",import.meta.url);
 const markdown=await readFile(new URL("docs/DEX_SWAP_NATIVE_BYTE_CANDIDATE_REVIEW_PACKET.md",root),"utf8");
 const report=await verifyManifest(markdown,path=>readFile(new URL(path,root)));
 const frozen=process.argv[2];
 if(!frozen)throw Error("Frozen Git checkout path required");
 const git=(...args)=>execFileSync("git",["-C",resolve(frozen),...args],{encoding:"utf8",timeout:10000}).trim();
 const anchor=verifyFrozenAnchor(markdown,git("rev-parse","HEAD"),path=>git("rev-parse",target+":"+path));
 console.log(JSON.stringify({...report,anchored:anchor.anchored}));
}
