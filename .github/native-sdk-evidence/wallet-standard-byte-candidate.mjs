// Isolated feasibility candidate. NOT imported by the production site.
// No provider discovery, submission, retry, or fallback is implemented.
import {
  parseSolanaV0Transaction,
  validateUnsignedOrderTransaction,
  validateSignedOrderTransaction,
  encodeBase58
} from "../../dex/swap-proxy/src/transaction-validation.mjs";

const FEATURE = "solana:signTransaction";
const CHAIN = "solana:mainnet";
const VERSION = "1.0.0";
const has = (list, value) => Array.isArray(list) && list.includes(value);
function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}
function toBase64(bytes) {
  requireCondition(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= 1232,
    "Wallet must return bounded transaction bytes");
  return btoa(String.fromCharCode(...bytes));
}
function accountMatches(wallet, account, taker) {
  return wallet?.version === VERSION && has(wallet.accounts,account) &&
    account?.address === taker &&
    account.publicKey instanceof Uint8Array &&
    account.publicKey.length === 32 &&
    encodeBase58(account.publicKey) === taker &&
    has(account.chains,CHAIN) &&
    has(account.features,FEATURE) &&
    has(wallet.chains,CHAIN);
}

export function prepareByteCandidate({ originalTransaction, taker, wallet, account, isCurrent, chain }) {
  requireCondition(chain === CHAIN, "Explicit Solana mainnet chain required");
  requireCondition(typeof isCurrent === "function" && isCurrent() === true, "Stale or missing context");
  requireCondition(accountMatches(wallet, account, taker), "Wallet account identity or capability mismatch");
  const feature = wallet.features?.[FEATURE];
  requireCondition(feature?.version === VERSION && typeof feature.signTransaction === "function" &&
    has(feature.supportedTransactionVersions,0), "Wallet lacks explicit v0 byte signing support");
  const signTransaction = feature.signTransaction;
  const unsigned = validateUnsignedOrderTransaction({transaction:originalTransaction,taker});
  requireCondition(unsigned.ok, unsigned.error || "Invalid unsigned order");
  const parsed = parseSolanaV0Transaction(originalTransaction);
  requireCondition(parsed.instructions.length > 0, "Empty transaction instructions");
  const review = Object.freeze({
    version:0,
    chain:CHAIN,
    taker,
    requiredSignatures:parsed.requiredSignatures,
    instructions:Object.freeze(parsed.instructions.map(ix=>Object.freeze({
      programId:parsed.staticAccountKeys[ix.programIdIndex] ?
        encodeBase58(parsed.staticAccountKeys[ix.programIdIndex]) : null,
      programIdIndex:ix.programIdIndex,
      accountIndexes:Object.freeze([...ix.accountIndexes]),
      dataBytes:ix.data.length
    }))),
    // Address lookup entries are not resolved here; raw metadata is not semantic approval.
    unresolvedLookups:parsed.addressTableLookups.length
  });
  let used=false;
  function assertCurrent() {
    // Upstream example wallets may allocate a fresh feature wrapper per read.
    // Revalidate the current descriptor, retaining the original method identity.
    const currentFeature = wallet.features?.[FEATURE];
    requireCondition(isCurrent() === true && accountMatches(wallet,account,taker) &&
      currentFeature?.version === VERSION &&
      currentFeature.signTransaction === signTransaction &&
      has(currentFeature.supportedTransactionVersions,0),
      "Wallet or order context changed");
    return currentFeature;
  }
  return Object.freeze({review, async signOnce() {
    requireCondition(!used,"Candidate signing attempt already consumed");
    used=true;
    const currentFeature=assertCurrent();
    // The original base64 remains immutable even if a provider modifies this copy.
    const transaction=parseSolanaV0Transaction(originalTransaction).bytes.slice();
    const result=await signTransaction.call(currentFeature,{account,transaction,chain:CHAIN});
    assertCurrent();
    requireCondition(Array.isArray(result) && result.length === 1,
      "Expected exactly one Wallet Standard signing output");
    const signedTransaction=toBase64(result[0]?.signedTransaction);
    const checked=await validateSignedOrderTransaction({originalTransaction,signedTransaction,taker});
    assertCurrent();
    requireCondition(checked.ok,checked.error || "Signed order verification failed");
    // Evidence only. No fetch, submit, send, or execute operation.
    return Object.freeze({signedTransaction,submissionPerformed:false});
  }});
}
