"""Compile-only optimized successor controller with exact alternate verifier and unanimous consent."""
import hashlib
import json
import pathlib
import subprocess
import tempfile

NAME="V4OptimizedGenesisControllerExperiment"
VERIFIER="V4CombinedConsentBindingVerifierExperiment"
ARGS=448

def once(source,old,new):
    if source.count(old)!=1:
        raise ValueError("optimized controller source divergence: "+old)
    return source.replace(old,new,1)

def compile_artifact(root,path,name,tmp):
    subprocess.run(["forge","build",str(path.relative_to(root)),"--optimizer-runs","200",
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
            report={"schema":"climb-v4-local-optimized-controller-screen-v1",
                "scope":"COMPILE_ONLY_NO_BINDING_OR_DEPLOYMENT","authorization":False,
                "checkout":subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip(),
                "optimizerRuns":200,"verifierRuntimeKeccak":pin,"verifier":v,"controller":c,
                "generatedSourceSha256":hashlib.sha256(source.encode()).hexdigest(),
                "sizeScreen":"FITS_STATIC_LIMITS_ONLY" if fits else "EXCEEDS_STATIC_LIMITS",
                "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO"}
            (directory/"optimized-controller-screen.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
            (directory/path.name).write_text(source)
            print("V4_OPTIMIZED_GENESIS_CONTROLLER_SCREEN",json.dumps(report,sort_keys=True),flush=True)
            return report
    finally:
        path.unlink(missing_ok=True)
