/**
 * Base (chain 8453) contract-first market discovery on Climboria Swap.
 * Read-only, provider-reported DexScreener pool observations. NOT a swap quote,
 * router, wallet connection, token verification or a transaction approval.
 */
export const BASE_CHAIN_ID = 8453;
export const BASE_MARKET_ENDPOINT = "https://api.dexscreener.com/latest/dex/tokens/";
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MAX_PAIRS = 8;
const MAX_RESPONSE_BYTES = 450000;
const LOOKUP_TIMEOUT_MS = 10000;

export function canonicalBaseAddress(value) {
  return typeof value === "string" && ADDRESS_RE.test(value.trim())
    ? value.trim().toLowerCase() : null;
}

function metric(value, { positive = false } = {}) {
  if ((typeof value !== "number" && (typeof value !== "string" || !value.trim() || value.length > 50)))
    return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || (positive && number <= 0)) return null;
  return number;
}

/**
 * A DexScreener USD price is for pair.baseToken, NEVER pair.quoteToken.
 * Match the exact user-supplied EVM contract on the Base chain (not the symbol).
 */
// Explicit internal allowlist; this is a read-only parser, NOT release authorization.
const EVM_MARKET_CHAINS = Object.freeze({8453:"base",1:"ethereum",56:"bsc"});
export function parseEvmMarketPairs(payload, contract, chainId) {
  if (!Number.isSafeInteger(chainId) || !Object.hasOwn(EVM_MARKET_CHAINS, chainId)) return [];
  const providerChain = EVM_MARKET_CHAINS[chainId];
  const address = canonicalBaseAddress(contract);
  if (!address || !Array.isArray(payload?.pairs)) return [];
  const observations = payload.pairs.slice(0, 150);
  // Check identities before contract/liquidity filtering. Even an unrelated
  // or illiquid contradictory row must not legitimize a requested pool.
  const identities = new Map(), conflicts = new Set();
  for (const pair of observations) {
    if (pair?.chainId !== providerChain) continue;
    const id = canonicalBaseAddress(pair.pairAddress);
    if (!id) continue;
    const base = canonicalBaseAddress(pair.baseToken?.address);
    const quote = canonicalBaseAddress(pair.quoteToken?.address);
    if (!base || !quote || base === quote || [id,base,quote].some(v=>/^0x(?:0{40}|e{40})$/.test(v))) {
      conflicts.add(id);
      continue;
    }
    const identity = base+"|"+quote;
    if (identities.has(id) && identities.get(id) !== identity) conflicts.add(id);
    else identities.set(id,identity);
  }
  const byPair = new Map();
  for (const pair of observations) {
    if (!pair || pair.chainId !== providerChain) continue;
    const pairAddress = canonicalBaseAddress(pair.pairAddress);
    const baseAddress = canonicalBaseAddress(pair.baseToken?.address);
    const quoteAddress = canonicalBaseAddress(pair.quoteToken?.address);
    if (!pairAddress || conflicts.has(pairAddress) || !baseAddress || !quoteAddress || baseAddress === quoteAddress || (baseAddress !== address && quoteAddress !== address)) continue;
    const liquidity = metric(pair.liquidity?.usd, { positive: true });
    if (liquidity === null) continue; // No credible pool liquidity for this discovery card.
    const isBaseAsset = baseAddress === address;
    const rawSymbol = isBaseAsset ? pair.baseToken?.symbol : pair.quoteToken?.symbol;
    const symbol = typeof rawSymbol === "string" ? rawSymbol.slice(0, 24) : "Unknown";
    const quoteSymbol = typeof (isBaseAsset ? pair.quoteToken?.symbol : pair.baseToken?.symbol) === "string"
      ? (isBaseAsset ? pair.quoteToken.symbol : pair.baseToken.symbol).slice(0, 24) : "Unknown";
    const priceUsd = isBaseAsset ? metric(pair.priceUsd, { positive: true }) : null;
    const volume24hUsd = metric(pair.volume?.h24);
    const change24h = isBaseAsset ? metricSigned(pair.priceChange?.h24) : null;
    const item = {
      contract: address, pairAddress, symbol, quoteSymbol,
      venue: typeof pair.dexId === "string" ? pair.dexId.slice(0, 32) : "Unknown",
      priceUsd, volume24hUsd, liquidityUsd: liquidity, change24h,
      priceAvailable: isBaseAsset && priceUsd !== null
    };
    const previous = byPair.get(pairAddress);
    if (!previous || item.liquidityUsd > previous.liquidityUsd) byPair.set(pairAddress, item);
  }
  return [...byPair.values()]
    .sort((a,b) => b.liquidityUsd-a.liquidityUsd || a.pairAddress.localeCompare(b.pairAddress))
    .slice(0,MAX_PAIRS);
}
// Existing Base runtime remains pinned to chain 8453; no new chain is exposed.
export function parseBaseMarketPairs(payload, contract) {
  return parseEvmMarketPairs(payload, contract, BASE_CHAIN_ID);
}
function metricSigned(value) {
  if ((typeof value !== "number" && (typeof value !== "string" || !value.trim() || value.length > 50)))
    return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
export function baseMarketUrl(contract) {
  const value = canonicalBaseAddress(contract);
  return value ? BASE_MARKET_ENDPOINT + value : null;
}

// Shared bounded, read-only transport for Base and secondary EVM discovery.
// Distinguish invalid provider payloads from a genuine empty list of pools.
// Shared per-page provider cooldown. Never schedules a retry or caches market data.
const rateLimitUntil = new WeakMap();
export function marketCooldownSeconds(scope, now = Date.now()) {
  return Math.max(0, Math.ceil(((rateLimitUntil.get(scope) || 0) - now) / 1000));
}
export function noteMarketRateLimit(scope, response, now = Date.now()) {
  if (response?.status !== 429) return;
  const raw = response.headers?.get("retry-after")?.trim() || "";
  let seconds = 30;
  if (/^\d{1,10}$/.test(raw)) seconds = Number(raw);
  else if (raw.length <= 100 && /^[A-Za-z]{3}, /.test(raw)) {
    const timestamp = Date.parse(raw);
    if (Number.isFinite(timestamp)) seconds = Math.ceil((timestamp - now) / 1000);
  }
  const until = now + Math.min(120, Math.max(5, seconds)) * 1000;
  rateLimitUntil.set(scope, Math.max(rateLimitUntil.get(scope) || 0, until));
}
export function marketCooldownMessage(seconds) {
  return "Market provider rate-limited. Try again manually in " + seconds + "s. No automatic retry or transaction.";
}
export async function readEvmMarketResponse(response, signal) {
  if (!response?.ok) { try { await response?.body?.cancel(); } catch {} throw Error("Market provider unavailable"); }
  const type = response.headers?.get("content-type") || "";
  const declared = response.headers?.get("content-length");
  if (!/^application\/json\s*(?:;|$)/i.test(type) ||
      (declared !== null && declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > MAX_RESPONSE_BYTES))) {
    try { await response.body?.cancel(); } catch {}
    throw Error("Invalid or oversized market response");
  }
  const reader = response.body?.getReader();
  if (!reader) throw Error("Missing market response body");
  const decoder = new TextDecoder("utf-8", {fatal:true});
  let bytes=0, text="";
  try {
    for (;;) {
      signal?.throwIfAborted();
      const {done,value}=await reader.read();
      signal?.throwIfAborted();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>MAX_RESPONSE_BYTES) throw Error("Oversized market response");
      text+=decoder.decode(value,{stream:true});
    }
    const payload=JSON.parse(text+decoder.decode());
    if(!Array.isArray(payload?.pairs)) throw Error("Invalid market response schema");
    return payload;
  } catch(error) {
    try { await reader.cancel(); } catch {}
    throw error;
  } finally { reader.releaseLock(); }
}

