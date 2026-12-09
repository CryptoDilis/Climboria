"""Compile-only optimized successor controller with exact alternate verifier and unanimous consent."""
import hashlib
import json
import pathlib
import subprocess
import tempfile
from successor_compact_bootstrap_execution import run as execute_compact_bootstrap

NAME="V4OptimizedGenesisControllerExperiment"
VERIFIER="V4CombinedConsentBindingVerifierExperiment"
ARGS=448
COMPACT_NAME="V4CompactOptimizedGenesisControllerExperiment"
COMPACT_VERIFIER="V4CombinedCompactConsentVerifierExperiment"

def once(source,old,new):
    if source.count(old)!=1:
        raise ValueError("optimized controller source divergence: "+old)
    return source.replace(old,new,1)

def compile_artifact(root,path,name,tmp,runs=200):
    subprocess.run(["forge","build",str(path.relative_to(root)),"--optimizer-runs",str(runs),
        "--out",str(tmp/"out"),"--cache-path",str(tmp/"cache")],cwd=root,check=True)
    return json.loads((tmp/"out"/path.name/(name+".json")).read_text())

def measure(a,args):
    creation=bytes.fromhex(a["bytecode"]["object"][2:])
    runtime=bytes.fromhex(a["deployedBytecode"]["object"][2:])
    if not creation or not runtime or a["bytecode"].get("linkReferences") or a["deployedBytecode"].get("linkReferences"):
        raise ValueError("invalid compiler identity")
    return {"creationBytes":len(creation),"runtimeBytes":len(runtime),"constructorArgsBytes":args,
        "initcodeBytesWithArgs":len(creation)+args,"runtimeHeadroom":24576-len(runtime),
        "initcodeHeadroom":49152-len(creation)-args,
        "creationSha256":hashlib.sha256(creation).hexdigest(),
        "runtimeTemplateSha256":hashlib.sha256(runtime).hexdigest()}

def abi_surface(value):
    if isinstance(value,dict):
        return {k:abi_surface(v) for k,v in value.items() if k!="internalType"}
    if isinstance(value,list):
        return [abi_surface(v) for v in value]
    return value

