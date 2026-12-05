import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { makeFixture } from "../../dex/swap-proxy/test/solana-v0-fixture.mjs";

const bundle = process.argv[2];
assert.ok(bundle,"Pass the isolated candidate bundle path");
const { VersionedTransaction } = await import(pathToFileURL(bundle).href);
for (const requiredSigners of [1,2]) {
  const f = makeFixture(requiredSigners);
  for (const encoded of [f.original,f.signed]) {
    const raw = Buffer.from(encoded,"base64");
    const tx = VersionedTransaction.deserialize(raw);
    assert.equal(tx.version,0);
    assert.equal(tx.message.header.numRequiredSignatures,requiredSigners);
    assert.equal(tx.message.staticAccountKeys[0].toBase58(),f.taker);
    assert.equal(tx.signatures.length,requiredSigners);
    assert.deepEqual(Buffer.from(tx.serialize()),raw);
  }
}
console.log("PASS: offline versioned transaction round trips, including signature slots; not wallet or production verification");
