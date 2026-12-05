# ClimbPay — Base Sepolia prototype
2026-12-05: new owner-approved non-custodial payments workstream, isolated from existing production systems. No mainnet, custody, token issuance, exchange, fees or escrow.
## Run
From repository root: `python3 -m http.server 8080`, then visit http://localhost:8080/climbpay/. Requires an injected EIP-1193 wallet for test transfers. Run `node --test climbpay/core.test.mjs` (Node 20+).
## Status
Draft implementation: responsive browser UI, exact decimal payment request links, direct wallet test token transfer path, read-only receipt matching with finalized canonical block checks. No production deployment or real wallet transaction. Node/browser tests not yet executed. Network and token configuration provisional pending verification from official Base/Circle documentation. No paid status or automatic fulfillment: unsigned links lack unique invoice reference, a transfer can be reused, and one RPC is not independent proof.
## Next
1. Run test suite and browser checks; verify testnet config and execute real test transfer.
2. Local QR generation and share UX.
3. Signed invoice identity, durable idempotent reconciliation, independent RPC validation.
4. Developer SDK, merchant pilot, Base mini app feasibility, security review and grant application.
5. Regulatory classification and commercial release gate; non-custodial design does not guarantee exemption. No production funds before approval.
Grant approval not guaranteed. Existing Game, DEX, Swap, Launchpad, ClimbX and token workstreams untouched.