# Climbase Pay — Base Sepolia prototype
2026-12-05: new owner-approved non-custodial payments workstream, isolated from existing production systems. No mainnet, custody, token issuance, exchange, fees or escrow.
## Run
From repository root: `python3 -m http.server 8080`, then visit http://localhost:8080/climbpay/. Requires an injected EIP-1193 wallet for test transfers. Run `node --test climbpay/core.test.mjs` (Node 20+).
## Status
Draft implementation: responsive browser UI, exact decimal payment request links, direct wallet test token transfer path, read-only receipt matching with finalized canonical block checks. No production deployment or real wallet transaction. Node/browser tests not yet executed. Network and token configuration provisional pending verification from official Base/Circle documentation. No paid status or automatic fulfillment: unsigned links lack unique invoice reference, a transfer can be reused, and one RPC is not independent proof.
## Product direction — Global overseas worker remittance (owner requested 2026-12-05)
Climbase Pay is payment infrastructure, not a new custodial wallet. Add a nationality-neutral global family remittance workstream for overseas workers, migrants and their families. Product module: Climbase Pay Global Remittance. No nationality or single-country restriction in product design; actual availability is limited to approved corridors and eligible users. Planned only; no real remittance service enabled.
- Phase A: Base Sepolia demonstration of direct test USDC wallet-to-wallet transfers, recipient confirmation, shareable requests, finalized transfer evidence and receipts. No fiat, personal identity collection, cash-out or funds custody.
- Phase B: family support requests, optional recurring reminders (not automatic debits), transparent fee and exchange-rate comparison UI based on actual partner quotes, English-first UI with additional languages based on user needs, transaction status and recipient safety guidance. No assumed rates, savings or guaranteed arrival times.
- Phase C: conditional integration with appropriately authorized on-ramp, remittance and off-ramp providers for each supported corridor; partner-provided KYC/AML/sanctions controls, transaction limits, quote expiry, consumer disclosures, reconciliation, payout failure/refund handling and support. Sender pays through approved provider or own wallet; recipient may receive supported local currency in a bank account, e-wallet or through authorized cash pickup only where a verified partner supports it. No implied bank, e-wallet or other partnership. No Climbase Pay-controlled customer funds or exchange service under the MVP design.
- Before enabling any real cross-border transfer or payout: documented origin- and destination-country legal classification, including applicable local regulators; confirm required registrations/licenses and partner permissions, contractual responsibility, privacy and security review, complaint handling and pilot acceptance. Non-custodial design does not itself establish exemption. Production gates fail closed.
- Grant evidence: genuine opt-in overseas worker/recipient interviews and pilot interest, verified testnet demo, transparent end-to-end cost/arrival measurements against alternatives, actual supported corridors and integrations; no fake volumes or claimed partnerships. Grant eligibility/approval is not verified or guaranteed.
## Next
1. Run test suite and browser checks; verify testnet config and execute real test transfer.
2. Local QR generation and share UX.
3. Signed invoice identity, durable idempotent reconciliation, independent RPC validation.
4. Global remittance testnet UX and user interviews; partner/legal feasibility before any actual remittance.
5. Developer SDK, merchant pilot, Base mini app feasibility, security review and grant application.
6. Regulatory classification and commercial release gate; non-custodial design does not guarantee exemption. No production funds before approval.
Grant approval not guaranteed. Existing Game, DEX, Swap, Launchpad, ClimbX and token workstreams untouched.

## Branding decision — 2026-12-05
Owner selected Climbase Pay for development: CLIMB + BASE with a shared B, gold (#D4AF37), Base-inspired blue (#0052FF), midnight navy (#060E20). Aspirational tagline: Send anywhere. Receive everywhere. Independent project; no endorsement or affiliation claimed. Trademark, brand guidelines and domain clearance pending; not cleared for commercial release. Keep climbpay/ directory and existing branch for compatibility. Testnet and all prior regulatory/security gates remain unchanged. Branding applied to draft prototype; browser visual QA pending.
