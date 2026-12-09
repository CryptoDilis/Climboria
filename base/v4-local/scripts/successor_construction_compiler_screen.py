"""Compile-only gas reduction screen, never deploy alternate bytecode.

Existing local receipt execution stays pinned to the reviewed 200-run build.
Alternative compiler profiles have no deployment or security equivalence claim.
"""
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile

TYPES=(
    ("token","V4TransferGatedModularGenesisLocal.sol","V4TransferGatedModularGenesisLocal",()),
    ("stakeRewards","V4CanonicalStakingLocal.sol","V4CanonicalStakeRewardsLocal",(0,)),
    ("distribution","V4DistributionLocal.sol","V4DistributionLocal",(1,2,8)),
    ("closed","V4GenesisLocalFixture.sol","V4ClosedReserveFixture",(3,4)),
    ("governance","V4GovernancePaymentLocal.sol","V4GovernancePaymentLocal",(5,6)),
    ("vesting","V4BoundVestingLocal.sol","V4BoundVestingLocal",(7,9)),
    ("legacyReserve","V4BurnAwareLegacyReserveLocal.sol","V4BurnAwareLegacyReserveLocal",(10,)),
)
FACTORIES=(
    ("V4ModularFactoriesLocal.sol","V4ModularStakeFactoryLocal"),
    ("V4ModularFactoriesLocal.sol","V4ModularDistributionFactoryLocal"),
    ("V4ModularFactoriesLocal.sol","V4ModularGovernanceFactoryLocal"),
    ("V4ModularBurnAwareLegacyFactoryLocal.sol","V4ModularBurnAwareLegacyFactoryLocal"),
)
CAP=16_777_216
def check(ok,label):
    if not ok: raise ValueError(label)
def raw_code(artifact,part):
    code=artifact[part]["object"]
    check(isinstance(code,str) and re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+",code),"invalid bytecode")
    check(not artifact[part].get("linkReferences"),"unlinked bytecode")
    return bytes.fromhex(code[2:])
def identity(out,file,name):
    artifact=json.loads((out/file/(name+".json")).read_text())
    runtime=raw_code(artifact,"deployedBytecode")
    creation=raw_code(artifact,"bytecode")
    return {"runtimeBytes":len(runtime),"creationBytes":len(creation),
            "runtimeTemplateSha256":hashlib.sha256(runtime).hexdigest(),
            "creationSha256":hashlib.sha256(creation).hexdigest()}
def profile(out,runs):
    rows=[]
    for role,file,name,ids in TYPES:
        row=identity(out,file,name)
        rows.append({"role":role,"contract":name,"reserveIds":list(ids),
                     "instances":len(ids) or 1,**row})
    factories=[{"contract":name,**identity(out,file,name)} for file,name in FACTORIES]
    deployed_bytes=sum(r["runtimeBytes"]*r["instances"] for r in rows)
    return {"optimizerRuns":runs,"types":rows,"factories":factories,
            "deployedRuntimeBytes":deployed_bytes,"codeDepositGasComponent":200*deployed_bytes}
def run(root,receipt_report,receipt_dir):
    baseline=profile(root/"out",200)
    receipts=json.loads((receipt_dir/"atomic-bootstrap-receipts.json").read_text())
    construction=receipts[10]
    check(construction["label"]=="staged-token-construction" and construction["receipt"]["status"]=="0x1","construction receipt")
    c=receipt_report["composition"]
    snapshots=construction["runtimeSnapshots"]
    for row in baseline["types"]:
        addresses=[c["reserveAddresses"][i] for i in row["reserveIds"]] if row["reserveIds"] else [c["token"]]
        for address in addresses:
            check((len(snapshots[address])-2)//2==row["runtimeBytes"],"baseline observed runtime size "+row["role"])
    gas=int(construction["receipt"]["gasUsed"],16)
    check(gas==c["constructionReceiptGasUsed"] and gas>=baseline["codeDepositGasComponent"],"construction gas accounting")
    # ceil(1.10 * gas) <= cap requires gas <= floor(cap*100/110).
    margin_max=CAP*100//110
    variants=[]
    for runs in (1,50):
        with tempfile.TemporaryDirectory(prefix="v4-reserve-compiler-screen-") as directory:
            tmp=pathlib.Path(directory)
            subprocess.run(["forge","build","src/V4TransferGatedModularGenesisLocal.sol",
                "src/V4ModularBurnAwareLegacyFactoryLocal.sol","--optimizer-runs",str(runs),
                "--out",str(tmp/"out"),"--cache-path",str(tmp/"cache")],cwd=root,check=True)
            candidate=profile(tmp/"out",runs)
        savings=baseline["codeDepositGasComponent"]-candidate["codeDepositGasComponent"]
        candidate["staticCodeDepositGasDelta"]=savings
        candidate["factoryTemplatesChanged"]=sum(a["runtimeTemplateSha256"]!=b["runtimeTemplateSha256"]
            for a,b in zip(baseline["factories"],candidate["factories"]))
        candidate["illustrativeResidualIfAllOtherGasUnchanged"]=gas-savings
        candidate["deploymentAuthorized"]=False
        variants.append(candidate)
    result={"schema":"climb-v4-local-construction-compiler-screen-v1",
            "scope":"COMPILE_ONLY_NO_SECURITY_EQUIVALENCE_OR_PUBLIC_CHAIN_QUALIFICATION",
            "authorization":False,"compiler":"0.8.19","evm":"london",
            "hypotheticalCap":CAP,"marginPercent":10,"measuredConstructionGas":gas,
            "requiredGasReductionWithoutMargin":max(0,gas-CAP),
            "requiredGasReductionWithIllustrativeMargin":max(0,gas-margin_max),
            "baseline":baseline,"variants":variants,
            "limitations":"only runtime code deposit arithmetic; alternate profiles change exact pins; no alternate execution measured"}
    print("V4_SUCCESSOR_CONSTRUCTION_COMPILER_SCREEN",json.dumps(result,sort_keys=True),flush=True)
    return result