const usd = value => value === null
  ? "Unavailable" : new Intl.NumberFormat("en-US", {
      style:"currency", currency:"USD", maximumFractionDigits:value < 1 ? 8 : 2
    }).format(value);

export function initializeBaseMarketPreview({ doc = document, scope = window, fetchImpl = scope.fetch?.bind(scope) } = {}) {
  const panel = doc.getElementById("baseMarketPanel");
  const form = doc.getElementById("baseMarketForm");
  const input = doc.getElementById("baseMarketContract");
  const status = doc.getElementById("baseMarketStatus");
  const results = doc.getElementById("baseMarketResults");
  if (!panel || !form || !input || !status || !results || typeof fetchImpl !== "function") return { ready:false };
  let sequence = 0, activeController = null, activeContract = null;
  let linkedPool = null, linkedContractIdentity = null;
  const baseSelected = () => doc.documentElement?.dataset?.climboriaSwapNetwork === "base";
  const reset = (message) => {
    ++sequence;
    if (activeController) activeController.abort();
    activeController = null;
    activeContract = null;
    results.replaceChildren();
    status.textContent = message;
  };
  const sync = () => {
    const onBase = baseSelected();
    panel.hidden = !onBase;
    if (!onBase) { input.value=""; linkedPool=null; linkedContractIdentity=null; reset("Select Base to inspect ERC-20 pool data."); }
    else if (!activeController && !results.childElementCount) status.textContent =
      "Enter an exact Base ERC-20 contract address (0x + 40 hex characters).";
  };
  const render = (pairs, contract, requestedPool = null) => {
    results.replaceChildren();
    const heading = doc.createElement("p");
    heading.className = "base-market-proof";
    heading.textContent = "Chain: Base (8453) · Exact contract match: " + contract + " · DexScreener market data only · Retrieved " + new Date().toISOString() + " (provider update time unknown)";
    const save = doc.createElement("button");
    save.type = "button";
    save.className = "base-market-save";
    save.dataset.saveBaseContract = contract;
    save.textContent = "Save Base token";
    heading.appendChild(save);
    results.appendChild(heading);
    if (requestedPool) {
      const note = doc.createElement("p");
      const found = pairs.some(pair => pair.pairAddress === requestedPool);
      note.className = "base-market-note";
      note.textContent = found ? "Requested pool matched: " + requestedPool : "Requested pool unavailable in returned observations: " + requestedPool + ". Other pools are listed separately; no substitution.";
      results.appendChild(note);
    }
    for (const pair of pairs) {
      const card = doc.createElement("article");
      card.className = "base-market-pair";
      const name = doc.createElement("h4");
      name.textContent = pair.symbol + " / " + pair.quoteSymbol + " · " + pair.venue + (pair.pairAddress === requestedPool ? " · Requested pool" : "");
      card.appendChild(name);
      const address = doc.createElement("p");
      address.className = "base-market-contract";
      address.textContent = "Pool: " + pair.pairAddress;
      card.appendChild(address);
      const numbers = doc.createElement("p");
      numbers.className = "base-market-metrics";
      numbers.textContent = "Contract token USD price: " + usd(pair.priceUsd) +
        " · Pool liquidity: " + usd(pair.liquidityUsd) +
        " · 24h volume: " + usd(pair.volume24hUsd) +
        (pair.change24h === null ? "" : " · 24h change: " + pair.change24h.toFixed(2) + "%");
      card.appendChild(numbers);
      if (!pair.priceAvailable) {
        const note = doc.createElement("p");
        note.className = "base-market-note";
        note.textContent = "Selected contract is the pool quote asset or has no reported price. The displayed USD price is unavailable; we will not show the other token's price.";
        card.appendChild(note);
      }
      const link = doc.createElement("a");
      link.href = "https://dexscreener.com/base/" + pair.pairAddress;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.referrerPolicy = "no-referrer";
      link.textContent = "Inspect this Base pool on DexScreener";
      card.appendChild(link);
      results.appendChild(card);
    }
    const explorer = doc.createElement("a");
    explorer.href = "https://basescan.org/token/" + contract;
    explorer.target = "_blank";
    explorer.rel = "noopener noreferrer";
    explorer.referrerPolicy = "no-referrer";
    explorer.textContent = "Inspect the exact ERC-20 contract on BaseScan";
    results.appendChild(explorer);
  };
  input.addEventListener("input", () => { linkedPool = null; linkedContractIdentity = null; reset("Contract changed. Select Find Base pools to load current data."); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!baseSelected()) { reset("Base is not selected. No Base request sent."); return; }
    const contract = canonicalBaseAddress(input.value);
    // Repeated explicit submits for the same in-flight identity must not restart the GET.
    if (contract && activeController && activeContract === contract) return;
    reset("Checking live Base pool market data…");
    if (!contract) {
      status.textContent = "Enter the exact 0x-prefixed 40-hex Base ERC-20 address. Symbols are not unique.";
      return;
    }
    const cooldown = marketCooldownSeconds(scope);
    if (cooldown) { status.textContent = marketCooldownMessage(cooldown); return; }
    const request = sequence;
    const controller = new AbortController();
    activeController = controller;
    activeContract = contract;
    const timeout = scope.setTimeout?.(() => controller.abort(), LOOKUP_TIMEOUT_MS);
    const current = () => request === sequence && baseSelected() && canonicalBaseAddress(input.value) === contract;
    try {
      const response = await fetchImpl(baseMarketUrl(contract), {
        method:"GET", redirect:"error", credentials:"omit", cache:"no-store", headers:{ accept:"application/json" },
        signal:controller.signal
      });
      if (current() && !controller.signal.aborted) noteMarketRateLimit(scope,response);
      const parsed = await readEvmMarketResponse(response,controller.signal);
      if (!current()) return;
      if (controller.signal.aborted) throw Error("Market lookup timed out");
      const pairs = parseBaseMarketPairs(parsed, contract);
      const requestedPool = linkedContractIdentity === contract ? linkedPool : null;
      if (!pairs.length) {
        status.textContent = "No Base pools with matching contract, consistent identity and positive reported liquidity. No price was inferred." +
          (requestedPool ? " Requested pool unavailable: " + requestedPool + ". No substitution." : "");
        return;
      }
      render(pairs, contract, requestedPool);
      status.textContent = "Found " + pairs.length + " Base pool(s). These are third-party market observations, NOT executable quotes, approved assets or wallet transactions.";
    } catch (error) {
      if (current()) {
        results.replaceChildren();
        const cooldown = marketCooldownSeconds(scope);
        status.textContent = cooldown ? marketCooldownMessage(cooldown) : "Base market lookup unavailable. No quote or transaction prepared.";
      }
    } finally {
      if (timeout !== undefined) scope.clearTimeout?.(timeout);
      if (request === sequence) { activeController = null; activeContract = null; }
    }
  });
  doc.getElementById("chainBase")?.addEventListener("click", sync);
  doc.getElementById("chainSolana")?.addEventListener("click", sync);
  doc.addEventListener?.("climboria:managed-provider-pair-change",sync);
  scope.addEventListener?.("pagehide", () => { if (activeController) reset("Market lookup canceled. Select Find Base pools to request current data."); });
  scope.addEventListener?.("popstate", () => scope.setTimeout?.(sync, 0));
  sync();
  // A read-only DEX-to-Swap link can prefill an exact Base contract, never
  // trigger a wallet prompt, trade, or even a provider GET without user action.
  const params = new URLSearchParams(scope.location?.search || "");
  if (baseSelected() && params.get("chain") === "base") {
    const linkedContract = canonicalBaseAddress(params.get("contract"));
    if (linkedContract) {
      input.value = linkedContract;
      linkedContractIdentity = linkedContract;
      linkedPool = canonicalBaseAddress(params.get("pool"));
      status.textContent = "Base contract prefilled from the DEX link. Select Find Base pools to load current provider data; no swap is prepared.";
    }
  }
  return { ready:true, sync };
}
if (typeof document !== "undefined" && typeof window !== "undefined") {
  initializeBaseMarketPreview();
}
