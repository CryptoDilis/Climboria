# Native byte-signing candidate — independent review packet (R4n)

**NO-GO for customer-funded execution.** Frozen review target `367aef52097a8a0a453e60fbcf2d7c5221e43a6a`. Reviewers must open actual source, not this summary. This supplements the [existing three-AI review packet](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/docs/DEX_SWAP_THREE_AI_SECURITY_REVIEW_PACKET.md) without superseding earlier NO-GO decisions.

## Pinned source links

- [.github/native-sdk-evidence/wallet-standard-byte-candidate.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-byte-candidate.mjs)
- [.github/native-sdk-evidence/wallet-standard-discovery.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-discovery.mjs)
- [.github/native-sdk-evidence/wallet-standard-byte-candidate.test.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-byte-candidate.test.mjs)
- [.github/native-sdk-evidence/wallet-standard-discovery.test.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-discovery.test.mjs)
- [.github/native-sdk-evidence/wallet-signature-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-signature-browser.mjs)
- [.github/native-sdk-evidence/run-wallet-signature-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/run-wallet-signature-browser.mjs)
- [.github/native-sdk-evidence/wallet-discovery-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-discovery-browser.mjs)
- [.github/native-sdk-evidence/run-wallet-discovery-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/run-wallet-discovery-browser.mjs)
- [dex/swap-proxy/src/transaction-validation.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/dex/swap-proxy/src/transaction-validation.mjs)
- [dex/swap-proxy/test/solana-v0-fixture.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/dex/swap-proxy/test/solana-v0-fixture.mjs)
- [.github/workflows/dex-swap-native-sdk-evidence.yml](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/workflows/dex-swap-native-sdk-evidence.yml)
- [docs/DEX_SWAP_EXECUTION_SETTLEMENT_STATE_MACHINE.md](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/docs/DEX_SWAP_EXECUTION_SETTLEMENT_STATE_MACHINE.md)
- [swap-config.js](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/swap-config.js)

## Observed evidence

