#!/usr/bin/env node
/**
 * Explicit, exact-commit authorization for activating the THIRD-PARTY
 * Jupiter Swap provider in production.
 *
 * Source OFF and emergency OFF rollback must ALWAYS remain deployable.
 * Source ON requires an operator-set GitHub Actions repository variable:
 * CLIMBORIA_SWAP_RELEASE_APPROVED_SHA == the exact checked-out main commit.
 *
 * This does not validate Jupiter's hosted rights, vendor runtime, privacy,
 * wallet signing, or an on-chain settlement. It only prevents an accidental
 * source-ON Worker deployment through an ordinary main merge/push.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SHA = /^[0-9a-f]{40}$/;
// Strict reviewed source-format checks, not a general JS/TOML parser.
function literalGate(source, name, allowed, message) {
  const declarations = [...source.matchAll(new RegExp("^[ \\t]*(?:const|let|var)[ \\t]+" + name + "\\b[^\\r\\n]*", "gm"))];
  assert.equal(declarations.length, 1, message);
  const value = allowed.find(v => declarations[0][0].trim() === "const " + name + " = " + v + ";");
  assert.ok(value, message);
  return value;
}
function sourceMode(source) {
  assert.equal(typeof source, "string", "Worker source is required");
  const swap = literalGate(source, "THIRD_PARTY_JUPITER_WIDGET_APPROVED", ["true","false"], "Exactly one canonical third-party Swap source gate is required");
  literalGate(source, "THIRD_PARTY_JUPITER_DEX_APPROVED", ["false"], "Independent DEX provider must remain source-disabled");
  literalGate(source, "SIGNABLE_ORDER_SECURITY_REVIEW_COMPLETE", ["false"], "Native signable orders must remain source-disabled");
  literalGate(source, "EXECUTION_SECURITY_REVIEW_COMPLETE", ["false"], "Native transaction execution must remain source-disabled");
  return swap === "true" ? "source-on" : "source-off";
}
function requireLines(source, pattern, expected, message) {
  assert.deepEqual([...source.matchAll(pattern)].map(match => match[0].trim()), expected, message);
}
/** Offline source preflight only. No secrets, live API or mutation. */
export function validateSwapReleaseFiles(worker, frontend, wrangler) {
  const mode = sourceMode(worker);
  assert.equal(typeof frontend, "string", "Frontend source is required");
  assert.equal(typeof wrangler, "string", "Worker configuration is required");
  requireLines(frontend, /^[ \t]*enabled\s*:.*$/gm, ["enabled: false,", "enabled: true,"], "Frontend native execution must remain OFF and managed provider configuration must retain its reviewed shape");
  requireLines(frontend, /^[ \t]*surfaces\s*:.*$/gm, ["surfaces: Object.freeze({ swap: true, dex: false }),"], "Frontend independent DEX provider must remain OFF");
  requireLines(frontend, /^[ \t]*feeCollectionEnabled\s*:.*$/gm, ["feeCollectionEnabled: false,"], "Frontend fee collection must remain OFF");
  requireLines(frontend, /^[ \t]*feeRecipient\s*:.*$/gm, ["feeRecipient: null,"], "Frontend fee recipient must remain unset");
  requireLines(frontend, /^[ \t]*providerFeeIntegrationVerified\s*:.*$/gm, ["providerFeeIntegrationVerified: false"], "Frontend provider fee integration must remain unverified");
  requireLines(frontend, /^[ \t]*runtimeStatusUrl\s*:.*$/gm, ['runtimeStatusUrl: "https://api.climboria.fun/api/swap/provider-status",'], "Swap status must use reviewed endpoint");
  requireLines(frontend, /^[ \t]*dexRuntimeStatusUrl\s*:.*$/gm, ['dexRuntimeStatusUrl: "https://api.climboria.fun/api/dex/provider-status",'], "DEX status must use independent reviewed endpoint");
  requireLines(wrangler, /^[ \t]*EXECUTION_ENABLED\s*=.*$/gm, ['EXECUTION_ENABLED = "false"'], "Worker execution must remain OFF");
  requireLines(wrangler, /^[ \t]*DEPLOYED_GIT_SHA\s*=.*$/gm, ['DEPLOYED_GIT_SHA = "unpublished"'], "Worker SHA must be stamped by the deployment workflow, not prefilled");
  requireLines(wrangler, /^[ \t]*namespace_id\s*=.*$/gm, ['namespace_id = "20261108"'], "Worker rate-limit namespace must retain reviewed deployment placeholder");
  requireLines(wrangler, /^[ \t]*pattern\s*=.*$/gm, ['pattern = "api.climboria.fun"'], "Worker custom domain must remain reviewed");
  requireLines(wrangler, /^[ \t]*custom_domain\s*=.*$/gm, ["custom_domain = true"], "Worker custom domain must remain enabled");
  requireLines(wrangler, /^[ \t]*class_name\s*=.*$/gm, ['class_name = "SwapOrderStore"'], "Worker order store class must remain reviewed");
  requireLines(wrangler, /^[ \t]*new_sqlite_classes\s*=.*$/gm, ['new_sqlite_classes = ["SwapOrderStore"]'], "Worker order store migration must remain reviewed");
  return Object.freeze({ mode, sourcePreflight: true });
}

export function validateSwapReleaseAuthorization(source, deploySha, approvedSha) {
  const mode = sourceMode(source);
  if (mode === "source-off") {
    // Emergency rollback is intentionally possible with no extra approval
    // variable, even if an old approval SHA is still configured.
    return Object.freeze({ mode: "source-off", approved: true });
  }
  assert.match(deploySha ?? "", SHA, "ON deployment requires the exact 40-character Git commit SHA");
  assert.match(approvedSha ?? "", SHA,
    "ON deployment blocked: operator must set CLIMBORIA_SWAP_RELEASE_APPROVED_SHA to the exact main commit");
  assert.equal(approvedSha, deploySha,
    "ON deployment blocked: approved Git SHA does not match this deployment's exact commit");
  return Object.freeze({ mode: "source-on", approved: true });
}

export function main() {
  const source = readFileSync(new URL("../../dex/swap-proxy/src/index.mjs", import.meta.url), "utf8");
  const frontend = readFileSync(new URL("../../swap-config.js", import.meta.url), "utf8");
  const wrangler = readFileSync(new URL("../../dex/swap-proxy/wrangler.toml", import.meta.url), "utf8");
  validateSwapReleaseFiles(source, frontend, wrangler);
  const verdict = validateSwapReleaseAuthorization(
    source, process.env.GITHUB_SHA, process.env.CLIMBORIA_SWAP_RELEASE_APPROVED_SHA
  );
  if (verdict.mode === "source-off") {
    console.log("PASS: source-OFF Swap provider can deploy/recover without an ON release approval");
  } else {
    console.log("PASS: source-ON Jupiter Swap approved for this exact deployment commit SHA");
  }
  console.log("This is a release authorization check, not vendor integrity or wallet-trading approval evidence.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); }
  catch (error) {
    console.error("BLOCK: unsafe third-party Swap release authorization: " + error.message);
    process.exitCode = 1;
  }
}
