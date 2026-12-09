#!/usr/bin/env python3
"""Compile-only successor feasibility experiment; never deploy or change canonical pins."""
import hashlib
import json
import os
import pathlib
import re
import subprocess
import tempfile
from successor_runtime_identity import generate as generate_runtime_identity
from successor_prebinding_manifest import capture as capture_manifest, solidity_logs as manifest_logs
from successor_bound_manifest import capture as capture_bound_manifest, solidity_logs as bound_manifest_logs
from successor_ancillary_manifest import capture as capture_ancillary_manifest
from successor_local_receipts import run as run_local_receipts
from successor_construction_compiler_screen import run as run_construction_screen
from successor_governance_specialization_screen import run as run_governance_screen
from successor_split_provenance_experiment import run as run_split_provenance
from successor_combined_governance_experiment import run as run_combined_governance
from successor_optimized_controller_screen import run as run_optimized_controller_screen

ROOT = pathlib.Path(__file__).resolve().parents[1]
BASELINE = ROOT / "src/V4TransferGatedSafeLocal.sol"
BASELINE_ARTIFACT = ROOT / "out/V4TransferGatedSafeLocal.sol/V4TransferGatedSafeLocal.json"
GENERATED = ROOT / "test/V4ConsentControllerSizeExperiment.generated.sol"
NAME = "V4ConsentControllerSizeExperiment"
ARGS = 384
COMPACT = ROOT / "test/V4CompactConsentBase.generated.sol"
EXPERIMENT = ROOT / "test/V4RotationConsentExperiment.t.sol"
BOOTSTRAP = ROOT / "test/V4SuccessorOwnerConsentBootstrap.generated.sol"
BOOTSTRAP_NAME = "V4SuccessorOwnerConsentBootstrapExperiment"
BOOTSTRAP_TEST = ROOT / "test/V4SuccessorOwnerConsentBootstrap.generated.t.sol"
BOOTSTRAP_FIXTURE = ROOT / "scripts/fixtures/V4SuccessorOwnerConsentBootstrap.t.sol.template"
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

def compiler_identity(path, args):
    artifact = json.loads(path.read_text())
    report = sizes(path, args)
    code = artifact["bytecode"]["object"]
    if artifact["bytecode"].get("linkReferences") or artifact["bytecode"].get("immutableReferences"):
        raise ValueError("unresolved creation bytecode")
    report["creationKeccak"] = subprocess.check_output(["cast", "keccak", code], cwd=ROOT, text=True).strip()
    if not re.fullmatch(r"0x[0-9a-f]{64}", report["creationKeccak"]):
        raise ValueError("invalid creation hash")
    metadata = artifact["metadata"]
    if isinstance(metadata, str):
        metadata = json.loads(metadata)
    settings = metadata["settings"]
    if not metadata["compiler"]["version"].startswith("0.8.19+") or settings["evmVersion"] != "london" or settings["optimizer"] != {"enabled": True, "runs": 200}:
        raise ValueError("unexpected successor compiler settings")
    report["compiler"] = metadata["compiler"]["version"]
    report["metadataSha256"] = hashlib.sha256(json.dumps(metadata,sort_keys=True,separators=(",",":")).encode()).hexdigest()
    report["abiSha256"] = hashlib.sha256(json.dumps(artifact["abi"],sort_keys=True,separators=(",",":")).encode()).hexdigest()
    report["runtimeImmutableReferences"] = artifact["deployedBytecode"].get("immutableReferences", {})
    return report

def capture_call_gas(log):
    labels=("ATOMIC_BOOTSTRAP","STAGE_CONSTRUCT","SAFE_BIND")
    fields=("CALL","BYTES","ZERO","NONZERO","LONDON_INTRINSIC")
    rows={label:{} for label in labels}
    for label,field,value in re.findall(r"(?m)^\s*SUCCESSOR_GAS_([A-Z_]+?)_(CALL|BYTES|ZERO|NONZERO|LONDON_INTRINSIC): ([0-9]+)\s*$",log):
        if label not in rows or field in rows[label]:
            raise ValueError("unexpected or duplicate call gas evidence")
        rows[label][field]=int(value)
    for label,row in rows.items():
        if set(row)!=set(fields) or row["CALL"]<=0 or row["BYTES"]<4 or row["ZERO"]+row["NONZERO"]!=row["BYTES"]:
            raise ValueError("incomplete call evidence: "+label)
        if row["LONDON_INTRINSIC"]!=21000+4*row["ZERO"]+16*row["NONZERO"]:
            raise ValueError("invalid historical intrinsic calculation: "+label)
    return {"scope":"nested synthetic London EVM calls; warm state and harness overhead possible",
            "baseNetworkQualification":False,"receiptGasUsed":False,
            "includesDependencyDeployments":False,"includesL1DataFees":False,
            "calls":rows}