- [Exact-head CI](https://github.com/CryptoDilis/Climboria/actions/runs/47652222683/job/146090645377): 5/5 workflows passed, explicit Node signing/session and headless Chrome discovery/signature steps successful. CI checkout may use a synthetic merge ref; review exact pinned sources and rerun for any candidate change.
- Synthetic ephemeral keys only. No real wallet extension, RPC order, settlement, production imports or release approval. Chrome version not independently pinned. Legacy SDK advisory/compatibility/license gaps and deployed program/CPI verification remain separate blockers.

## Three independent reviews

Each reviewer must report exact inspected commit/files, severity, function/line, evidence, minimal synthetic regression and recommended fix. Distinguish confirmed findings from hypotheses. If unable to open sources, report INSUFFICIENT EVIDENCE; do not infer safety. Never request secrets or live customer payloads.

1. Wallet session reviewer: discovery identity, registration ownership, reentrant getters, stale context before/after awaits, concurrent preparations, unobserved disconnect/reconnect, account/chain mismatches and callback failures.
2. Protocol reviewer: canonical wire, Ed25519, one/two signer slot preservation, lookup tables, review metadata versus semantic authorization, malformed output and signed message changes.
3. Release reviewer: browser harness reliability, loopback report trust, CSP, runner/browser provenance, timeout/cleanup, production isolation and gates. Passing mocks cannot establish live wallet compatibility or settlement.

## Real-wallet interoperability protocol (not executed)

Use dedicated disposable profiles and official wallet extension releases; record exact browser and extension versions and provenance. Do not import funded accounts. Start with consent-based discovery only: mainnet identifier, v0 capability, account selection, switch/disconnect, stale sessions and cancellation. Record redacted pass/fail evidence. Actual signing requires separately approved non-broadcast test design and independent semantic review. Do not request mainnet signatures merely to test UI. No automatic fallback/submission. Devnet evidence does not establish mainnet compatibility. Unsupported wallets stay unsupported.

## Release disposition

Independent reviews pending. Require human security approval, real wallet evidence, exact reproducible artifacts, program/CPI and settlement review. Track findings with reproductions and exact-head CI. Report quote-only, controlled testing and public execution separately. This packet authorizes neither controlled trades nor public execution. Preserve all gates.


## Frozen source identity manifest (2026-12-06 UTC)

The following Git blob object IDs were read from GitHub at the frozen review target `367aef52097a8a0a453e60fbcf2d7c5221e43a6a`. Git blob SHA-1 identifies the Git object, not a standalone SHA-256 release digest. These are source identity checks, not a security attestation. For a local Git checkout, use `git rev-parse 367aef52097a8a0a453e60fbcf2d7c5221e43a6a:<path>` and compare with the table; independently inspect the actual bytes. A mismatch, missing file, or changed code requires a new review target. The historical SDK lock and manifest are context only, not approved production dependencies.

| Exact pinned source | Git blob SHA-1 |
|---|---|
| [.github/native-sdk-evidence/wallet-standard-byte-candidate.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-byte-candidate.mjs) | `4af9bffc7b68277207770f31f637a7f48a2e70bc` |
| [.github/native-sdk-evidence/wallet-standard-discovery.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-discovery.mjs) | `3ed32c4f735518274941a8d35ad215a9a1343e53` |
| [.github/native-sdk-evidence/wallet-standard-byte-candidate.test.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-byte-candidate.test.mjs) | `7320f499cbd8adfbac9670b0649a15b5cd262bce` |
| [.github/native-sdk-evidence/wallet-standard-discovery.test.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-standard-discovery.test.mjs) | `4ffb453e72018d2defbf81fc4f263e3fc1e2ce66` |
| [.github/native-sdk-evidence/wallet-signature-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-signature-browser.mjs) | `5c14dadb561189c997abcb1794956c86e46001c4` |
| [.github/native-sdk-evidence/run-wallet-signature-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/run-wallet-signature-browser.mjs) | `5cc5b75978e47a8f85b0a6845cfa23e886622124` |
| [.github/native-sdk-evidence/wallet-discovery-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-discovery-browser.mjs) | `dfae464ba422d3342463048489a7fa90b4f9adf9` |
| [.github/native-sdk-evidence/run-wallet-discovery-browser.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/run-wallet-discovery-browser.mjs) | `9531179a333cb65b235fcc323c8f691250498505` |
| [.github/native-sdk-evidence/wallet-signature-browser.html](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-signature-browser.html) | `4340029d4d7a093b3dcf64362ebc70e8016425a4` |
| [.github/native-sdk-evidence/wallet-discovery-browser.html](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/wallet-discovery-browser.html) | `e1a5d6c28b9d90352ced54cc88a439d68c8e2beb` |
| [dex/swap-proxy/src/transaction-validation.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/dex/swap-proxy/src/transaction-validation.mjs) | `64f9b3e40086feef11441a8e4fbaadc38e76aebb` |
| [dex/swap-proxy/test/solana-v0-fixture.mjs](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/dex/swap-proxy/test/solana-v0-fixture.mjs) | `8ffe8a82436a07f423a16b4251da451bebd42853` |
| [.github/workflows/dex-swap-native-sdk-evidence.yml](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/workflows/dex-swap-native-sdk-evidence.yml) | `e971a48f1e49f65919324386f343bc4e908e7c0e` |
| [docs/DEX_SWAP_EXECUTION_SETTLEMENT_STATE_MACHINE.md](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/docs/DEX_SWAP_EXECUTION_SETTLEMENT_STATE_MACHINE.md) | `ed74e50f5664f0240f05984086636259812a762e` |
| [swap-config.js](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/swap-config.js) | `1b89e3de2b2c9093739e47541c1808dffdbf949b` |
| [.github/native-sdk-evidence/package-lock.json](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/package-lock.json) | `27e8c8bdf5f40dccd2c23f27e6a5f3126e63281d` |
| [.github/native-sdk-evidence/package.json](https://github.com/CryptoDilis/Climboria/blob/367aef52097a8a0a453e60fbcf2d7c5221e43a6a/.github/native-sdk-evidence/package.json) | `2d7de9940f4b1783d959d45a96fa80d03afefcc5` |

## Independent review intake

For each of A/B/C, record reviewer identity, review UTC date, exact commit, inspected blob IDs, reproduction evidence, severity, disposition and remediation commit/CI. All three are PENDING. A clean report is not proof of safety. Independent human signoff, actual wallet compatibility and on-chain/settlement prerequisites remain outstanding.
