# Global payments product — proposed use-case specification
Date: 2026-12-05. Owner-selected development brand: Climbase Pay; commercial trademark and brand clearance pending. This document is a proposed product scope, not a claim of implementation, approval, commercial availability or grant eligibility. Existing prototype remains testnet-only; existing Climboria workstreams untouched.

## Vision
Global, simple, secure and fast payment infrastructure built on Base, using USDC initially. Nationality-neutral design. Actual geographic availability depends on lawful supported corridors and partners. No new token or mandatory CLIMB holdings. Integrate existing wallets rather than building a custodial wallet. Never advertise guaranteed safety, instantaneous payout or worldwide availability.

## Use cases and acceptance criteria
| Use case | User and problem | Proposed workflow | Evidence required before release |
|---|---|---|---|
| Global remittance | Overseas workers supporting families | Recipient confirmation, direct USDC or authorized local currency payout, quote, receipt and status | Testnet transfer, verified corridor/partner, full cost and arrival measurements, payout reconciliation and failure handling |
| Personal payments | Individuals sending and requesting funds | QR, payment links, trusted recipients, wallet approval, transfer tracking | Correct chain/token/recipient/amount, verified testnet receipt, mobile usability |
| Merchant payments | Shops and online sellers | QR or checkout, signed invoice, payment evidence and receipt | Authenticated merchant, unique invoice identity, durable replay-safe reconciliation |
| Freelance | Workers paid by global clients | Invoice, direct payment, accounting export, milestone requests | Same invoice controls, correct settlement, real pilot feedback |
| Business payments | Businesses paying suppliers | Invoice-linked payments and batch records | Recipient validation, authorization, accounting export |
| Payroll | Remote employers and contractors | Authorized batch payment and receipts | Payroll/legal classification, review limits, privacy and reconciliation |
| SmartSplit | Teams and families with multiple recipients | Explicit split preview and authorized atomic USDC distribution | Audited contract, exact sums and rounding, bounded recipients, revert behavior, no unintended approvals |
| Digital invoicing | Merchants and freelancers | Signed request, unique reference, due date, status, downloadable receipt | Replay resistance, canonical finality, durable idempotency, expiration and privacy |
| Subscriptions | Memberships and software | Reminders first; optional revocable bounded authorizations later | Explicit consent, limits, expiry, revocation and security/legal review |
| Escrow | Buyers and sellers | Conditional release/refund and dispute rules | Independent audit, custody and dispute/legal classification; no funds before clearance |
| Fundraising | Eligible organizations receiving donations | Direct payment requests and verifiable receipts | Applicable fundraising rules, truthful reporting, privacy, eligibility and fraud controls |
| Developer infrastructure | Base builders integrating payments | Open-source SDK/API, checkout and authenticated payment events | Documented interfaces, integration tests, replay-resistant webhook/event verification, rate limits |

## Priority and differentiation
MVP: direct Base Sepolia test USDC transfers, QR, payment requests, signed invoice identities and replay-safe reconciliation; developer checkout SDK and remittance testnet UX. Demonstrate one complete invoice workflow and one family-support workflow. SmartSplit is a proposed flagship differentiator, not a novel invention; defer executable contracts until design and audit gates. Next: merchant pilot, authorized remittance partner feasibility, localized UI. Later: payroll, recurring authorizations, escrow, fundraising and additional corridors only after required reviews. Focus on measurable user outcomes, not breadth of features.

## Security and regulatory boundaries
No custody, mainnet, fiat conversion, escrow, automated debits or payment fees in current prototype. Non-custodial does not imply license exemption. Verify regulatory classification in origin and destination jurisdictions, authorized partner roles, privacy and data minimization, required KYC/AML/sanctions controls, disclosures, complaints and refunds before any commercial service. Security: exact chain/token/amount validation, recipient confirmation, transaction simulation where supported, safe wallet UX, opt-in passkeys via suitable wallet providers, revocable bounded permissions, independent RPC/finality validation, idempotent reconciliation and independent review. No guaranteed reversibility. No real funds before production gates.

## Proposed business model and grant evidence
Free core payment tools initially; evaluate paid business reporting/API services and disclosed partner revenue arrangements only after legal review and actual cost/market validation. No mandatory token or undisclosed fees.
Grant case: open-source reusable Base integration, real opt-in user interviews and pilot merchants/overseas workers, verified testnet demo, legitimate unique transactions, completion rate, total cost and time, integration success and retention. Do not fabricate usage, savings or partner commitments. Current grant criteria and competitors not independently verified.
Next: execute existing unit/browser suite, verify official testnet configuration and actual testnet transfer, implement QR and unique invoice reconciliation, then SDK and global remittance UX. Brand selected for development; trademark, domain and brand guideline clearance pending before commercial use.
