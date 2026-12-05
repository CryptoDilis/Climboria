"""Compile-only pool specialization; no deployment, pin replacement or equivalence claim."""
import hashlib
import json
import pathlib
import re
import subprocess
import tempfile
from successor_construction_compiler_screen import identity,check

BASE="V4GovernancePaymentLocal"
def replace_once(source,old,new):
    check(source.count(old)==1,"specialization source divergence: "+old)
    return source.replace(old,new,1)

def function_body(source,name,new):
    start=source.index("function "+name+"(")
    left=source.index("{",start)
    depth=1
    right=left+1
    while depth:
        if source[right]=="{":depth+=1
        elif source[right]=="}":depth-=1
        right+=1
    return source[:left+1]+new+source[right-1:]

def specialize(source,pool):
    check(pool in (5,6),"invalid pool specialization")
    name=f"V4GovernancePool{pool}SizeExperiment"
    s=replace_once(source,"contract "+BASE+" {","contract "+name+" {")
    # Generated in test/, not src/. Preserve exact imports and constructor ABI.
    s=re.sub(r'from "\./([^"]+)";',r'from "../src/\1";',s)
    s=replace_once(s,"(p!=5&&p!=6)",f"p!={pool}")
    old="""        if(pool==5){
            milestone=new V4MilestoneLocal(address(this),reviewer,cap);
            policyHash=address(milestone).codehash;
        }else{
            dao=new V4DaoAuthorizationLocal(source,address(token),address(this),cap);
            policyHash=address(dao).codehash;
        }"""
    if pool==5:
        s=replace_once(s,old,"""        milestone=new V4MilestoneLocal(address(this),reviewer,cap);
        policyHash=address(milestone).codehash;""")
        s=replace_once(s,"(pool==5?address(milestone).codehash:address(dao).codehash)","address(milestone).codehash")
        s=function_body(s,"payDao","\n        revert Denied();\n    ")
    else:
        s=replace_once(s,old,"""        dao=new V4DaoAuthorizationLocal(source,address(token),address(this),cap);
        policyHash=address(dao).codehash;""")
        s=replace_once(s,"(pool==5?address(milestone).codehash:address(dao).codehash)","address(dao).codehash")
        s=function_body(s,"payMilestone","\n        revert Denied();\n    ")
    return name,s

def abi_surface(artifact):
    # Compare external signatures, mutability, tuple structure and events/errors;
    # names of internal contract types may differ in isolated source.
    def normalize(x):
        if isinstance(x,list):return [normalize(y) for y in x]
        if isinstance(x,dict):return {k:normalize(v) for k,v in x.items() if k not in ("internalType",)}
        return x
    return sorted(json.dumps(normalize(x),sort_keys=True) for x in artifact["abi"])

def run(root,screen):
    path=root/"src"/(BASE+".sol")
    source=path.read_text()
    baseline=next(r for r in screen["baseline"]["types"] if r["role"]=="governance")
    check(baseline["instances"]==2 and baseline["reserveIds"]==[5,6],"baseline governance roles")
    baseline_art=json.loads((root/"out"/path.name/(BASE+".json")).read_text())
    result=[]
    for pool in (5,6):
        name,s=specialize(source,pool)
        generated=root/"test"/(name+".generated.sol")
        check(not generated.exists(),"generated source already exists")
        try:
            generated.write_text(s)
            with tempfile.TemporaryDirectory(prefix="v4-governance-specialization-") as directory:
                tmp=pathlib.Path(directory)
                subprocess.run(["forge","build",str(generated.relative_to(root)),
                    "--optimizer-runs","200","--out",str(tmp/"out"),"--cache-path",str(tmp/"cache")],
                    cwd=root,check=True)
                candidate=identity(tmp/"out",generated.name,name)
                art=json.loads((tmp/"out"/generated.name/(name+".json")).read_text())
                check(abi_surface(art)==abi_surface(baseline_art),"specialization ABI changed")
            result.append({"pool":pool,"contract":name,"sourceSha256":hashlib.sha256(s.encode()).hexdigest(),
                "abiSurfaceEqual":True,"deploymentAuthorized":False,**candidate})
        finally:
            generated.unlink(missing_ok=True)
    old_bytes=2*baseline["runtimeBytes"]
    new_bytes=sum(r["runtimeBytes"] for r in result)
    savings=200*(old_bytes-new_bytes)
    measured=screen["measuredConstructionGas"]
    report={"schema":"climb-v4-local-governance-specialization-screen-v1",
        "scope":"COMPILE_ONLY_NO_PIN_CHANGE_OR_BEHAVIORAL_EQUIVALENCE","authorization":False,
        "optimizerRuns":200,"baselineCombinedRuntimeBytes":old_bytes,
        "candidateCombinedRuntimeBytes":new_bytes,"staticCodeDepositGasDelta":savings,
        "illustrativeResidualIfAllOtherGasUnchanged":measured-savings,
        "requiredGasReductionWithIllustrativeMargin":screen["requiredGasReductionWithIllustrativeMargin"],
        "variants":result,"limitations":"separate pool types change exact runtime and factory pins; no candidate execution or security review"}
    print("V4_SUCCESSOR_GOVERNANCE_SPECIALIZATION_SCREEN",json.dumps(report,sort_keys=True),flush=True)
    return report
