# CLIMB V4 — standalone local review bundle verification
2026-12-02 PHT. TESTNET_NO_GO / MAINNET_NO_GO.

## Verified baseline
#1358 exact head 534041a4b49e2899b3b2769ec2658fb7e842dcd7, CI 46788033837 job 143142983380 SUCCESS: 443 default Solidity + nine nested Forge + 48 Python + 60 Node (560 counted), 20x256 fuzz, 80 compiler entries twice. Artifacts 15560565571 (compiler/manifest evidence), 15559423590 (test log). Actual observed admission manifest bound to exact build-a file SHA-256 after both clean captures, synthetic signed evidence exported. #1358 does not include the new standalone verifier or runtime export.

## Candidate reviewer workflow
New scripts/review_bundle_verify.mjs requires Node, Python 3 and pinned Foundry cast. Extract the reviewed CI artifact into a dedicated directory, obtain independently authenticated expected values through a separate channel, and run from base/v4-local:

```sh
node scripts/review_bundle_verify.mjs /path/to/extracted-bundle /path/to/external-trust.json
```

Trust JSON uses two-space pretty JSON plus newline and exactly seven fields: schema (climb-v4-local-review-trust-v1), sourceCommit, compilerEvidenceSha256 (exact build-a file SHA-256), manifestId, verifiedAt (historical synthetic verification time, not current time), reviewerPublicKeys (three expected public keys), manifest (exact expected 32-field document). Never generate trusted expectations from an untrusted envelope or accept CI fixture keys as independent reviewers. The CI harness generates its own synthetic test trust outside the exported artifact directory. An actual independent reviewer must establish the expected values separately; no such externally approved trust file is available yet.

Required files: build-a.json, build-b.json, factory-pin-candidate.json, observed-manifest.json, admission-runtime.hex and SHA256SUMS. The verifier requires exact file checksum sequence, identical clean captures, externally pinned build digest and checkout, dependency pins, 80 compiler entries, matching four factory evidence rows, strict JSON decoding with duplicate-key denial, no unresolved admission runtime references, runtime SHA-256 and Ethereum Keccak, independently reconstructed ABI admission digest and synthetic observation digest, exact external manifest/ID, unanimous pinned Ed25519 signature verification, and equality with the reported result. No fallback to a raw compiler artifact hash or self-pinned reviewer keys. The standalone CLI returns nonzero on failure. Seven new tests exercise the actual exported candidate and corrupted copies, mismatched externally expected data, duplicated JSON fields and modified factory/result data.

## Boundaries
This is an offline historical consistency verifier. Exact original verification time is checked against external trust, not used to claim current validity. It returns authorization:false and HISTORICAL_SYNTHETIC_EVIDENCE_ONLY_NO_GO. It cannot establish actual chain headers/finality, independently approved reviewers, independently trustworthy CI execution, custody or permission to bind/deploy. Runtime export is local, not actual chain code. Build comparison is not a full independent recompilation; reviewer must reproduce exact verified source using pinned toolchain and inspect all immutables and trust roots. The previous #1358 artifact lacks the new runtime file, so the new verifier intentionally cannot consume it without separately verified evidence. The new candidate is not yet CI verified. Seven added Node cases target 443 default Solidity + nine nested + 48 Python + 67 Node (567 counted), 20x256 and 80 entries. No public deployment, funding, merge or unrelated changes.