def successor_provenance(modular, base):
    # Independent caches and outputs, with the same exact source paths/settings.
    compiled = {}
    def build(path, name, args):
        with tempfile.TemporaryDirectory(prefix="v4-successor-provenance-") as d:
            tmp = pathlib.Path(d)
            subprocess.run(["forge","build",str(path.relative_to(ROOT)),"--optimizer-runs","200",
                            "--out",str(tmp/"out"),"--cache-path",str(tmp/"cache")],cwd=ROOT,check=True)
            artifact_path = tmp/"out"/path.name/(name+".json")
            compiled[name] = json.loads(artifact_path.read_text())
            return compiler_identity(artifact_path,args)
    a = build(GENERATED, NAME, ARGS+32)
    b = build(GENERATED, NAME, ARGS+32)
    if a != b or a["creationSha256"] != "98aed865a61286ffd4c96bc683bdc719b50b87e454de2d786516b4e7f51aeb9b":
        raise ValueError("successor controller reproducibility or reviewed creation identity mismatch")
    if min(a["runtimeHeadroom"],a["initcodeHeadroom"]) < 0:
        raise ValueError("successor controller exceeds static limits")
    src = (ROOT/"src/V4OwnerConsentBootstrapLocal.sol").read_text()
    src = replace_once(src,'import {V4TransferGatedSafeLocal} from "./V4TransferGatedSafeLocal.sol";',
                          'import {V4ConsentControllerSizeExperiment} from "./V4ConsentControllerSizeExperiment.generated.sol";')
    src = re.sub(r'from "\./(?!V4ConsentControllerSizeExperiment\.generated\.sol)([^"]+)"',r'from "../src/\1"',src)
    src = src.replace("V4TransferGatedSafeLocal","V4ConsentControllerSizeExperiment")
    src = replace_once(src,"contract V4OwnerConsentBootstrapLocal {","contract "+BOOTSTRAP_NAME+" {")
    src = replace_once(src,"GUARD_CREATION_BYTES = 48152;","GUARD_CREATION_BYTES = "+str(a["creationBytes"])+";")
    src = replace_once(src,"GUARD_ARGS_BYTES = 384;","GUARD_ARGS_BYTES = 416;")
    src = replace_once(src,"0xea268c800e2aab784bbe37f2a6d87b9735b2d1c817b6630a52f1a0ff04ead9c9",a["creationKeccak"])
    src = replace_once(src,"bytes32[4] context;}","bytes32[4] context;address prebuiltEpochVerifier;}")
    src = replace_once(src,"a.source!=address(voteSource)||","a.prebuiltEpochVerifier.codehash!="+VERIFIER_PIN+"||a.source!=address(voteSource)||")
    src = replace_once(src,"address(control.token())!=address(0))","address(control.token())!=address(0)||control.epochVerifierHash()!="+VERIFIER_PIN+"||address(control.epochVerifier()).codehash!="+VERIFIER_PIN+")")
    for domain in ("BOOTSTRAP_ELECTORATE","OWNER_CONSENT_SAFE_BOOTSTRAP","UNANIMOUS_BOOTSTRAP_CONSENT","OWNER_CONSENT_SAFE_RECORD"):
        src = replace_once(src,"CLIMB_V4_LOCAL_"+domain+"_V1","CLIMB_V4_LOCAL_SUCCESSOR_"+domain+"_V1")
    BOOTSTRAP.write_text(src)
    # Constructor has dynamic electorate args: report creation/runtime separately.
    # No deployability claim for arbitrary constructor argument lengths.
    first = build(BOOTSTRAP, BOOTSTRAP_NAME, 0)
    second = build(BOOTSTRAP, BOOTSTRAP_NAME, 0)
    if first != second or min(first["runtimeHeadroom"],first["initcodeHeadroom"]) < 0:
        raise ValueError("successor bootstrap reproducibility or size failure")
    # (bytes32,address[],uint256[],uint256,uint256) ABI uses five head words,
    # two length words and two 64-element arrays at maximum supported electorate.
    max_args = (5+2+2*64)*32
    if first["creationBytes"]+max_args > 49152:
        raise ValueError("successor bootstrap worst-case constructor size")
    if first["creationKeccak"] != "0xf8bad64b1a27d19d934f6b5a2a541cdfabb9dd6ea17a85b0c6770e1050a1d77d":
        raise ValueError("reviewed successor bootstrap creation identity mismatch")
    runtime_helpers, runtime_map = generate_runtime_identity(compiled[NAME],compiled[BOOTSTRAP_NAME],ROOT/"out")
    fixture = replace_once(BOOTSTRAP_FIXTURE.read_text(),"    // RUNTIME_IDENTITY_HELPERS",runtime_helpers)
    fixture = replace_once(fixture,"        // MANIFEST_LOG_FIELDS",manifest_logs())
    fixture = replace_once(fixture,"        // BOUND_MANIFEST_LOG_FIELDS",bound_manifest_logs())
    BOOTSTRAP_TEST.write_text(fixture)
    with tempfile.TemporaryDirectory(prefix="v4-successor-bootstrap-tests-") as d:
        tmp = pathlib.Path(d)
        result = subprocess.run(["forge","test","--match-contract","^V4SuccessorOwnerConsentBootstrapExperimentTest$",
            "--optimizer-runs","200","--out",str(tmp/"out"),"--cache-path",str(tmp/"cache"),"-vvv"],
            cwd=ROOT,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        print(result.stdout,flush=True)
        if result.returncode or not re.search(r"20 tests passed, 0 failed, 0 skipped",result.stdout):
            raise RuntimeError("successor atomic bootstrap suite failed")
        # Prove the test actually used the identical compiler artifacts.
        for path,name,args,expected in [(GENERATED,NAME,ARGS+32,a),(BOOTSTRAP,BOOTSTRAP_NAME,0,first)]:
            actual = compiler_identity(tmp/"out"/path.name/(name+".json"),args)
            # AST ids in immutable references may vary when compiling additional tests.
            for field in ("creationKeccak","creationSha256","runtimeTemplateSha256","metadataSha256","abiSha256","creationBytes","runtimeBytes"):
                if actual[field] != expected[field]:
                    raise ValueError("test compiler identity mismatch: "+name+" "+field)
        # Execute real separate transactions only on an owned loopback Anvil.
        # The isolated test build still exists here; use its exact artifacts.
        checkout = subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
        receipt_dir = pathlib.Path(os.environ["RUNNER_TEMP"])/"v4-successor-experiment" if os.environ.get("RUNNER_TEMP") else tmp/"receipts"
        receipt_report = run_local_receipts(tmp/"out",runtime_map,checkout,receipt_dir)
        construction_screen = run_construction_screen(ROOT,receipt_report,receipt_dir)
        governance_screen = run_governance_screen(ROOT,construction_screen)
        split_provenance = run_split_provenance(ROOT,tmp/"out",runtime_map,receipt_report,receipt_dir)
        combined_dir = receipt_dir.parent/"v4-combined-governance-experiment"
        combined_governance = run_combined_governance(ROOT,tmp/"out",runtime_map,receipt_report,combined_dir)
        run_optimized_controller_screen(ROOT,modular,combined_dir)
        (receipt_dir/"combined-governance-receipts.json").write_bytes((combined_dir/"combined-governance-receipts.json").read_bytes())
    checkout = subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
    expected_manifest, observed_manifest, manifest_report = capture_manifest(result.stdout,checkout)
    print("V4_SUCCESSOR_PREBINDING_MANIFEST_EVIDENCE",json.dumps(manifest_report,sort_keys=True),flush=True)
    expected_bound, observed_bound, bound_report = capture_bound_manifest(result.stdout,checkout)
    print("V4_SUCCESSOR_BOUND_MANIFEST_EVIDENCE",json.dumps(bound_report,sort_keys=True),flush=True)
    expected_ancillary, observed_ancillary, ancillary_report = capture_ancillary_manifest(result.stdout,checkout,expected_bound)
    for key in ("wallet","controller","controllerRuntime","orderedOwnersHash","bootstrapRecord"):
        if expected_manifest["fields"][key]!=expected_bound["fields"][key]:
            raise ValueError("prebinding/bound identity mismatch: "+key)
    print("V4_SUCCESSOR_ANCILLARY_MANIFEST_EVIDENCE",json.dumps(ancillary_report,sort_keys=True),flush=True)
    call_gas = capture_call_gas(result.stdout)
    print("V4_SUCCESSOR_LOCAL_CALL_GAS_EVIDENCE",json.dumps(call_gas,sort_keys=True),flush=True)
    report = {"schema":"climb-v4-local-successor-provenance-experiment-v1",
              "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
              "checkout":subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip(),
              "controller":a,"bootstrap":first,"bootstrapMaxConstructorArgs":max_args,
              "bootstrapMaxInitcodeBytes":first["creationBytes"]+max_args,
              "verifierRuntimeKeccak":VERIFIER_PIN,
              "sourceSha256":{"controller":hashlib.sha256(modular.encode()).hexdigest(),
                              "base":hashlib.sha256(base.encode()).hexdigest(),
                              "bootstrap":hashlib.sha256(src.encode()).hexdigest()},
              "scope":"two isolated compiler builds and twenty synthetic local bootstrap, composition, runtime identity, manifest and gas evidence tests; no production authorization",
              "bootstrapTestsPassed":20,
              "localCallGas":call_gas,
              "isolatedBootstrapReceipts":receipt_report,
              "constructionCompilerScreen":construction_screen,
              "governanceSpecializationScreen":governance_screen,
              "splitProvenanceExperiment":split_provenance,
              "combinedGovernanceExperiment":combined_governance,
              "boundManifest":bound_report,
              "ancillaryManifest":ancillary_report,
              "prebindingManifest":manifest_report,
              "runtimeIdentityMap":runtime_map}
    print("V4_SUCCESSOR_PROVENANCE_EVIDENCE",json.dumps(report,sort_keys=True),flush=True)
    if os.environ.get("RUNNER_TEMP"):
        directory = pathlib.Path(os.environ["RUNNER_TEMP"])/"v4-successor-experiment"
        directory.mkdir(exist_ok=True)
        (directory/"provenance.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
        (directory/BOOTSTRAP.name).write_text(src)
        (directory/GENERATED.name).write_text(modular)
        (directory/COMPACT.name).write_text(base)
        (directory/BOOTSTRAP_TEST.name).write_text(BOOTSTRAP_TEST.read_text())
        (directory/"bootstrap-tests.log").write_text(result.stdout)
        for label,manifest in (("expected",expected_manifest),("observed",observed_manifest)):
            (directory/("prebinding-"+label+".json")).write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
        (directory/"prebinding-verification.json").write_text(json.dumps(manifest_report,sort_keys=True,indent=2)+"\n")
        for label,manifest in (("expected",expected_bound),("observed",observed_bound)):
            (directory/("bound-"+label+".json")).write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
        (directory/"bound-verification.json").write_text(json.dumps(bound_report,sort_keys=True,indent=2)+"\n")
        for label,manifest in (("expected",expected_ancillary),("observed",observed_ancillary)):
            (directory/("ancillary-"+label+".json")).write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
        (directory/"ancillary-verification.json").write_text(json.dumps(ancillary_report,sort_keys=True,indent=2)+"\n")

def main():
    if GENERATED.exists() or COMPACT.exists() or MODULAR_TEST.exists() or BOOTSTRAP.exists() or BOOTSTRAP_TEST.exists():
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
        successor_provenance(modular, base)
    finally:
        GENERATED.unlink(missing_ok=True)
        COMPACT.unlink(missing_ok=True)
        MODULAR_TEST.unlink(missing_ok=True)
        BOOTSTRAP.unlink(missing_ok=True)
        BOOTSTRAP_TEST.unlink(missing_ok=True)

if __name__ == "__main__":
    main()
