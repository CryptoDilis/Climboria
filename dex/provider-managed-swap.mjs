/**
 * Optional, provider-managed, in-page Solana swap surface.
 * This module NEVER calls Climboria's /api/swap/order or /api/swap/execute,
 * signs a transaction, requests wallet keys or claims a completed trade.
 * The official provider must be verified separately before enabling.
 */
// The official Jupiter Plugin, not the legacy terminal.jup.ag script.
// The exact v1.0.18 bootstrap was independently hashed in the 2026-11-15
// source audit; this source pin does NOT verify dynamically inserted app JS/CSS.
const OFFICIAL_PLUGIN_HOST = "plugin.jup.ag";
const REVIEWED_BOOTSTRAP_PATH = "/plugin-1.0.18.js";
const REVIEWED_BOOTSTRAP_SRI = "sha384-aPExK0yy7w5DZjkLRMWvSKhuEz9kvz/9vESgWrctox51YnSfx6WWIWrsZBHqVJSy";
// Choose exactly one operator-controlled status service per release, never an
// OR/fallback that could authorize a widget after a failed/revoked status.
const SWAP_RUNTIME_STATUS_URLS = new Set([
  "/swap-runtime-status.json",
  "https://api.climboria.fun/api/swap/provider-status"
]);
const DEX_RUNTIME_STATUS_URL = "https://api.climboria.fun/api/dex/provider-status";
const RUNTIME_STATUS_URLS = new Set([...SWAP_RUNTIME_STATUS_URLS, DEX_RUNTIME_STATUS_URL]);

/** A Swap approval response never authorizes DEX. Each surface has one independent status source. */
export function managedProviderStatusUrl(config, surface) {
  if (surface === "dex") {
    return config?.dexRuntimeStatusUrl === DEX_RUNTIME_STATUS_URL ? DEX_RUNTIME_STATUS_URL : null;
  }
  if (surface === "swap") {
    const url = config?.runtimeStatusUrl ?? "/swap-runtime-status.json";
    return SWAP_RUNTIME_STATUS_URLS.has(url) ? url : null;
  }
  return null;
}

export function validateManagedProviderConfig(config) {
  if (!config || config.enabled !== true || config.runtimeApproved !== true || config.provider !== "jupiter-terminal" ||
      typeof config.scriptUrl !== "string" || typeof config.integrity !== "string" ||
      config.integrity !== REVIEWED_BOOTSTRAP_SRI ||
      !SWAP_RUNTIME_STATUS_URLS.has(config.runtimeStatusUrl ?? "/swap-runtime-status.json")) return null;
  try {
    const url = new URL(config.scriptUrl);
    if (url.protocol !== "https:" || url.hostname !== OFFICIAL_PLUGIN_HOST ||
        url.port || url.username || url.password || url.search || url.hash ||
        url.pathname !== REVIEWED_BOOTSTRAP_PATH) return null;
    return Object.freeze({ url: url.href, integrity: REVIEWED_BOOTSTRAP_SRI });
  } catch {
    return null;
  }
}

/** A release for Swap must never implicitly unlock DEX, or vice versa. */
export function isManagedProviderSurfaceApproved(config, surface) {
  return (surface === "swap" || surface === "dex") && config?.surfaces?.[surface] === true;
}

