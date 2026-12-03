#!/usr/bin/env node
/**
 * Read-only provenance drift check for the *known* Jupiter Plugin 1.0.18
 * bootstrap, app JS and three stylesheet assets from the 2026-11-15 audit.
 *
 * This is NOT transitive browser SRI: Jupiter's app/assets are dynamically
 * inserted by a vendor-controlled bootstrap and fonts remain outside this
 * attestation. A matching snapshot is NOT wallet security or legal clearance.
 *
 * --self-test: no network, deterministic schema/digest checks for PR CI.
 * --check-live: manual pre-release check against the *exact* official CDN URLs.
 * No user-supplied URL, network host override, wallet, keys, order or trade.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const CDN_ORIGIN = "https://plugin.jup.ag";
export const AUDITED_ASSETS = Object.freeze([
  Object.freeze({
    path: "/plugin-1.0.18.js",
    bytes: 243597,
    sri: "sha384-aPExK0yy7w5DZjkLRMWvSKhuEz9kvz/9vESgWrctox51YnSfx6WWIWrsZBHqVJSy"
  }),
  Object.freeze({
    path: "/plugin-1.0.18-app.js",
    bytes: 797972,
    sri: "sha384-6biewkmJfDzET07cdGWHy+jwuhkI+oP98oqqwrvEHTiGUY/SqbybduLkiD5cawE+"
  }),
  Object.freeze({
    path: "/plugin-1.0.18-Tailwind.css",
    bytes: 26583,
    sri: "sha384-Ong35s4t7omIls1bLzrmmM3B2jLwHx4XINBaK6iLZvpqpYoGOv9i5YbTTzW5Ssl4"
  }),
  Object.freeze({
    path: "/plugin-1.0.18-Jupiter.css",
    bytes: 29292,
    sri: "sha384-YYdqEnPj2Ekofq4mqijjNRPv7oDEQjVbHk4iYVY0OdwmIoB0U7cV8105vO2eoTXB"
  }),
  Object.freeze({
    path: "/scoped-preflight-v4.css",
    bytes: 3062,
    sri: "sha384-j68Cx7NTIAPq+c1/H8kj6ROqZcz4eOgjXYHyNNDylErckJyx/jeBRvVYnGNSNHCS"
  })
]);

export function sha384Integrity(bytes) {
  return "sha384-" + createHash("sha384").update(bytes).digest("base64");
}

export function validateAssetManifest(assets = AUDITED_ASSETS) {
  assert.equal(assets.length, 5, "Exactly the five historically audited vendor files are monitored");
  assert.equal(new Set(assets.map(a => a.path)).size, assets.length,
    "No duplicate asset paths permitted");
  assert.equal(assets[0].path, "/plugin-1.0.18.js",
    "Bootstrap must remain the explicitly pinned version");
  for (const asset of assets) {
    assert.match(asset.path, /^\/(?:plugin-1\.0\.18(?:-app)?\.js|plugin-1\.0\.18-(?:Tailwind|Jupiter)\.css|scoped-preflight-v4\.css)$/);
    assert.match(asset.sri, /^sha384-[A-Za-z0-9+/]{64}$/);
    assert.ok(Number.isSafeInteger(asset.bytes) && asset.bytes > 0);
  }
}

// Exact historical size is the hard upper bound on decoded response bytes.
async function readAuditedResponse(response, asset, url, signal) {
  const reader = response.body?.getReader();
  assert(reader, "Missing vendor response body");
  let count = 0;
  const hash = createHash("sha384");
  let complete = false;
  try {
    assert.equal(response.status, 200, asset.path + " must be HTTP 200");
    assert.equal(response.url, url, asset.path + " must not redirect");
    const mime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    assert(asset.path.endsWith(".css") ? mime === "text/css" : /^(?:text|application)\/(?:java|ecma)script$/.test(mime), "Unexpected vendor MIME");
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) { complete = true; break; }
      assert(value instanceof Uint8Array, "Invalid vendor response chunk");
      count += value.byteLength;
      assert(count <= asset.bytes, "Vendor asset exceeds audited byte length");
      hash.update(value);
    }
    assert.equal(count, asset.bytes, asset.path + " audited byte length drifted");
    assert.equal("sha384-" + hash.digest("base64"), asset.sri,
      asset.path + " CHANGED from November 15 audited bytes; do not activate on this evidence");
  } finally {
    if (!complete) { try { await reader.cancel(); } catch {} }
    reader.releaseLock();
  }
}
async function fetchAuditedAsset(asset, fetchImpl = fetch) {
  const url = CDN_ORIGIN + asset.path;
  let lastNetworkError = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const signal = AbortSignal.timeout(15000);
      const response = await fetchImpl(url, {
        method: "GET", redirect: "error", credentials: "omit", cache: "no-store",
        headers: { "Cache-Control": "no-cache" }, signal
      });
      await readAuditedResponse(response, asset, url, signal);
      console.log("PASS: audited vendor file unchanged " + asset.path +
        " (" + asset.bytes + " bytes; SHA-384 match)");
      return;
    } catch (error) {
      // Integrity, MIME, status and size failures are not retryable.
      if (error?.code === "ERR_ASSERTION") throw error;
      lastNetworkError = error;
    }
  }
  throw new Error("Could not retrieve " + asset.path +
    " from the pinned official vendor host; no integrity verdict: " +
    String(lastNetworkError?.name || "network failure"));
}

export async function main(args) {
  validateAssetManifest();
  if (args.length === 1 && args[0] === "--self-test") {
    const bytes = Buffer.from("Climboria verified test input");
    assert.equal(sha384Integrity(bytes), sha384Integrity(Buffer.from(bytes)));
    assert.notEqual(sha384Integrity(bytes), sha384Integrity(Buffer.from("modified")));
    const asset = { path: "/fixture.js", bytes: bytes.length, sri: sha384Integrity(bytes) };
    const url = CDN_ORIGIN + asset.path;
    const response = (body, type = "application/javascript", status = 200, finalUrl = url) => {
      const res = new Response(body, { status, headers: { "content-type": type } });
      Object.defineProperty(res, "url", { value: finalUrl });
      return res;
    };
    const signal = new AbortController().signal;
    await readAuditedResponse(response(bytes), asset, url, signal);
    await assert.rejects(() => readAuditedResponse(response(Buffer.concat([bytes, bytes])), asset, url, signal), /exceeds audited/);
    await assert.rejects(() => readAuditedResponse(response(bytes.subarray(1)), asset, url, signal), /length drifted/);
    await assert.rejects(() => readAuditedResponse(response(Buffer.alloc(bytes.length)), asset, url, signal), /CHANGED/);
    await assert.rejects(() => readAuditedResponse(response(bytes, "text/html"), asset, url, signal), /MIME/);
    await assert.rejects(() => readAuditedResponse(response(bytes, "application/javascript", 403), asset, url, signal), /HTTP 200/);
    await assert.rejects(() => readAuditedResponse(response(bytes, "application/javascript", 200, url + "?changed"), asset, url, signal), /redirect/);
    const cancelled = new AbortController(); cancelled.abort();
    await assert.rejects(() => readAuditedResponse(response(bytes), asset, url, cancelled.signal), { name: "AbortError" });
    let calls = 0;
    await assert.rejects(() => fetchAuditedAsset(asset, async (requested, opts) => {
      calls++; assert.equal(requested, url); assert.equal(opts.method, "GET");
      assert.equal(opts.credentials, "omit"); assert.equal(opts.redirect, "error");
      return response(Buffer.alloc(bytes.length));
    }), /CHANGED/);
    assert.equal(calls, 1, "Integrity failure must not retry");
    console.log("PASS offline: allowlist, bounded streamed digest, MIME, status, redirect, abort and no-retry fixtures.");
    console.log("This did not connect to Jupiter or verify live vendor bytes.");
  } else if (args.length === 1 && args[0] === "--check-live") {
    for (const asset of AUDITED_ASSETS) await fetchAuditedAsset(asset);
    console.log("PASS: five historically audited assets matched at check time.");
    console.log("NOT a complete dependency integrity manifest, wallet acceptance or SDK/API license approval.");
  } else {
    throw new Error("Explicitly choose --self-test (offline) or --check-live (read-only manual CDN verification).");
  }
}

if (process.argv[1] && /(?:^|[\\/])jupiter-plugin-asset-drift\.mjs$/.test(process.argv[1])) {
  main(process.argv.slice(2)).catch(error => {
    console.error("FAIL Jupiter Plugin asset snapshot check: " + String(error?.message || error));
    process.exitCode = 1;
  });
}
