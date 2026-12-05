import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdirSync, writeFileSync, lstatSync, realpathSync } from "node:fs";
import { resolve, sep, basename } from "node:path";
import { createHash } from "node:crypto";

export function inventoryContributions(meta) {
  const output = meta.outputs?.["out/native-sdk.mjs"];
  assert.ok(output && Array.isArray(output.imports) && output.imports.length === 0, "Require self-contained output metadata");
  assert.deepEqual(output.exports, ["VersionedTransaction"]);
  const packages = new Map();
  const synthetic = [];
  for (const [input, info] of Object.entries(output.inputs)) {
    assert.ok(Number.isSafeInteger(info.bytesInOutput) && info.bytesInOutput >= 0);
    if (!info.bytesInOutput || input === "entry.mjs") continue;
    // esbuild browser-field disabled modules are generated empty stubs.
    // Require matching zero-byte, import-free source metadata, and retain
    // attribution to the underlying locked package instead of dropping bytes.
    const disabled = input.startsWith("(disabled):");
    const sourcePath = disabled ? input.slice("(disabled):".length) : input;
    if (disabled) {
      const original = meta.inputs?.[input];
      assert.ok(original && original.bytes === 0 && Array.isArray(original.imports) &&
        original.imports.length === 0, "Unexpected disabled module metadata");
    }
    const parts = sourcePath.split("/");
    assert.equal(parts[0], "node_modules");
    assert.ok(parts.every(p => p && p !== "." && p !== ".." && !p.includes("\\")));
    const n = parts.lastIndexOf("node_modules");
    const nameEnd = n + (parts[n+1]?.startsWith("@") ? 3 : 2);
    assert.ok(parts.length > nameEnd);
    const root = parts.slice(0, nameEnd).join("/");
    packages.set(root, (packages.get(root) || 0) + info.bytesInOutput);
    if (disabled) synthetic.push({ input, packagePath:root, bytesInOutput:info.bytesInOutput });
  }
  assert.ok(packages.size > 0);
  return { packages:[...packages].sort(([a],[b]) => a.localeCompare(b,"en")), synthetic };
}

export const contributingPackages = meta => inventoryContributions(meta).packages;

const sha = bytes => createHash("sha256").update(bytes).digest("hex");
export function collectLicenseEvidence(root, outputDir, meta, lock) {
  root = realpathSync(root);
  mkdirSync(outputDir, { recursive: true });
  const evidence = [];
  const inventory = inventoryContributions(meta);
  for (const [path, bytesInOutput] of inventory.packages) {
    const locked = lock.packages[path];
    assert.ok(locked, "Bundled package not in lock: " + path);
    const dir = realpathSync(resolve(root, path));
    assert.ok(dir.startsWith(root + sep), "Package outside build root");
    const pkg = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8"));
    assert.equal(pkg.version, locked.version, path + " installed version");
    const files = [];
    for (const name of readdirSync(dir).sort()) {
      if (!/^(?:licen[cs]e|copying|notice|copyright)(?:[._-].*)?$/i.test(name)) continue;
      const source = resolve(dir, name);
      const stat = lstatSync(source);
      if (!stat.isFile() || stat.size > 1024 * 1024) continue;
      const bytes = readFileSync(source);
      const archiveName = sha(Buffer.from(path)).slice(0,16) + "-" + basename(name);
      writeFileSync(resolve(outputDir, archiveName), bytes, { flag:"wx" });
      files.push({ name, archiveName, sha256:sha(bytes), bytes:bytes.length });
    }
    evidence.push({ path, name:pkg.name, version:pkg.version, bytesInOutput,
      lockLicense:locked.license ?? null, installedLicense:pkg.license ?? null, files,
      status:"requires-human-review" });
  }
  return { schema:1, status:"candidate-unreviewed", packages:evidence, syntheticDisabledModules:inventory.synthetic,
    missingLicenseFiles:evidence.filter(p=>!p.files.length).map(p=>p.path) };
}

if (process.argv[1] && new URL("file://" + process.argv[1]).href === import.meta.url) {
  const [root, output] = process.argv.slice(2);
  assert.ok(root && output);
  const meta = JSON.parse(readFileSync(resolve(root,"metafile.json"),"utf8"));
  const lock = JSON.parse(readFileSync(resolve(root,"package-lock.json"),"utf8"));
  const report = collectLicenseEvidence(root, resolve(output,"license-files"), meta, lock);
  writeFileSync(resolve(output,"bundled-license-evidence.json"),JSON.stringify(report,null,2)+"\n");
}