const SOLANA_BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Reject malformed and non-32-byte Solana mint addresses without trusting UI labels. */
export function isCanonicalSolanaMint(mint) {
  if (typeof mint !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return false;
  let number = 0n;
  for (const ch of mint) {
    const digit = SOLANA_BASE58.indexOf(ch);
    if (digit < 0) return false;
    number = number * 58n + BigInt(digit);
  }
  let byteLength = 0;
  while (number > 0n) { ++byteLength; number >>= 8n; }
  return byteLength + (mint.match(/^1*/)?.[0].length ?? 0) === 32;
}

function readSelectedProviderPair(panel) {
  const inputMint = panel.getAttribute?.("data-climboria-managed-swap-input-mint") ?? null;
  const outputMint = panel.getAttribute?.("data-climboria-managed-swap-output-mint") ?? null;
  if (inputMint === null && outputMint === null) return null;
  return { inputMint, outputMint };
}

/**
 * The official Plugin supports initialInputMint/initialOutputMint as *hints*.
 * Never pass stale Climboria quote amounts, fees, or its wallet context.
 * Jupiter must independently quote and present wallet consent.
 */
export function integratedTerminalOptions(targetId, pair = null) {
  if (typeof targetId !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(targetId)) {
    throw new Error("A safe integrated Jupiter target ID is required");
  }
  const base = { displayMode: "integrated", integratedTargetId: targetId };
  if (pair === null) return Object.freeze(base);
  if (!pair || !isCanonicalSolanaMint(pair.inputMint) ||
      !isCanonicalSolanaMint(pair.outputMint) || pair.inputMint === pair.outputMint) {
    throw new Error("Invalid or incomplete Jupiter input/output mint selection");
  }
  return Object.freeze({
    ...base,
    formProps: Object.freeze({
      initialInputMint: pair.inputMint,
      initialOutputMint: pair.outputMint
    })
  });
}

/**
 * A previously approved page must not bypass a later production rollback.
 * Recheck before every widget open and immediately before provider init.
 */
const RUNTIME_APPROVAL_TIMEOUT_MS = 3000;
const RUNTIME_APPROVAL_MAX_BYTES = 1024;

// The current status contract is one JSON boolean field. Reject duplicate
// keys and ambiguous/extended payloads rather than letting JSON.parse pick
// the last enabled field. Any contract change requires a reviewed update.
async function readRuntimeApproval(response, signal) {
  const reader = response.body?.getReader();
  if (!reader) return false;
  let complete = false;
  const cancel = () => { try { void reader.cancel().catch(() => {}); } catch {} };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const cachePolicy = response.headers.get("Cache-Control") ?? "";
    const mime = (response.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
    if (response.status !== 200 || response.redirected || mime !== "application/json" ||
        !/(?:^|,)\s*no-store\s*(?:,|$)/i.test(cachePolicy)) return false;
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    let count = 0, body = "";
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) { complete = true; break; }
      if (!(value instanceof Uint8Array)) return false;
      count += value.byteLength;
      if (count > RUNTIME_APPROVAL_MAX_BYTES) return false;
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    return /^[ \t\r\n]*\{[ \t\r\n]*"enabled"[ \t\r\n]*:[ \t\r\n]*true[ \t\r\n]*\}[ \t\r\n]*$/.test(body);
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!complete) cancel();
    reader.releaseLock();
  }
}