def compact_bootstrap_screen(root,controller_path,profile,pin,verifier_artifact,tmp,directory):
    """Compile an exact-profile bootstrap only when controller and verifier fit."""
    name="V4CompactOptimizedBootstrapExperiment"
    path=root/"test"/(name+".generated.sol")
    if path.exists():
        raise ValueError("refuse to overwrite generated bootstrap")
    try:
        runs=profile["optimizerRuns"]
        controller=compile_artifact(root,controller_path,COMPACT_NAME,tmp/"bootstrap-controller-reference",runs)
        if measure(controller,ARGS)!=profile["controller"]:
            raise ValueError("bootstrap controller reference mismatch")
        guard_hash=subprocess.check_output(["cast","keccak",controller["bytecode"]["object"]],cwd=root,text=True).strip()
        epoch_pin="0x595c141337215bc8aba077ffc1d904e91269a927f9d160022ef951f48064cc97"
        source=(root/"src/V4OwnerConsentBootstrapLocal.sol").read_text()
        source=once(source,'import {V4TransferGatedSafeLocal} from "./V4TransferGatedSafeLocal.sol";',
            'import {'+COMPACT_NAME+'} from "./'+controller_path.name+'";')
        source=once(source,'from "./V4LocalEpochGuard.sol"','from "../src/V4LocalEpochGuard.sol"')
        source=once(source,'from "./V4DaoAuthorizationLocal.sol"','from "../src/V4DaoAuthorizationLocal.sol"')
        source=source.replace("V4TransferGatedSafeLocal",COMPACT_NAME)
        source=once(source,"contract V4OwnerConsentBootstrapLocal {","contract "+name+" {")
        source=once(source,"GUARD_CREATION_BYTES = 48152;","GUARD_CREATION_BYTES = "+str(profile["controller"]["creationBytes"])+";")
        source=once(source,"GUARD_ARGS_BYTES = 384;","GUARD_ARGS_BYTES = "+str(ARGS)+";")
        source=once(source,"0xea268c800e2aab784bbe37f2a6d87b9735b2d1c817b6630a52f1a0ff04ead9c9",guard_hash)
        source=once(source,"bytes32[4] context;}","bytes32[4] context;address prebuiltEpochVerifier;address prebuiltStageVerifier;}")
        source=once(source,"a.source!=address(voteSource)||",
            "a.prebuiltEpochVerifier.codehash!="+epoch_pin+"||a.prebuiltStageVerifier.codehash!="+pin+"||a.source!=address(voteSource)||")
        source=once(source,"address(control.token())!=address(0))",
            "address(control.token())!=address(0)||control.epochVerifierHash()!="+epoch_pin+
            "||address(control.epochVerifier()).codehash!="+epoch_pin+
            "||control.stageVerifierHash()!="+pin+"||address(control.stageVerifier()).codehash!="+pin+")")
        for domain in ("BOOTSTRAP_ELECTORATE","OWNER_CONSENT_SAFE_BOOTSTRAP","UNANIMOUS_BOOTSTRAP_CONSENT","OWNER_CONSENT_SAFE_RECORD"):
            source=once(source,"CLIMB_V4_LOCAL_"+domain+"_V1","CLIMB_V4_LOCAL_COMPACT_OPTIMIZED_"+domain+"_V1")
        path.write_text(source)
        a=compile_artifact(root,path,name,tmp/"compact-bootstrap-a")
        b=compile_artifact(root,path,name,tmp/"compact-bootstrap-b")
        max_args=(5+2+2*64)*32
        m=measure(a,max_args)
        if m!=measure(b,max_args) or a["abi"]!=b["abi"]:
            raise ValueError("compact bootstrap reproducibility mismatch")
        report={"schema":"climb-v4-local-compact-optimized-bootstrap-screen-v1",
            "scope":"COMPILE_ONLY_NO_BOOTSTRAP_OR_BINDING","authorization":False,
            "controllerOptimizerRuns":runs,"bootstrapOptimizerRuns":200,
            "guardCreationKeccak":guard_hash,"guardCreationBytes":profile["controller"]["creationBytes"],
            "guardArgsBytes":ARGS,"epochVerifierRuntimeKeccak":epoch_pin,"stageVerifierRuntimeKeccak":pin,
            "bootstrap":m,"maxConstructorArgsBytes":max_args,
            "sizeScreen":"FITS_STATIC_LIMITS_ONLY" if min(m["runtimeHeadroom"],m["initcodeHeadroom"])>=0 else "EXCEEDS_STATIC_LIMITS",
            "generatedSourceSha256":hashlib.sha256(source.encode()).hexdigest(),
            "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO"}
        if report["sizeScreen"]=="FITS_STATIC_LIMITS_ONLY":
            report["localExecution"]=execute_compact_bootstrap(root,controller,a,verifier_artifact,directory)
        else:
            report["localExecution"]={"status":"BLOCKED_BOOTSTRAP_SIZE","authorization":False}
        (directory/"compact-optimized-bootstrap-screen.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
        (directory/path.name).write_text(source)
        print("V4_COMPACT_OPTIMIZED_BOOTSTRAP_SCREEN",json.dumps(report,sort_keys=True),flush=True)
        return report
    finally:
        path.unlink(missing_ok=True)

def compact_screen(root,source,original_pin,original_abi,tmp,directory):
    path=root/"test"/(COMPACT_NAME+".generated.sol")
    verifier_path=root/"test"/(COMPACT_VERIFIER+".sol")
    if path.exists():
        raise ValueError("refuse to overwrite compact generated source")
    try:
        a=compile_artifact(root,verifier_path,COMPACT_VERIFIER,tmp/"compact-verifier-a")
        b=compile_artifact(root,verifier_path,COMPACT_VERIFIER,tmp/"compact-verifier-b")
        v=measure(a,0)
        part=a["deployedBytecode"]
        if part.get("immutableReferences") or v!=measure(b,0) or part!=b["deployedBytecode"] or a["abi"]!=b["abi"]:
            raise ValueError("compact verifier is not reproducible fixed runtime")
        pin=subprocess.check_output(["cast","keccak",part["object"]],cwd=root,text=True).strip()
        if pin==original_pin:
            raise ValueError("compact verifier identity must differ")
        compact=once(source,"contract "+NAME+" is CompactConsentBase","contract "+COMPACT_NAME+" is CompactConsentBase")
        compact=compact.replace(VERIFIER,COMPACT_VERIFIER)
        compact=once(compact,original_pin,pin)
        compact=once(compact,"        stageVerifier.verifyConsent(x,packed);\n","")
        compact=once(compact,"_validateStage(x.stage,x.plan,x.record,m)","stageVerifier.verifyConsentAndStage(x,packed)")
        # No other path may perform genesis binding; retain the original verifier
        # runtime check before calling the combined read-only admission routine.
        if compact.count("stageVerifier.verifyConsentAndStage(x,packed)")!=1:
            raise ValueError("unexpected compact binding path")
        path.write_text(compact)
        profiles=[]
        for runs in (1,50,100,200):
            first=compile_artifact(root,path,COMPACT_NAME,tmp/f"compact-controller-{runs}-a",runs)
            second=compile_artifact(root,path,COMPACT_NAME,tmp/f"compact-controller-{runs}-b",runs)
            m=measure(first,ARGS)
            if m!=measure(second,ARGS) or first["abi"]!=second["abi"] or abi_surface(first["abi"])!=abi_surface(original_abi):
                raise ValueError("compact optimizer reproduction/ABI surface mismatch")
            fits=min(m["runtimeHeadroom"],m["initcodeHeadroom"],v["runtimeHeadroom"],v["initcodeHeadroom"])>=0
            profiles.append({"optimizerRuns":runs,"controller":m,
                "sizeScreen":"FITS_STATIC_LIMITS_ONLY" if fits else "EXCEEDS_STATIC_LIMITS",
                "authorization":False,"behavioralEquivalenceVerified":False})
        eligible=[p for p in profiles if p["sizeScreen"]=="FITS_STATIC_LIMITS_ONLY"]
        report={"schema":"climb-v4-local-compact-optimized-controller-screen-v1",
            "scope":"COMPILE_ONLY_NO_BINDING_OR_DEPLOYMENT","authorization":False,
            "checkout":subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip(),
            "verifierOptimizerRuns":200,"verifierRuntimeKeccak":pin,"verifier":v,
            "originalVerifierRuntimeKeccak":original_pin,"controllerOptimizerProfiles":profiles,
            "preferredStaticScreenRuns":max(eligible,key=lambda p:p["optimizerRuns"])["optimizerRuns"] if eligible else None,
            "generatedSourceSha256":hashlib.sha256(compact.encode()).hexdigest(),
            "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO"}
        report["bootstrapScreen"]=compact_bootstrap_screen(root,path,max(eligible,key=lambda p:p["optimizerRuns"]),pin,a,tmp,directory) if eligible else {"status":"BLOCKED_NO_FITTING_CONTROLLER","authorization":False}
        (directory/"compact-optimized-controller-screen.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
        (directory/path.name).write_text(compact)
        print("V4_COMPACT_OPTIMIZED_GENESIS_CONTROLLER_SCREEN",json.dumps(report,sort_keys=True),flush=True)
        return report
    finally:
        path.unlink(missing_ok=True)

def run(root,modular,directory):
    directory.mkdir(parents=True,exist_ok=True)
    path=root/"test"/(NAME+".generated.sol")
    verifier_path=root/"test"/(VERIFIER+".sol")
    if path.exists():
        raise ValueError("refuse to overwrite optimized generated source")
    try:
        with tempfile.TemporaryDirectory(prefix="v4-optimized-controller-") as d:
            tmp=pathlib.Path(d)
            verifier=compile_artifact(root,verifier_path,VERIFIER,tmp/"verifier-a")
            repeat=compile_artifact(root,verifier_path,VERIFIER,tmp/"verifier-b")
            v=measure(verifier,0)
            part=verifier["deployedBytecode"]
            if part.get("immutableReferences") or v!=measure(repeat,0) or part!=repeat["deployedBytecode"]:
                raise ValueError("alternate verifier is not reproducible fixed runtime")
            pin=subprocess.check_output(["cast","keccak",part["object"]],cwd=root,text=True).strip()
            source=once(modular,"contract V4ConsentControllerSizeExperiment is CompactConsentBase",
                "contract "+NAME+" is CompactConsentBase")
            source=once(source,'import {V4TransferGatedModularBindingVerifierLocal} from "../src/V4TransferGatedModularBindingVerifierLocal.sol";',
                'import {'+VERIFIER+'} from "./'+VERIFIER+'.sol";')
            source=source.replace("V4TransferGatedModularBindingVerifierLocal",VERIFIER)
            source=source.replace(VERIFIER+".Roles","V4CombinedSuccessorBindingVerifierExperiment.Roles")
            source=once(source,'import {'+VERIFIER+'} from "./'+VERIFIER+'.sol";',
                'import {'+VERIFIER+'} from "./'+VERIFIER+'.sol";\nimport {V4CombinedSuccessorBindingVerifierExperiment} from "./V4CombinedSuccessorBindingVerifierExperiment.sol";')
            source=once(source,"address prebuiltEpochVerifier) CompactConsentBase(w,implementation)",
                "address prebuiltEpochVerifier,address prebuiltStageVerifier) CompactConsentBase(w,implementation)")
            source=once(source,VERIFIER+" v=new "+VERIFIER+"();",
                "if(prebuiltStageVerifier.codehash!="+pin+")revert InvalidConfig();\n        "+
                VERIFIER+" v="+VERIFIER+"(prebuiltStageVerifier);")
            source=once(source,"function bindGenesis(GenesisBinding calldata x) external onlyWallet {\n        _signed(x.from,x.until);",
                "function bindGenesis("+VERIFIER+".GenesisConsent calldata x,bytes32[15] calldata packed) external onlyWallet {\n"+
                "        _signed(x.from,x.until);\n        if(address(stageVerifier).codehash!=stageVerifierHash)revert InvalidConfig();\n"+
                "        stageVerifier.verifyConsent(x,packed);")
            source=once(source,"selector==this.bindGenesis.selector&&len==196","selector==this.bindGenesis.selector&&len==740")
            path.write_text(source)
            a=compile_artifact(root,path,NAME,tmp/"controller-a")
            b=compile_artifact(root,path,NAME,tmp/"controller-b")
            c=measure(a,ARGS)
            if c!=measure(b,ARGS) or a["abi"]!=b["abi"]:
                raise ValueError("optimized controller compiler reproduction mismatch")
            fits=all(min(r["runtimeHeadroom"],r["initcodeHeadroom"])>=0 for r in (v,c))
            profiles=[]
            # Only the controller optimizer changes. The external verifier and
            # epoch verifier remain independently compiled with their exact pins.
            for runs in (1,50,100):
                first=compile_artifact(root,path,NAME,tmp/f"controller-{runs}-a",runs)
                second=compile_artifact(root,path,NAME,tmp/f"controller-{runs}-b",runs)
                m=measure(first,ARGS)
                if m!=measure(second,ARGS) or first["abi"]!=second["abi"] or first["abi"]!=a["abi"]:
                    raise ValueError("optimizer variant reproduction/ABI mismatch")
                profiles.append({"optimizerRuns":runs,"controller":m,
                    "runtimeBytesSaved":c["runtimeBytes"]-m["runtimeBytes"],
                    "sizeScreen":"FITS_STATIC_LIMITS_ONLY" if min(m["runtimeHeadroom"],m["initcodeHeadroom"],
                        v["runtimeHeadroom"],v["initcodeHeadroom"])>=0 else "EXCEEDS_STATIC_LIMITS",
                    "authorization":False,"behavioralEquivalenceVerified":False})
            eligible=[p for p in profiles if p["sizeScreen"]=="FITS_STATIC_LIMITS_ONLY"]
            # Deterministic screening preference only, not an approved compiler pin.
            preferred=max(eligible,key=lambda p:p["optimizerRuns"])["optimizerRuns"] if eligible else None
            report={"schema":"climb-v4-local-optimized-controller-screen-v1",
                "scope":"COMPILE_ONLY_NO_BINDING_OR_DEPLOYMENT","authorization":False,
                "checkout":subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip(),
                "optimizerRuns":200,"verifierOptimizerRuns":200,"verifierRuntimeKeccak":pin,"verifier":v,"controller":c,
                "controllerOptimizerProfiles":profiles,"preferredStaticScreenRuns":preferred,
                "generatedSourceSha256":hashlib.sha256(source.encode()).hexdigest(),
                "sizeScreen":"FITS_STATIC_LIMITS_ONLY" if fits else "EXCEEDS_STATIC_LIMITS",
                "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO"}
            report["compactAlternative"]=compact_screen(root,source,pin,a["abi"],tmp,directory)
            (directory/"optimized-controller-screen.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
            (directory/path.name).write_text(source)
            print("V4_OPTIMIZED_GENESIS_CONTROLLER_SCREEN",json.dumps(report,sort_keys=True),flush=True)
            return report
    finally:
        path.unlink(missing_ok=True)
