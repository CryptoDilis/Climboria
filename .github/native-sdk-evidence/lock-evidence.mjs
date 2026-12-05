import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

export function inspectLock(lock) {
  assert.equal(lock.lockfileVersion, 3, "Require npm lockfile v3");
  assert.ok(lock.packages && Object.hasOwn(lock.packages, ""), "Root package required");
  const root = lock.packages[""];
  assert.deepEqual(root.dependencies, { "@solana/web3.js": "1.98.4" });
  assert.deepEqual(root.devDependencies, { esbuild: "0.25.12" });
  assert.equal(lock.packages["node_modules/@solana/web3.js"]?.version, "1.98.4");
  assert.equal(lock.packages["node_modules/esbuild"]?.version, "0.25.12");
  const packages = [];
  for (const [path, pkg] of Object.entries(lock.packages).sort(([a], [b]) => a.localeCompare(b, "en"))) {
    if (path === "") continue;
    assert.match(path, /^(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)*node_modules\/(?:@[^/]+\/)?[^/]+$/, "Unexpected package path");
    assert.ok(!pkg.link && !pkg.inBundle, "No symlink or unverified bundled packages");
    assert.match(pkg.version ?? "", /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/, "Exact resolved version required");
    const url = new URL(pkg.resolved ?? "");
    assert.ok(url.protocol === "https:" && url.host === "registry.npmjs.org" && !url.username && !url.password && !url.search && !url.hash && url.pathname.endsWith(".tgz"), "Only npm registry tarballs allowed");
    assert.match(pkg.integrity ?? "", /^sha512-[A-Za-z0-9+/]{86}==$/, "Canonical SHA-512 SRI required");
    packages.push({ path, version: pkg.version, resolved: pkg.resolved, integrity: pkg.integrity,
      licenseMetadata: typeof pkg.license === "string" ? pkg.license : null,
      optional: pkg.optional === true, dev: pkg.dev === true, hasInstallScript: pkg.hasInstallScript === true });
  }
  assert.ok(packages.length >= 2, "Empty dependency graph");
  return { schema: 1, status: "candidate-unreviewed", packages,
    missingLicenseMetadata: packages.filter(p => !p.licenseMetadata).map(p => p.path) };
}

if (process.argv[1] && new URL("file://" + process.argv[1]).href === import.meta.url) {
  const [lockPath, outputPath] = process.argv.slice(2);
  assert.ok(lockPath && outputPath, "Usage: lock-evidence.mjs LOCK OUTPUT");
  const bytes = readFileSync(lockPath);
  const evidence = inspectLock(JSON.parse(bytes));
  evidence.lockSha256 = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(outputPath, JSON.stringify(evidence, null, 2) + "\n");
}
