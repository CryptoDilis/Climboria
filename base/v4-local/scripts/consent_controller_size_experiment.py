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
    if GENERATED.exists():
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
    # Exact copied controller logic and role hooks; only base substitution and import paths change.
    # The generated contract is never instantiated. Size results do not prove ABI or policy equivalence.
    with tempfile.TemporaryDirectory(prefix="v4-consent-size-") as d:
        tmp = pathlib.Path(d)
        try:
            GENERATED.write_text(text)
            subprocess.run(["forge", "build", str(GENERATED.relative_to(ROOT)),
                            "--out", str(tmp/"out"), "--cache-path", str(tmp/"cache")],
                           cwd=ROOT, check=True)
            candidate = sizes(tmp/"out"/GENERATED.name/(NAME+".json"))
        finally:
            GENERATED.unlink(missing_ok=True)
    fits = candidate["runtimeHeadroom"] >= 0 and candidate["initcodeHeadroom"] >= 0
    result = {"scope": "compile-only local successor; no deployment or authorization",
              "checkout": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
              "baseline": baseline, "candidate": candidate,
              "generatedSourceSha256": hashlib.sha256(text.encode()).hexdigest(),
              "sizeScreen": "FITS_STATIC_LIMITS_ONLY" if fits else "EXCEEDS_STATIC_LIMITS",
              "releaseStatus": "TESTNET_NO_GO_MAINNET_NO_GO"}
    print("V4_CONSENT_CONTROLLER_SIZE_EVIDENCE", json.dumps(result, sort_keys=True))

if __name__ == "__main__":
    main()
