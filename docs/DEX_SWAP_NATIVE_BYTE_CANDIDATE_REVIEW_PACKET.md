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
