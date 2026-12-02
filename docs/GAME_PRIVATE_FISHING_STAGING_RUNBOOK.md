# Private Fishing Staging Runbook

**Status:** Local workerd acceptance passed; isolated disabled configuration candidate. No cloud deployment or real-account acceptance claimed.

## Scope and evidence

- Worker: `game/multiplayer/worker/fishing-preview-worker.mjs`
- Config: `game/multiplayer/worker/wrangler.fishing-preview.toml`
- Separate SQLite Durable Object: `FishingPreviewRoom`, binding `FISHING_PREVIEW_ROOMS`.
- #1359 merged `7d09fd478e5d00a0fe8cc5ab0e6ab72fe035cad0`; [five-workflow acceptance](https://github.com/CryptoDilis/Climboria/actions/runs/46798890324) includes actual local WebSocket, server timer, browser transport, SQLite award and restart, account isolation, replay denial, allowlist and disabled gate.
- Local smoke uses synthetic identity fixtures, isolated temporary storage and fixture-only fish weights. It is not proof of deployed Supabase login or Cloudflare Access.

## Disabled staging checklist

1. Confirm latest main exact-head CI, including the disabled config assertion, full local runtime and mandatory high-severity npm audit. Do not deploy on a failed or pending gate.
2. Review the exact Wrangler 4.x.y tool version and its dependencies in an isolated operator environment. No floating version or forced audit downgrade. Run a credential-free dry-run only with the specified fishing config and inspect the resulting bundle. Never substitute the combat or production Worker config.
3. Verify a separate scoped Cloudflare deployment credential and account before any authorized disabled deployment. Keep `FISHING_PREVIEW_ENABLED=false`, no route, `workers_dev=false`, `preview_urls=false`. Do not bind production storage. No auto-deploy workflow is included.
4. Record deployment ID, Worker name, configuration and explicit disabled state. Stop if any public URL or unexpected binding appears.
5. Before any separate enablement, require a private Access application for the exact intended host `game-fishing-preview.climboria.fun`, deny unauthenticated HTTP/ticket/WebSocket access, reviewed rate limits, and a verified allowlist of two registered test accounts. Origin checks alone are not Access. No real account IDs, bearer tokens or configuration secrets in Git.
6. Supply an explicit reviewed single dry-bank site/spawn and fixture catalog limits as `FISHING_PREVIEW_CONFIGURATION`; verify spawn/contact against the authored terrain. A valid config is not production gameplay balance approval.
7. With a separately authorized short private preview window, use two real accounts and verify ticket issue, cast/reel, one fish settlement, isolation, reconnect/restart, pending recovery, expiry and revocation. Record sanitized evidence only; do not distribute CP or CLIMB.
8. Disable the preview immediately after acceptance. Revoke temporary access and verify disabled responses. Preserve durable operation-budget records; do not reset them to extend a window.

## Stop conditions

Any unexpected route, guest access, account identity mismatch, duplicated award, shared production storage, budget denial, security audit failure, unsupported surface or failed expiry requires stopping. Keep public gameplay disabled. Never use this candidate to activate production fishing, marketplace settlement, CP/CLIMB rewards, or mastery distribution. Public Alpha requires separate release acceptance.
