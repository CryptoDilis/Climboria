#!/usr/bin/env python3
"""Compile-only successor feasibility experiment; never deploy or change canonical pins."""
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
BASELINE = ROOT / "src/V4TransferGatedSafeLocal.sol"
BASELINE_ARTIFACT = ROOT / "out/V4TransferGatedSafeLocal.sol/V4TransferGatedSafeLocal.json"
GENERATED = ROOT / "test/V4ConsentControllerSizeExperiment.generated.sol"
NAME = "V4ConsentControllerSizeExperiment"
ARGS = 384
COMPACT = ROOT / "test/V4CompactConsentBase.generated.sol"
EXPERIMENT = ROOT / "test/V4RotationConsentExperiment.t.sol"

def replace_once(s, old, new):
    if s.count(old) != 1:
        raise ValueError("unexpected source divergence: " + old)
    return s.replace(old, new, 1)

def sizes(path):
    a = json.loads(path.read_text())
    def read(part):
        code = a[part]["object"]
        if not re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+", code):
            raise ValueError("invalid compiler bytecode: " + part)
        raw = bytes.fromhex(code[2:])
        return len(raw), hashlib.sha256(raw).hexdigest()
    creation, creation_hash = read("bytecode")
    runtime, runtime_hash = read("deployedBytecode")
    return {"creationBytes": creation, "runtimeBytes": runtime,
            "initcodeBytesWithArgs": creation + ARGS,
            "creationSha256": creation_hash, "runtimeTemplateSha256": runtime_hash,
            "runtimeHeadroom": 24576-runtime, "initcodeHeadroom": 49152-creation-ARGS}

def main():
    if GENERATED.exists() or COMPACT.exists():
        raise RuntimeError("refuse to overwrite generated source")
    baseline = sizes(BASELINE_ARTIFACT)
    if baseline["creationBytes"] != 48152:
        raise ValueError("canonical creation length changed; review exact pins first")
    text = BASELINE.read_text()
    text = replace_once(text, 'import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";',
                        'import {RotationConsentExperiment} from "./V4RotationConsentExperiment.t.sol";')
    text = re.sub(r'from "\./(?!V4RotationConsentExperiment\.t\.sol)([^"]+)"', r'from "../src/\1"', text)
    text = replace_once(text, "contract V4TransferGatedSafeLocal is V4LocalEpochGuard",
                        "contract " + NAME + " is RotationConsentExperiment")
    text = replace_once(text, "V4LocalEpochGuard(w,implementation)", "RotationConsentExperiment(w,implementation)")
    text = replace_once(text, "interface ITransferGatedSafeAsset", "interface ITransferGatedSafeAsset")
    # Keep the existing 200-run experiment as a control. Compact variant removes
    # only the external parser/digest ABI from the guard and decodes exact offsets.
    # ECDSA.recover's canonical low-s and v checks remain in the pinned library.
    base = EXPERIMENT.read_text().split("interface VmConsentExperiment {", 1)[0]
    base = replace_once(base, "contract RotationConsentExperiment is BaseGuard",
                        "contract CompactConsentBase is BaseGuard")
    base = replace_once(base, "function consentDigest(bytes32 prefix,uint256 nonce,uint256 from,uint256 until) public view",
                        "function consentDigest(bytes32 prefix,uint256 nonce,uint256 from,uint256 until) private view")
    first = base.index("    function parseConsent(")
    last = base.index("    function checkAfterExecution(", first)
    base = base[:first] + """    function _verifyConsent(bytes memory data,Rotation memory p) private view {
        if(data.length!=261)revert Forbidden();
        bytes32 prefix;uint256 from;uint256 until;bytes32 r;bytes32 s;uint8 v;
        assembly {
            prefix := keccak256(add(data,32),132)
            from := mload(add(data,164))
            until := mload(add(data,196))
            r := mload(add(data,228))
            s := mload(add(data,260))
            v := and(mload(add(data,261)),255)
        }
        if(prefix!=p.digest||until>p.expiresAt||wallet.nonce()==0)revert Forbidden();
        _authorizationWindow(from,until);
        if(ECDSA.recover(consentDigest(prefix,wallet.nonce()-1,from,until),v,r,s)!=p.newOwner)revert Forbidden();
    }
""" + base[last:]
    compact = text.replace("RotationConsentExperiment", "CompactConsentBase")
    compact = replace_once(compact, 'from "./V4CompactConsentBase.t.sol"',
                           'from "./V4CompactConsentBase.generated.sol"')
    variants = [("original", 200, text), ("compact", 200, compact),
                ("compact", 1, compact)]
    try:
        COMPACT.write_text(base)
        for label, runs, source in variants:
            with tempfile.TemporaryDirectory(prefix="v4-consent-size-") as d:
                tmp = pathlib.Path(d)
                GENERATED.write_text(source)
                subprocess.run(["forge", "build", str(GENERATED.relative_to(ROOT)),
                                "--optimizer-runs", str(runs),
                                "--out", str(tmp/"out"), "--cache-path", str(tmp/"cache")],
                               cwd=ROOT, check=True)
                candidate = sizes(tmp/"out"/GENERATED.name/(NAME+".json"))
            fits = candidate["runtimeHeadroom"] >= 0 and candidate["initcodeHeadroom"] >= 0
            result = {"scope": "compile-only local successor; no deployment or authorization",
                      "checkout": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                      "variant": label, "optimizerRuns": runs,
                      "baseline": baseline, "candidate": candidate,
                      "generatedSourceSha256": hashlib.sha256(source.encode()).hexdigest(),
                      "compactBaseSha256": hashlib.sha256(base.encode()).hexdigest() if label == "compact" else None,
                      "sizeScreen": "FITS_STATIC_LIMITS_ONLY" if fits else "EXCEEDS_STATIC_LIMITS",
                      "releaseStatus": "TESTNET_NO_GO_MAINNET_NO_GO"}
            print("V4_CONSENT_CONTROLLER_SIZE_EVIDENCE", json.dumps(result, sort_keys=True), flush=True)
    finally:
        GENERATED.unlink(missing_ok=True)
        COMPACT.unlink(missing_ok=True)

if __name__ == "__main__":
    main()
