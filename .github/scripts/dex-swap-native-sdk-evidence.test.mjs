import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Source inventory, NOT an integrity attestation. The CDN entry point is
// version-qualified but its bytes and full transitive graph are not verified.
// Keep this check offline; a passing test cannot authorize wallet signing.
const sdkUrl = "https://esm.sh/@solana/web3.js@1.98.4";
const read = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const pages = ["dex/index.html", "swap/index.html"];
const config = read("swap-config.js");
const worker = read("dex/swap-proxy/src/index.mjs");
const wrangler = read("dex/swap-proxy/wrangler.toml");

function exactly(source, pattern, expected, message) {
  assert.deepEqual([...source.matchAll(pattern)].map(match => match[0].trim()), expected, message);
}

function checkNativeOff(frontend, backend, deployment) {
  exactly(frontend, /^[ \t]*enabled\s*:.*$/gm,
    ["enabled: false,", "enabled: true,"], "Native frontend OFF; managed provider separate");
  for (const name of ["SIGNABLE_ORDER_SECURITY_REVIEW_COMPLETE", "EXECUTION_SECURITY_REVIEW_COMPLETE"]) {
    exactly(backend, new RegExp("^[ \\t]*(?:const|let|var)[ \\t]+" + name + "\\b[^\\r\\n]*", "gm"),
      ["const " + name + " = false;"], name + " must remain OFF");
  }
  exactly(deployment, /^[ \t]*EXECUTION_ENABLED\s*=.*$/gm,
    ['EXECUTION_ENABLED = "false"'], "Worker deployment execution must remain OFF");
}

function checkNativePage(source) {
  const prepareStart = source.indexOf("async function prepareJupiterSwap(){");
  const prepareEnd = source.indexOf("\nfunction renderNativeSwapObservation(", prepareStart);
  const signStart = source.indexOf("async function signAndExecuteJupiterSwap(){");
  assert.ok(prepareStart >= 0 && prepareEnd > prepareStart && signStart > prepareEnd, "Reviewed native functions required");
  const prepare = source.slice(prepareStart, prepareEnd);
  const signEnd = source.indexOf("\nasync function requestJupiterQuote(){", signStart);
  assert.ok(signEnd > signStart, "Reviewed signing function boundary required");
  const sign = source.slice(signStart, signEnd);
  exactly(source, /https:\/\/esm\.sh\/@solana\/web3\.js[^'"\s)]+/g, [sdkUrl],
    "Exactly one reviewed version-qualified SDK URL, not a byte-integrity guarantee");
  exactly(prepare, /const web3=await import\([^;\r\n]+\);/g,
    ["const web3=await import('" + sdkUrl + "');"], "Reviewed native SDK import");
  assert.match(source, /function swapExecutionReady\(\)\{return swapProxyReady\(\)&&swapConfig\.enabled===true;\}/,
    "Native execution gate must remain explicit");
  const gate = prepare.indexOf("if(!swapExecutionReady())");
  const order = prepare.indexOf("/api/swap/order");
  const sdk = prepare.indexOf("const web3=await import(");
  const context = prepare.indexOf("if(!nativeOrderContextCurrent(context))return;", sdk);
  const deserialize = prepare.indexOf("web3.VersionedTransaction.deserialize(");
  assert.ok(gate >= 0 && order > gate && sdk > order && context > sdk && deserialize > context,
    "Gate before order/SDK; recheck wallet context after async SDK import before deserializing");
  const signGate = sign.indexOf("if(!swapExecutionReady())");
  const walletSign = sign.indexOf(".signTransaction(");
  assert.ok(signGate >= 0 && walletSign > signGate, "Native gate must precede wallet signing");
}

test("Native SDK source inventory is consistent on DEX and Swap; native release remains OFF", () => {
  checkNativeOff(config, worker, wrangler);
  for (const page of pages) checkNativePage(read(page));
});

test("Unreviewed SDK version, missing gate, duplicate URL and missing post-import context check are refused", () => {
  for (const page of pages) {
    const source = read(page);
    for (const changed of [
      source.replace(sdkUrl, sdkUrl.replace("1.98.4", "1.99.0")),
      source.replace("if(!swapExecutionReady())", "if(false)"),
      source + "\n// " + sdkUrl,
      source.replace("const web3=await import('" + sdkUrl + "');\n  if(!nativeOrderContextCurrent(context))return;",
        "const web3=await import('" + sdkUrl + "');")
    ]) {
      assert.notEqual(changed, source, "Mutation must exercise real source");
      assert.throws(() => checkNativePage(changed));
    }
  }
});

test("Frontend or backend native activation and duplicate declarations are refused while SDK provenance is unresolved", () => {
  for (const [frontend, backend, deployment] of [
    [config.replace("enabled: false,", "enabled: true,"), worker, wrangler],
    [config, worker.replace("const SIGNABLE_ORDER_SECURITY_REVIEW_COMPLETE = false;", "const SIGNABLE_ORDER_SECURITY_REVIEW_COMPLETE = true;"), wrangler],
    [config, worker.replace("const EXECUTION_SECURITY_REVIEW_COMPLETE = false;", "const EXECUTION_SECURITY_REVIEW_COMPLETE = true;"), wrangler],
    [config, worker, wrangler.replace('EXECUTION_ENABLED = "false"', 'EXECUTION_ENABLED = "true"')],
    [config, worker + "\nconst EXECUTION_SECURITY_REVIEW_COMPLETE = false;\n", wrangler]
  ]) {
    assert.throws(() => checkNativeOff(frontend, backend, deployment));
  }
});


test("Actual native preparation and signing return before order requests or wallet calls with execution OFF", async () => {
  for (const page of pages) {
    const source = read(page);
    const start = source.indexOf("function swapProxyReady(){");
    const end = source.indexOf("\nasync function requestJupiterQuote(){", start);
    assert.ok(start >= 0 && end > start);
    const nodes = new Map();
    let forbiddenCalls = 0;
    const forbidden = () => { forbiddenCalls++; throw new Error("Native execution must not be reached"); };
    const sandbox = {
      $: id => {
        if (!nodes.has(id)) nodes.set(id, { disabled: false, textContent: "" });
        return nodes.get(id);
      },
      swapConfig: { proxyEnabled: true, apiBase: "https://api.climboria.fun", enabled: false },
      selectedChain: "solana",
      connectedWallet: "fixture",
      walletProvider: { signTransaction: forbidden },
      pendingSwapOrder: { context: { provider: { signTransaction: forbidden } } },
      nativeSigning: false,
      fetch: forbidden,
      invalidateNativeOrder: forbidden
    };
    const functions = runInNewContext(source.slice(start, end) +
      "\n({prepareJupiterSwap,signAndExecuteJupiterSwap})", sandbox);
    await functions.prepareJupiterSwap();
    assert.match(nodes.get("quoteStatus").textContent, /safely disabled/);
    await functions.signAndExecuteJupiterSwap();
    assert.match(nodes.get("quoteStatus").textContent, /not enabled/);
    assert.equal(forbiddenCalls, 0);
  }
});
