# Climboria DEX — swap execution readiness

Status: **native Climboria execution intentionally disabled** (source audit 2026-12-02 UTC). Separate managed Jupiter Swap provider runtime is not native execution; independent DEX provider remains source-OFF. Public deployment and actual settlement are not established by this source document.

## Current architecture

- The public GitHub Pages site is a static frontend.
- `dex/index.html` reads public market data from DexScreener and supports Jupiter quote previews.
- `/dex/` and `/swap/` contain a wallet-reviewed Order/Execute flow, but the public runtime switch in `/swap-config.js` is `enabled: false`; therefore the deployed frontend must not request an executable order, ask the wallet to sign, submit a transaction, or represent a swap as confirmed.
- Wallet connection alone is not transaction approval. The feature gate must remain off until the Worker, Devnet tests, transaction review, and production security gates are complete.
- Do not add a Jupiter API key, RPC provider secret, wallet secret key, seed phrase, or other credential to browser JavaScript, HTML, Git history, or a public GitHub Actions artifact.

## Required execution architecture

1. **Backend order proxy**
   - Store the Jupiter API key only in server-side environment/secret storage.
   - Accept a narrowly validated request: input mint, output mint, raw amount, connected wallet public key, and supported transaction version.
   - Validate mint strings, amount bounds, pair inequality, wallet public key format, request size, origin, rate limits, and abuse controls.
   - Call Jupiter Swap API V2 `GET /order` with `inputMint`, `outputMint`, `amount`, and `taker`, attaching `x-api-key` server-side.
   - Return only the fields the client needs. Treat an absent or empty `transaction`, missing `requestId`, API error, or expired order as non-executable. Never silently downgrade to a fabricated quote.

2. **Wallet review and signing**
   - Display input/output mint addresses, token symbols, exact input amount, expected output, fees, router, transaction expiry and warnings before requesting wallet approval.
   - Deserialize only supported Solana transaction versions. Reject unknown versions and transactions whose required signer does not match the connected wallet.
   - Ask the user's wallet to sign. Climboria must never receive or store the user's private key or seed phrase.
   - Do not auto-sign, auto-submit, or change the order after the user reviews it.

3. **Jupiter execution**
   - Send the wallet-signed base64 transaction and matching `requestId` to Jupiter `POST /execute` through the backend proxy.
   - Validate the response schema, but never treat Jupiter `status: "Success"` and `code: 0` as authenticated blockchain finality. The native Worker classifies both provider success and failure as unconfirmed; return HTTP 202 `PendingConfirmation` and `settledOnChain:false` after a verified one-time claim.
   - Treat provider failure, timeout, malformed response or unknown status after claim as unresolved, not final failure. Do not blindly resubmit.
   - Persist a minimal, privacy-conscious audit record: request ID, wallet public key, mints, amounts, router, signature, timestamps and final status. Never log credentials or signed transaction payloads.

4. **Frontend flow implemented, feature-gated**\n   - The DEX page now has a separate Prepare Wallet-Reviewed Swap step. It requests an order only when a wallet is connected and the explicit runtime configuration enables execution.\n   - The browser accepts v0 transactions only, deserializes with Solana web3.js, verifies the transaction fee payer matches the connected wallet, and displays the token mints, amounts, router/fee and instruction count before wallet approval.\n   - The user must explicitly press the wallet-review/sign button. The browser then sends the signed transaction plus request ID to the backend. Both native UI paths now render only an unconfirmed outcome; a well-shaped HTTP 202 response may expose a reported transaction ID for independent inspection, not proof of settlement. A separately audited finality path is required before any confirmed label.\n   - Execution remains disabled in source, Wrangler and frontend because the CPI, provenance and independent settlement gates are unresolved. The UI does not enable mainnet trading merely because the code exists.\n\n5. **Network and release gates**
   - Implement and test on Devnet or a controlled local validator with a supported test route before mainnet.
   - Verify wallet rejection, insufficient balance, insufficient SOL for fees, stale/expired order, unsupported transaction version, duplicate click, network timeout, Jupiter execution failure, and successful confirmation.
   - Add rate limits, request validation, monitoring, key rotation, and a documented incident/rollback procedure.
   - Mainnet remains disabled until the backend, wallet review, execution, and all release gates are independently verified.

## Official protocol references

- Jupiter Order & Execute: https://developers.jup.ag/docs/swap/order-and-execute
- Solana transaction signing in production: https://solana.com/docs/core/transactions/signing-in-production
- Solana RPC sendTransaction semantics: https://solana.com/docs/rpc/http/sendtransaction

## Important implementation facts

- Jupiter's current Order & Execute flow uses `/order` to return an unsigned transaction and `requestId`; the `taker` wallet address is required for an assembled transaction.
- Jupiter's `/execute` accepts the signed transaction and matching request ID and returns an execution status.
- A successful RPC submission alone is not confirmation. Do not display a successful native swap until a separately audited, authenticated on-chain finality and balance reconciliation process establishes settlement. A provider report or an RPC submission is insufficient.
- The public frontend must not contain a Jupiter API key. A static-site-only implementation cannot safely conceal a provider credential.