export async function isManagedSwapRuntimeApproved(scope, statusUrl = "/swap-runtime-status.json") {
  if (!scope || typeof scope.fetch !== "function" || !RUNTIME_STATUS_URLS.has(statusUrl)) return false;
  const controller = new AbortController();
  let timer;
  const deadline = new Promise(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve(false); }, RUNTIME_APPROVAL_TIMEOUT_MS);
  });
  try {
    const check = (async () => {
      try {
        const response = await scope.fetch(statusUrl, {
          method: "GET", credentials: "omit", cache: "no-store", redirect: "error",
          signal: controller.signal
        });
        return await readRuntimeApproval(response, controller.signal);
      } catch {
        return false;
      }
    })();
    // Explicit deadline also settles the UI if a mocked/nonconforming
    // transport fails to honor AbortSignal. Late approval is discarded.
    return await Promise.race([check, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

function loadReviewedScript(doc, source) {
  return new Promise((resolve, reject) => {
    const script = doc.createElement("script");
    script.src = source.url;
    script.integrity = source.integrity;
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    script.async = true;
    script.dataset.climboriaProviderScript = "jupiter-terminal";
    let settled = false;
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      script.onload = null;
      script.onerror = null;
      if (error) {
        try { script.remove(); } catch { /* cannot undo vendor execution */ }
        reject(error);
      } else resolve();
    };
    const timeout = setTimeout(() => finish(new Error("Provider script did not finish loading")), 12000);
    script.onload = () => finish();
    script.onerror = () => finish(new Error("Reviewed provider script failed the load or integrity check"));
    try { doc.head.appendChild(script); }
    catch (error) { finish(error); }
  });
}

/**
 * This deliberately does not import or share Climboria's wallet provider.
 * Once explicitly enabled and source-pinned, the Jupiter widget alone owns
 * provider wallet prompts and on-chain swap submission.
 */
export function initializeManagedSwapHost({ doc, scope, config }) {
  const panel = doc.querySelector("[data-climboria-managed-swap-panel]");
  if (!panel) return { ready: false, reason: "no-host" };
  const buttons = [...doc.querySelectorAll("[data-climboria-managed-swap-open]")];
  const target = panel.querySelector("[data-climboria-managed-swap-target]");
  const status = panel.querySelector("[data-climboria-managed-swap-status]");
  const close = panel.querySelector("[data-climboria-managed-swap-close]");
  const surface = panel.getAttribute?.("data-climboria-managed-swap-surface");
  const approved = isManagedProviderSurfaceApproved(config, surface)
    ? validateManagedProviderConfig(config) : null;
  const runtimeStatusUrl = managedProviderStatusUrl(config, surface);
  if (!approved || !runtimeStatusUrl || !target || !target.id || !status || !close || !buttons.length) {
    buttons.forEach(button => { button.hidden = true; });
    panel.hidden = true;
    return { ready: false, reason: "provider-not-approved" };
  }
  let loading = false;
  let mounted = false;
  let mountedPair = null;
  // Vendor init can asynchronously create its own root before resolving.
  // Close/revoke must conceal that partial UI as well as mounted instances.
  let providerInitInFlight = false;
  // Jupiter.close() hides the vendor-owned root as well as our panel.
  // A fresh, explicitly approved reopen must invoke the official resume().
  let providerConcealedByClose = false;
  let scriptLoaded = false;
  // A failed/uncertain executable load or timed-out vendor init is not safe
  // to retry in the same document. Removing a script cannot undo execution.
  let providerQuarantined = false;
  let pageSuspended = false;
  let lastTrigger = null;
  // Closing invalidates any pending script-load result. A late third-party
  // response must never mount wallet-enabled UI behind a closed panel.
  let openRequestId = 0;
  const expanded = value => buttons.forEach(button => button.setAttribute?.("aria-expanded", String(value)));
  // Even when a widget remains open, the operator may revoke the release
  // switch. Check periodically while the panel is visible. This only blocks
  // future interaction with the UI: an active third-party wallet prompt or
  // already signed/submitted transaction cannot be cancelled here.
  const ACTIVE_APPROVAL_POLL_MS = 15000;
  let activeCheckTimer = null;
  let activeCheckInFlight = false;
  let resumeCheckInFlight = false;
  const stopActiveApprovalChecks = () => {
    if (activeCheckTimer !== null) {
      scope.clearInterval?.(activeCheckTimer);
      activeCheckTimer = null;
    }
  };
  const recheckActivePanel = async () => {
    if (activeCheckInFlight || panel.hidden) return;
    // The first-party picker should send a pair-change notification, but an
    // interrupted or missed event must not leave the previous vendor wallet
    // form visible until the next user click or tab return.
    if (mounted && !sameMountedTradeIntent()) {
      hideRevoked();
      status.textContent = stalePairMessage;
      return;
    }
    activeCheckInFlight = true;
    const requestId = openRequestId;
    try {
      const stillApproved = await isManagedSwapRuntimeApproved(scope, runtimeStatusUrl);
      if (requestId !== openRequestId || panel.hidden) return;
      // The selected mints may have changed while the uncached approval fetch
      // was pending. Revalidate immediately before retaining the mounted UI.
      if (mounted && !sameMountedTradeIntent()) {
        hideRevoked();
        status.textContent = stalePairMessage;
      } else if (!stillApproved) {
        hideRevoked();
      }
    } finally {
      activeCheckInFlight = false;
    }
  };
  const startActiveApprovalChecks = () => {
    if (activeCheckTimer === null && typeof scope.setInterval === "function") {
      activeCheckTimer = scope.setInterval(recheckActivePanel, ACTIVE_APPROVAL_POLL_MS);
    }
  };
  // Negative status permanently hides launchers until this document reloads.
  // It cannot cancel an already granted wallet prompt or signed transaction.
  const sameMountedPair = () => {
    const selected = readSelectedProviderPair(panel);
    return (selected === null && mountedPair === null) ||
      (selected !== null && mountedPair !== null &&
       selected.inputMint === mountedPair.inputMint &&
       selected.outputMint === mountedPair.outputMint);
  };
  // A missed UI network-change event can leave the Solana mint attributes
  // unchanged while the active Swap tab has already switched to Base.
  // Only a still-selected Solana pair is safe to keep in the old vendor UI.
  const sameMountedTradeIntent = () =>
    sameMountedPair() && (surface !== "swap" ||
      panel.getAttribute?.("data-climboria-managed-swap-network") === "solana");
  const stalePairMessage = "Selected token or trade direction changed. The previous Jupiter widget was closed to avoid trading an outdated pair. Refresh the page, select the intended mints, and open a new provider session. Existing wallet prompts or submitted transactions cannot be cancelled.";
  const hideRevoked = () => {
    stopActiveApprovalChecks();
    ++openRequestId;
    panel.hidden = true;
    expanded(false);
    buttons.forEach(control => { control.hidden = true; });
    // The official Jupiter.close() only hides its own mounted instance;
    // it does not cancel an external wallet popup or any signed transaction.
    // Invoke it best-effort to conceal provider-owned overlays in addition
    // to our enclosing panel, and never let vendor errors reopen the UI.
    if ((mounted || providerInitInFlight) && typeof scope.Jupiter?.close === "function") {
      try { scope.Jupiter.close(); } catch { /* first-party panel is already hidden */ }
    }
    status.textContent = "Provider access has been paused. Refresh to check again. Existing wallet requests and submitted transactions are not cancelled.";
  };
  // The first-party quote/market selector notifies this host after updating
  // its pair attributes. A mounted or initializing Jupiter instance does not
  // automatically adopt new mints; immediately conceal its old wallet form.
  doc.addEventListener?.("climboria:managed-provider-pair-change", () => {
    // Swap's Base tab is intentionally not a Jupiter provider session.
    // The network-switch handler already sends Close and fences pending init;
    // preserve the previously mounted Solana pair for a later explicit return
    // to Solana without treating the temporary Base selection as a mint trade.
    if (surface === "swap" &&
        panel.getAttribute?.("data-climboria-managed-swap-network") !== "solana") return;
    if (!mounted && !loading && !providerInitInFlight) return;
    // DEX market/limit selection may change trade intent before a verified
    // token pair exists; both old/new pair attributes can still be null.
    // Treat every explicit DEX selection update as session-invalidating.
    // Swap may retain the same verified pair across unrelated UI updates.
    if (surface === "swap" && mounted && sameMountedPair()) return;
    hideRevoked();
    status.textContent = stalePairMessage;
  });
  expanded(false);
  buttons.forEach(button => {
    button.hidden = false;
    button.addEventListener("click", async () => {
      // Keep an already-mounted wallet widget concealed until a NEW
      // uncached approval check passes; never expose stale-tab controls.
      if (providerQuarantined || pageSuspended) return;
      lastTrigger = button;
      if (loading) {
        status.textContent = "Provider is finishing a previous load. If the panel stays empty, click Swap again.";
        return;
      }
      const requestId = ++openRequestId;
      loading = true;
      buttons.forEach(control => { control.disabled = true; });
      status.textContent = "Checking current provider release approval. No wallet transaction has been requested by Climboria.";
      try {
        // Reject a forged or half-updated market selection before making any
        // provider request or fetching third-party executable code.
        const selectedPair = readSelectedProviderPair(panel);
        // A selector may have changed while its normal pair-change event was
        // missed. Before handling even an invalid/cleared new selection,
        // conceal the *already mounted* Jupiter wallet form for the old mints.
        // Otherwise the invalid-selection explanation below could re-expose
        // a stale third-party widget without invoking any fresh provider init.
        if (mounted && !sameMountedTradeIntent()) {
          hideRevoked();
          status.textContent = stalePairMessage;
          return;
        }
        if (surface === "swap" &&
            panel.getAttribute?.("data-climboria-managed-swap-network") !== "solana") {
          throw new Error("Jupiter Plugin is unavailable on Base");
        }
        // The Swap's selected mint pair is mandatory. A cleared/invalid
        // first-party selection must not open Jupiter's unrelated default form.
        // DEX may intentionally start without a market pair; its independent
        // trade-intent invalidation still closes any stale mounted vendor UI.
        if (surface === "swap" && selectedPair === null) {
          throw new Error("Invalid or incomplete Jupiter input/output mint selection");
        }
        integratedTerminalOptions(target.id, selectedPair);
        // Page-load approval may be revoked while this document stays open.
        const allowedOnOpen = await isManagedSwapRuntimeApproved(scope, runtimeStatusUrl);
        if (requestId !== openRequestId) return;
        if (!allowedOnOpen) {
          hideRevoked();
          return;
        }
        // A mounted third-party widget owns its *original* pair. Initial mints
        // are hints passed only to Jupiter.init(), not a live reconfiguration.
        // Never reopen the old wallet interface after the user changes a
        // Solana token or direction (or clears the pair for Limit/invalid mint).
        // Check BEFORE revealing either the first-party or vendor-owned UI.
        if (mounted && !sameMountedTradeIntent()) {
          hideRevoked();
          status.textContent = stalePairMessage;
          return;
        }
        panel.hidden = false;
        expanded(true);
        startActiveApprovalChecks();
        panel.scrollIntoView?.({ behavior: "smooth", block: "start" });
        if (mounted) {
          if (providerConcealedByClose) {
            // The official Plugin uses display:none on its own root when
            // close() is called. Reopening the host alone would leave an
            // invisible wallet widget unless resume() succeeds.
            try {
              if (typeof scope.Jupiter?.resume !== "function") {
                throw new Error("Jupiter.resume is unavailable");
              }
              scope.Jupiter.resume();
              providerConcealedByClose = false;
            } catch {
              // Never claim a working wallet UI when vendor resume failed.
              try { scope.Jupiter?.close?.(); } catch { /* best effort */ }
              stopActiveApprovalChecks();
              panel.hidden = true;
              expanded(false);
              status.textContent = "Provider could not be reopened safely. Refresh the page to retry; existing wallet requests or transactions are not cancelled.";
              return;
            }
          }
          status.textContent = "Provider interface loaded. Wallet prompts and execution are handled by the provider. Check every transaction in your wallet.";
          return;
        }
        status.textContent = "Loading verified provider integration. No wallet transaction has been requested by Climboria.";
        if (!scriptLoaded) {
          try {
            await loadReviewedScript(doc, approved);
            scriptLoaded = true;
          } catch (error) {
            providerQuarantined = true;
            stopActiveApprovalChecks();
            buttons.forEach(control => { control.hidden = true; });
            throw error;
          }
        }
        if (requestId !== openRequestId || panel.hidden) return;
        // Approval may also be revoked during the external script download.
        const allowedOnInit = await isManagedSwapRuntimeApproved(scope, runtimeStatusUrl);
        if (requestId !== openRequestId || panel.hidden) return;
        if (!allowedOnInit) {
          hideRevoked();
          return;
        }
        if (!scope.Jupiter || typeof scope.Jupiter.init !== "function") {
          throw new Error("The reviewed provider did not expose the expected integration API");
        }
        // Read the currently verified DEX pair only at the user-triggered
        // initialization boundary. A partial or invalid pair fails closed.
        // Revalidate after async script/runtime checks: the selected token
        // may have changed while the browser was fetching the Plugin.
        const selection = readSelectedProviderPair(panel);
        if (surface === "swap" &&
            panel.getAttribute?.("data-climboria-managed-swap-network") !== "solana") {
          throw new Error("Jupiter Plugin is unavailable on Base");
        }
        // Token selection may be cleared during script/status fetch. Recheck
        // immediately before vendor init, even if a UI notification was missed.
        if (surface === "swap" && selection === null) {
          throw new Error("Invalid or incomplete Jupiter input/output mint selection");
        }
        const options = integratedTerminalOptions(target.id, selection);
        // A close/revoke during the vendor's asynchronous init must hide any
        // partially mounted provider root immediately, not only on resolution.
        providerInitInFlight = true;
        let initTimer;
        let initTimedOut = false;
        const provider = scope.Jupiter;
        const closeLateInit = () => {
          if (initTimedOut) {
            try { provider.close?.(); } catch { /* best effort only */ }
          }
        };
        try {
          const initialization = Promise.resolve(provider.init(options));
          // A vendor promise cannot be cancelled; conceal late success AND
          // rejection after a timeout, without allowing a second init.
          initialization.then(closeLateInit, closeLateInit);
          const deadline = new Promise((_, reject) => {
            initTimer = setTimeout(() => {
              initTimedOut = true;
              providerQuarantined = true;
              reject(new Error("Provider initialization deadline exceeded"));
            }, 12000);
          });
          await Promise.race([initialization, deadline]);
        } finally {
          clearTimeout(initTimer);
        }
        // Even when the first-party selector misses its pair-change event,
        // a vendor init can resolve after the user changed mints/network.
        // Do not expose or record a mounted wallet form for the old selection.
        const nowSelected = readSelectedProviderPair(panel);
        const sameInitializedPair = selection === null ? nowSelected === null :
          nowSelected !== null && selection.inputMint === nowSelected.inputMint &&
          selection.outputMint === nowSelected.outputMint;
        if (requestId === openRequestId && !panel.hidden &&
            (!sameInitializedPair || (surface === "swap" &&
              panel.getAttribute?.("data-climboria-managed-swap-network") !== "solana"))) {
          // Keep providerInitInFlight true until hideRevoked() has closed the
          // vendor-owned root, including any UI built by async init().
          hideRevoked();
          status.textContent = stalePairMessage;
          providerInitInFlight = false;
          return;
        }
        providerInitInFlight = false;
        // Late vendor init may finish after close/revoke. Hide its own overlay,
        // not only the first-party panel. This cannot cancel wallet prompts.
        if (requestId !== openRequestId || panel.hidden) {
          try { scope.Jupiter.close?.(); } catch { /* fail closed */ }
          return;
        }
        mountedPair = selection;
        mounted = true;
        providerConcealedByClose = false;
        if (requestId === openRequestId && !panel.hidden) {
          status.textContent = "Provider interface loaded. Wallet prompts and execution are handled by the provider. Check every transaction in your wallet.";
        }
      } catch (error) {
        const failedProviderInit = providerInitInFlight;
        providerInitInFlight = false;
        if (failedProviderInit) {
          // The vendor may have built an overlay before rejecting init.
          // Keep the first-party surface closed, even if close() throws.
          try { scope.Jupiter?.close?.(); } catch { /* best effort */ }
          panel.hidden = true;
          expanded(false);
          stopActiveApprovalChecks();
          // A partially mounted provider instance may be in an unknown state.
          // Require a new page load instead of retrying the same instance.
          providerQuarantined = true;
          buttons.forEach(control => { control.hidden = true; });
        }
        if (requestId === openRequestId) {
          if (failedProviderInit) {
            status.textContent = "Provider initialization failed and its interface was hidden. Refresh before retrying. Existing wallet requests or submitted transactions are not cancelled.";
          } else if (error?.message === "Invalid or incomplete Jupiter input/output mint selection") {
            // Invalid market hints are rejected before any provider script loads.
            // Reveal only an explanatory first-party panel, never the wallet UI.
            panel.hidden = false;
            expanded(true);
            status.textContent = "Selected token pair is invalid or incomplete. Verify the token mint and select Buy or Sell again; no Jupiter wallet request was made.";
          } else if (error?.message === "Jupiter Plugin is unavailable on Base") {
            // Solana provider never loads for a Base-selected user.
            panel.hidden = false;
            expanded(true);
            status.textContent = "Jupiter Plugin supports Solana swaps only. Return to the Solana tab; no wallet request was made.";
          } else if (!panel.hidden) {
            status.textContent = "Provider integration unavailable. Review outstanding wallet prompts or activity before retrying. Refresh the page before another attempt. Climboria did not submit a swap.";
          }
        }
      } finally {
        loading = false;
        buttons.forEach(control => { control.disabled = false; });
      }
    });
  });
  close.addEventListener("click", () => {
    stopActiveApprovalChecks();
    ++openRequestId;
    panel.hidden = true;
    expanded(false);
    // Closing the host must also hide the official Plugin-owned widget.
    // It cannot cancel separate wallet confirmations or submitted swaps.
    if ((mounted || providerInitInFlight) && typeof scope.Jupiter?.close === "function") {
      try {
        scope.Jupiter.close();
        if (mounted) providerConcealedByClose = true;
      } catch { /* first-party panel is already hidden */ }
    }
    lastTrigger?.focus?.();
    status.textContent = (mounted || providerInitInFlight)
      ? "Provider panel hidden. Closing this page does not cancel wallet prompts or on-chain transactions."
      : "Provider panel closed. No swap was submitted by Climboria.";
  });
  // Background tabs may throttle even the 15-second interval for minutes.
  // On return, conceal any mounted provider BEFORE requesting a new no-store
  // approval. This is only an exposure guard: it cannot recall a wallet
  // prompt or a transaction already submitted by third-party software.
  const recheckOnTabReturn = async () => {
    if (providerQuarantined || pageSuspended || !mounted || loading || panel.hidden || resumeCheckInFlight) return;
    resumeCheckInFlight = true;
    // Fence out an older active-interval response and any in-flight close.
    const requestId = ++openRequestId;
    stopActiveApprovalChecks();
    panel.hidden = true;
    expanded(false);
    // A first-party hidden panel may not conceal a vendor-owned overlay.
    // Hide Jupiter's *own* root synchronously, before awaiting status.
    // The official close()/resume() pair only controls the widget display:
    // neither can cancel an existing wallet prompt or blockchain transaction.
    try {
      if (typeof scope.Jupiter?.close !== "function" ||
          typeof scope.Jupiter?.resume !== "function") {
        throw new Error("Jupiter close/resume is unavailable");
      }
      scope.Jupiter.close();
      providerConcealedByClose = true;
    } catch {
      hideRevoked();
      status.textContent = "Provider could not be safely concealed. Refresh before retrying. Existing wallet requests and submitted transactions are not cancelled.";
      resumeCheckInFlight = false;
      return;
    }
    status.textContent = "Rechecking provider release approval after returning to this tab. Existing wallet requests and submitted transactions are not cancelled.";
    try {
      const stillApproved = await isManagedSwapRuntimeApproved(scope, runtimeStatusUrl);
      if (requestId !== openRequestId) return;
      if (!stillApproved) {
        hideRevoked();
        return;
      }
      // The market can change while this tab was hidden or the status
      // request was pending. Never resume a mounted form for the old mints.
      if (!sameMountedTradeIntent()) {
        hideRevoked();
        status.textContent = stalePairMessage;
        return;
      }
      // Do not expose Jupiter-owned UI unless approval is still current.
      // The call is synchronous in the official Jupiter Plugin library.
      try {
        scope.Jupiter.resume();
        providerConcealedByClose = false;
      } catch {
        hideRevoked();
        status.textContent = "Provider could not be safely resumed. Refresh before retrying. Existing wallet requests and submitted transactions are not cancelled.";
        return;
      }
      panel.hidden = false;
      expanded(true);
      status.textContent = "Provider interface loaded. Wallet prompts and execution are handled by the provider. Check every transaction in your wallet.";
      startActiveApprovalChecks();
    } finally {
      resumeCheckInFlight = false;
    }
  };
  // A BFCache restoration is not a new document: old vendor code, promises
  // and wallet state may survive. Never resurrect a used or pending session
  // after navigation. A fresh document is required for another provider load.
  const quarantineForPageLifecycle = () => {
    if (providerQuarantined) return;
    providerQuarantined = true;
    hideRevoked();
    status.textContent = "Provider session hidden after leaving the page. Refresh before starting another session. Existing wallet requests and submitted transactions are not cancelled.";
  };
  scope.addEventListener?.("pagehide", () => {
    pageSuspended = true;
    if (loading || mounted || providerInitInFlight || scriptLoaded || resumeCheckInFlight) {
      quarantineForPageLifecycle();
    } else {
      ++openRequestId;
      stopActiveApprovalChecks();
    }
  });
  doc.addEventListener?.("visibilitychange", () => {
    // An unfinished first-time load must not initialize in a hidden tab.
    // Mounted sessions retain their existing fresh-approval-on-return policy.
    if (doc.visibilityState === "hidden") {
      if (loading && !mounted) quarantineForPageLifecycle();
      return;
    }
    if (doc.visibilityState === "visible") return recheckOnTabReturn();
  });
  scope.addEventListener?.("focus", () => recheckOnTabReturn());
  scope.addEventListener?.("pageshow", event => {
    pageSuspended = false;
    if (event?.persisted && !providerQuarantined) return recheckOnTabReturn();
  });
  return { ready: true, reason: "approved-script-configured" };
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const boot = async () => {
    const config = window.CLIMBORIA_SWAP_CONFIG?.managedProvider;
    const surface = document.querySelector("[data-climboria-managed-swap-panel]")
      ?.getAttribute("data-climboria-managed-swap-surface");
    const runtimeStatusUrl = managedProviderStatusUrl(config, surface);
    const runtimeEnabled = isManagedProviderSurfaceApproved(config, surface) &&
      validateManagedProviderConfig(config) && runtimeStatusUrl &&
      await isManagedSwapRuntimeApproved(window, runtimeStatusUrl);
    initializeManagedSwapHost({ doc: document, scope: window, config: runtimeEnabled ? config : null });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else boot();
}
