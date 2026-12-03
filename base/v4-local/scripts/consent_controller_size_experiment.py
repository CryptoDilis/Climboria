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
MODULAR_TEST = ROOT / "test/V4ModularConsentConstructor.generated.t.sol"
MODULAR_FIXTURE = ROOT / "scripts/fixtures/V4ModularConsentConstructor.t.sol.template"
VERIFIER_PIN = "0x595c141337215bc8aba077ffc1d904e91269a927f9d160022ef951f48064cc97"

def replace_once(s, old, new):
    if s.count(old) != 1:
        raise ValueError("unexpected source divergence: " + old)
    return s.replace(old, new, 1)

def sizes(path, args=ARGS):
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
            "initcodeBytesWithArgs": creation + args,
            "creationSha256": creation_hash, "runtimeTemplateSha256": runtime_hash,
            "runtimeHeadroom": 24576-runtime, "initcodeHeadroom": 49152-creation-args}

def main():
    if GENERATED.exists() or COMPACT.exists() or MODULAR_TEST.exists():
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
    # The witness verifier is stateless and has no immutable references.
    # Capture its exact canonical compiled runtime, not a caller-selected hash.
    verifier_artifact = ROOT / "out/V4BurnAwareEpochWitnessVerifierLocal.sol/V4BurnAwareEpochWitnessVerifierLocal.json"
    part = json.loads(verifier_artifact.read_text())["deployedBytecode"]
    if part.get("immutableReferences") or part.get("linkReferences"):
        raise ValueError("verifier runtime is not a stateless exact template")
    code = part["object"]
    if not re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+", code):
        raise ValueError("invalid verifier runtime")
    verifier_hash = subprocess.check_output(["cast", "keccak", code], cwd=ROOT, text=True).strip()
    if not re.fullmatch(r"0x[0-9a-f]{64}", verifier_hash):
        raise ValueError("invalid verifier hash")
    if verifier_hash != VERIFIER_PIN:
        raise ValueError("exact canonical verifier runtime pin mismatch")
    modular = replace_once(compact, "bytes32[4] memory context) CompactConsentBase(w,implementation)",
                           "bytes32[4] memory context,address prebuiltEpochVerifier) CompactConsentBase(w,implementation)")
    modular = replace_once(modular,
        "V4BurnAwareEpochWitnessVerifierLocal e=new V4BurnAwareEpochWitnessVerifierLocal();",
        "if(prebuiltEpochVerifier.codehash!=" + verifier_hash + ")revert InvalidConfig();\n"
        "        V4BurnAwareEpochWitnessVerifierLocal e=V4BurnAwareEpochWitnessVerifierLocal(prebuiltEpochVerifier);")
    variants = [("original", 200, text, ARGS), ("compact", 200, compact, ARGS),
                ("compact", 1, compact, ARGS), ("compact-prebuilt-verifier", 200, modular, ARGS+32)]
    try:
        # Run the original rotation suite against the exact compact guard source.
        # The test digest is independently assembled, since the guard's digest is private.
        fixture = EXPERIMENT.read_text().split("interface VmConsentExperiment {", 1)[1]
        fixture = ("interface VmConsentExperiment {" + fixture).replace("RotationConsentExperiment", "CompactConsentBase")
        fixture = replace_once(fixture, "contract V4CompactConsentBaseTest", "contract V4CompactConsentBaseTest")
        # Keep digest assembly outside proof's nested encodePacked/sign expression.
        # This avoids Solidity 0.8.19's legacy-codegen stack limit without changing
        # compiler settings, signed fields, or any guard checks.
        fixture = replace_once(fixture, "guard.consentDigest(keccak256(p),nonce,from,until)",
                               "fixtureConsentDigest(keccak256(p),nonce,from,until)")
        fixture = replace_once(fixture,
            "    function proof(uint256 nonce,uint256 key) private returns(bytes memory){",
            """    function fixtureConsentDigest(bytes32 p,uint256 nonce,uint256 from,uint256 until) private view returns(bytes32){
        bytes32 d=keccak256(abi.encode("CLIMB_V4_ROTATION_CONSENT_EXPERIMENT_V1",
            block.chainid,address(guard),address(wallet),guard.epoch(),p,nonce,from,until));
        return ECDSA.toEthSignedMessageHash(d);
    }
    function proof(uint256 nonce,uint256 key) private returns(bytes memory){""")
        fixture = replace_once(fixture,
            "        return abi.encodePacked(p,from,until,sign(key,fixtureConsentDigest(keccak256(p),nonce,from,until)));",
            """        bytes32 d=fixtureConsentDigest(keccak256(p),nonce,from,until);
        bytes memory signature=sign(key,d);
        return abi.encodePacked(p,from,until,signature);""")
        COMPACT.write_text(base + fixture)
        with tempfile.TemporaryDirectory(prefix="v4-compact-tests-") as d:
            tmp = pathlib.Path(d)
            result = subprocess.run(["forge", "test", "--match-contract", "V4CompactConsentBaseTest",
                "--out", str(tmp/"out"), "--cache-path", str(tmp/"cache"), "-vv"],
                cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            print(result.stdout, flush=True)
            if result.returncode or not re.search(r"7 tests passed, 0 failed, 0 skipped", result.stdout):
                raise RuntimeError("compact rotation equivalence suite failed")
        COMPACT.write_text(base)
        for label, runs, source, args in variants:
            with tempfile.TemporaryDirectory(prefix="v4-consent-size-") as d:
                tmp = pathlib.Path(d)
                GENERATED.write_text(source)
                subprocess.run(["forge", "build", str(GENERATED.relative_to(ROOT)),
                                "--optimizer-runs", str(runs),
                                "--out", str(tmp/"out"), "--cache-path", str(tmp/"cache")],
                               cwd=ROOT, check=True)
                candidate = sizes(tmp/"out"/GENERATED.name/(NAME+".json"), args)
            fits = candidate["runtimeHeadroom"] >= 0 and candidate["initcodeHeadroom"] >= 0
            result = {"scope": "compile-only local successor; no deployment or authorization",
                      "checkout": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
                      "variant": label, "optimizerRuns": runs,
                      "baseline": baseline, "candidate": candidate,
                      "generatedSourceSha256": hashlib.sha256(source.encode()).hexdigest(),
                      "compactBaseSha256": hashlib.sha256(base.encode()).hexdigest() if label.startswith("compact") else None,
                      "prebuiltVerifierRuntimeKeccak": verifier_hash if label == "compact-prebuilt-verifier" else None,
                      "sizeScreen": "FITS_STATIC_LIMITS_ONLY" if fits else "EXCEEDS_STATIC_LIMITS",
                      "releaseStatus": "TESTNET_NO_GO_MAINNET_NO_GO"}
            print("V4_CONSENT_CONTROLLER_SIZE_EVIDENCE", json.dumps(result, sort_keys=True), flush=True)
        # Keep the same exact modular source, optimizer 200 and isolated output.
        # Deploy only inside Forge's local synthetic chain; no RPC or broadcast.
        GENERATED.write_text(modular)
        MODULAR_TEST.write_text(MODULAR_FIXTURE.read_text())
        with tempfile.TemporaryDirectory(prefix="v4-modular-tests-") as d:
            tmp = pathlib.Path(d)
            result = subprocess.run(["forge", "test", "--match-contract", "V4ModularConsentConstructorTest",
                "--optimizer-runs", "200", "--out", str(tmp/"out"), "--cache-path", str(tmp/"cache"), "-vv"],
                cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            print(result.stdout, flush=True)
            if result.returncode or not re.search(r"6 tests passed, 0 failed, 0 skipped", result.stdout):
                raise RuntimeError("modular controller constructor, role and settlement suite failed")
    finally:
        GENERATED.unlink(missing_ok=True)
        COMPACT.unlink(missing_ok=True)
        MODULAR_TEST.unlink(missing_ok=True)

if __name__ == "__main__":
    main()
