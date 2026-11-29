#!/usr/bin/env python3
"""Reproducible local compiler pin candidates. Never installs or approves trust pins."""
import hashlib
import json
import pathlib
import re
import subprocess
import sys

FACTORIES = ("V4ModularStakeFactoryLocal", "V4ModularDistributionFactoryLocal",
             "V4ModularGovernanceFactoryLocal", "V4ModularLegacyFactoryLocal")
SOURCE = "V4ModularFactoriesLocal.sol:"
RELEASE = "TESTNET_NO_GO_MAINNET_NO_GO"
PINS = {"openzeppelin-contracts": "dc44c9f1a4c3b10af99492eed84f83ed244203f6",
        "safe-contracts": "bf943f80fec5ac647159d26161446ac5d716a294"}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def hashword(value, prefix=""):
    return isinstance(value, str) and re.fullmatch(prefix+r"[0-9a-f]{64}", value) is not None and value != prefix+"0"*64


def factory_runtime_hash(part):
    code = part["object"]
    require(isinstance(code, str) and re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+", code) is not None, "invalid bytecode")
    require(not part.get("linkReferences") and not part.get("immutableReferences"), "linked or immutable runtime")
    require(0 < (len(code)-2)//2 <= 24576, "runtime size")
    # Ethereum Keccak, not NIST SHA3. The empty-input known-answer test runs in CI.
    out = subprocess.check_output(["cast", "keccak", code], text=True, timeout=10).strip()
    require(hashword(out, "0x"), "invalid Keccak output")
    return out


def candidate(a, b, expected_commit):
    require(isinstance(expected_commit, str) and re.fullmatch(r"[0-9a-f]{40}", expected_commit) is not None, "commit format")
    require(a == b, "compiler evidence mismatch")
    require(a["schema"] == "climb-v4-local-artifacts-v1" and a["releaseStatus"] == RELEASE, "schema or release")
    require(a["commit"] == expected_commit and a["dependencies"] == PINS, "commit or dependency mismatch")
    require(hashword(a["foundryConfigSha256"]) and isinstance(a["foundry"], str) and "1.5.0" in a["foundry"], "build configuration")
    rows = []
    for index, name in enumerate(FACTORIES):
        entry = a["contracts"][SOURCE+name]
        runtime = entry["runtimeTemplate"]
        require(entry["compiler"].startswith("0.8.19+") and entry["settings"]["evmVersion"] == "london" and
                entry["settings"]["optimizer"] == {"enabled": True, "runs": 200}, "compiler settings")
        require(type(runtime["bytes"]) is int and 0 < runtime["bytes"] <= 24576, "runtime size")
        require(runtime["linkReferences"] == {} and runtime["immutableReferences"] == {}, "unresolved runtime")
        require(hashword(runtime["sha256"]) and hashword(runtime["keccak256"], "0x") and hashword(entry["metadataSha256"]), "missing or malformed digest")
        rows.append({"index": index, "name": name, "runtimeKeccak256": runtime["keccak256"],
                     "runtimeSha256": runtime["sha256"], "runtimeBytes": runtime["bytes"],
                     "metadataSha256": entry["metadataSha256"]})
    require(len({r["runtimeKeccak256"] for r in rows}) == len(FACTORIES), "duplicate factory hashes")
    return {"schema": "climb-v4-factory-pin-candidate-v1", "status": "LOCAL_REPRODUCIBLE_EVIDENCE_ONLY_NO_GO",
            "authorization": False, "commit": expected_commit, "compilerEvidenceSha256": sha(canonical(a)),
            "factories": rows}


def load(path):
    def pairs(items):
        result = {}
        for k, v in items:
            require(k not in result, "duplicate JSON key")
            result[k] = v
        return result
    raw = pathlib.Path(path).read_bytes()
    require(len(raw) <= 16*1024*1024, "evidence size")
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=lambda _: (_ for _ in ()).throw(ValueError("nonfinite")))


def verify_compiled_pins(result, source):
    # Compare fresh compiler evidence to the exact literal table used by the constructor.
    matches = re.findall(r"if\(i==([0-9]+)\)return (0x[0-9a-f]{64});", source)
    require(len(matches) == len(FACTORIES), "fixed pin table cardinality")
    require(matches == [(str(row["index"]), row["runtimeKeccak256"]) for row in result["factories"]],
            "fixed constructor factory pin mismatch")


def main(argv):
    if len(argv) != 5:
        raise SystemExit("usage: factory_pin_evidence.py BUILD_A BUILD_B EXACT_COMMIT OUTPUT")
    a, b = load(argv[1]), load(argv[2])
    # Compare original bytes as well as parsed data, as the CI's cmp does.
    require(pathlib.Path(argv[1]).read_bytes() == pathlib.Path(argv[2]).read_bytes(), "build bytes mismatch")
    result = candidate(a, b, argv[3])
    verify_compiled_pins(result, (pathlib.Path(__file__).resolve().parents[1] / "src/V4ModularGenesisLocal.sol").read_text())
    with pathlib.Path(argv[4]).open("xb") as output:
        output.write(canonical(result)+b"\n")
    for row in result["factories"]:
        print("FACTORY_PIN_CANDIDATE", row["index"], row["name"], row["runtimeKeccak256"])


if __name__ == "__main__":
    main(sys.argv)
