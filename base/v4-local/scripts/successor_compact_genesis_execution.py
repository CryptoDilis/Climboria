"""Exact compact Safe successor: synthetic genesis construction and sealed finalization."""
import hashlib
import json
import pathlib
import subprocess
import tempfile
from successor_local_receipts import (creation,create_address,keccak,encode,calldata,word,addrword,array,tup,
    require,legacy_commitment,verify_balances,RpcError,CHAIN,CONFIG,MODULES,ALLOCATIONS,MARKETING,TEAM,ADVISOR,ZERO)
from successor_combined_governance_experiment import (generate,exact_template,NAME,TOKEN,FACTORY_FILE,FACTORY,POOL_FILE)

STAGE_PIN="0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e"
FACTORY_PIN="0x2731239d6b6ed3c0d62c4ea1ae973873f51309a3f35def704e5cc8976f4220e0"

def execute(node,out,candidate,stage_artifact,bootstrap):
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    guard,wallet=bootstrap["guard"],bootstrap["wallet"]
    h=bootstrap["guardRuntimeKeccak"]
    require(keccak(node.code(guard))==h,"compact controller identity")
    modules=[];hashes=[]
    for i,(file,name,pin) in enumerate(MODULES):
        if i==2:file,name,pin=FACTORY_FILE,FACTORY,FACTORY_PIN
        m=node.deploy("compact-genesis-"+name,deployer,creation(candidate if i==2 else out,file,name))
        require(keccak(node.code(m))==pin,"module runtime")
        modules.append(m);hashes.append(pin)
    stage=create_address(deployer,node.nonce(deployer));asset=create_address(stage,1)
    reserves=[create_address(asset,i+1) for i in range(11)]
    commitment=legacy_commitment(asset,reserves[10])
    cfg=tup(guard,MARKETING,TEAM,ADVISOR,array([ZERO]*3),commitment)
    types=CONFIG+",address[4],bytes32[4]";args=(cfg,array(modules),array(hashes))
    plan=keccak(encode("string,uint256,address,address,"+CONFIG+",bytes32,address[4],bytes32[4]",
        "CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_PLAN_V1",CHAIN,stage,asset,cfg,h,array(modules),array(hashes)))
    require(node.deploy("compact-genesis-stage",deployer,stage_artifact,encode("bytes32",plan))==stage,"stage prediction")
    require(keccak(node.code(stage))==STAGE_PIN and node.read(stage,"planDigest("+types+")",*args)==plan,"stage pin/plan")
    calendar=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)+1
    receipt=node.send("compact-genesis-construction",relayer,calldata("deploy("+types+")",*args),stage)
    block=receipt["blockNumber"]
    construction_gas=int(receipt["gasUsed"],16)
    token_code=node.code(asset,block);asset_hash=keccak(token_code)
    exact_template(creation(candidate,TOKEN+".generated.sol",TOKEN),token_code,[h,addrword(guard),addrword(MARKETING)])
    manifest=keccak(encode("string,uint256,address,"+CONFIG+",address[4],bytes32[4]",
        "CLIMB_V4_COMBINED_GOVERNANCE_GENESIS_EXPERIMENT_V1",CHAIN,asset,*args))
    reserve_hashes=[]
    for i,r in enumerate(reserves):
        common=[addrword(asset),addrword(guard),h]
        if i==0:
            file,name,words="V4CanonicalStakingLocal.sol","V4CanonicalStakeRewardsLocal",common+[word(calendar)]
        elif i in (1,2,8):
            file,name,words="V4DistributionLocal.sol","V4DistributionLocal",common+[word(calendar),word(i)]
        elif i in (3,4):
            file,name,words="V4GenesisLocalFixture.sol","V4ClosedReserveFixture",[addrword(asset),word(i)]
        elif i in (5,6):
            file,name,words=POOL_FILE,f"V4GovernancePool{i}SizeExperiment",common+[word(i)]
        elif i in (7,9):
            file,name,words="V4BoundVestingLocal.sol","V4BoundVestingLocal",common+[word(calendar),
                addrword(TEAM if i==7 else ADVISOR),word(i),word(ALLOCATIONS[i])]
        else:
            file,name,words="V4BurnAwareLegacyReserveLocal.sol","V4BurnAwareLegacyReserveLocal",common+[commitment]
        code=node.code(r,block)
        exact_template(creation(candidate if i in (5,6) else out,file,name),code,words)
        rh=keccak(code);reserve_hashes.append(rh)
        manifest=keccak(encode("bytes32,uint256,address,bytes32,uint256",manifest,i,r,rh,ALLOCATIONS[i]))
    require(node.read(asset,"manifest()",block=block)==manifest and node.read(stage,"genesisManifest()",block=block)==manifest,"manifest")
    record=keccak(encode("string,uint256,address,bytes32,address,bytes32,bytes32,address,bytes32",
        "CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_RECORD_V1",CHAIN,stage,plan,asset,asset_hash,manifest,guard,h))
    for i,r in enumerate(reserves):
        record=keccak(encode("bytes32,uint256,address,bytes32,uint256",record,i,r,reserve_hashes[i],ALLOCATIONS[i]))
    def sealed(at,finalized):
        verify_balances(node,asset,reserves,at)
        require(node.read(asset,"burnEnabled()",block=at)==word(0) and
            node.read(guard,"token()",block=at)==addrword(ZERO) and node.read(wallet,"nonce()",block=at)==word(0),
            "compact genesis remains sealed")
        require(node.read(stage,"record()",block=at)==(record if finalized else word(0)) and node.code(asset,at)==token_code,"record/token identity")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==reserve_hashes[i],"reserve runtime")
            require(node.read(stage,"reserveAddress(uint256)",i,block=at)==(addrword(r) if finalized else addrword(ZERO)) and
                node.read(stage,"reserveHash(uint256)",i,block=at)==(reserve_hashes[i] if finalized else word(0)),"reserve record")
    def denied_call(sender,data,at):
        try:
            node.rpc("eth_call",[{"from":sender,"to":asset,"data":data},at])
        except RpcError as e:
            require(e.method=="eth_call" and isinstance(e.error,dict) and e.error.get("code")==3 and
                e.error.get("data")==keccak("0x"+b"Denied()".hex())[:10],"unexpected transfer lock denial")
            return
        raise ValueError("sealed movement unexpectedly succeeded")
    def locks(at):
        denied_call(MARKETING,calldata("transfer(address,uint256)",relayer,1),at)
        denied_call(MARKETING,calldata("burn(uint256)",1),at)
        denied_call(MARKETING,calldata("enableBurn()"),at)
    sealed(block,False);locks(block)
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,block) for a in [stage,asset,*reserves]}
    wrong=tup(guard,MARKETING,TEAM,ADVISOR,array([ZERO]*3),word(int(commitment,16)^1))
    rejected=node.send("reject-compact-genesis-wrong-finalization",relayer,calldata("finalize("+types+")",wrong,*args[1:]),stage,expected_status="0x0")
    sealed(rejected["blockNumber"],False)
    final=node.send("compact-genesis-finalization",relayer,calldata("finalize("+types+")",*args),stage)
    at=final["blockNumber"];sealed(at,True);locks(at)
    require(node.read(stage,"validate(address,bytes32,bytes32)",asset,plan,record,block=at)=="0x","final provenance validation")
    for method in ("deploy","finalize"):
        rejected=node.send("reject-compact-genesis-"+method+"-replay",relayer,calldata(method+"("+types+")",*args),stage,expected_status="0x0")
        sealed(rejected["blockNumber"],True)
    # Exercise the exact installed compact verifier on the new controller/token
    # instance, without executing any binding or granting authority.
    verifier="0x"+node.read(guard,"stageVerifier()")[-40:]
    require(keccak(node.code(verifier))==node.read(guard,"stageVerifierHash()"),"installed verifier runtime")
    verify="verify(address,bytes32,bytes32,address,address)"
    require(node.read(verifier,verify,stage,plan,record,guard,MARKETING)==encode("address,bytes32",asset,asset_hash).lower(),"installed verifier admission")
    for i,r in enumerate(reserves):
        require(node.read(verifier,"verifyReserve(address,address,address,uint256)",stage,asset,guard,i)==
            encode("address,bytes32",r,reserve_hashes[i]).lower(),"installed verifier reserve "+str(i))
    roles=tup(guard,MARKETING,"0x"+node.read(guard,"reviewer()")[-40:],wallet,"0x"+node.read(guard,"source()")[-40:])
    for i,beneficiary in ((7,TEAM),(9,ADVISOR)):
        require(node.read(verifier,"verifyVesting(address,uint256,(address,address,address,address,address))",reserves[i],i,roles)==
            addrword(beneficiary),"installed verifier vesting")
    require(node.read(verifier,"verifyLegacy(address,address)",reserves[10],guard)=="0x","installed verifier legacy")
    for bad in ((asset,plan,record,guard,MARKETING),(stage,word(int(plan,16)^1),record,guard,MARKETING),
        (stage,plan,word(int(record,16)^1),guard,MARKETING),(stage,plan,record,guard,TEAM)):
        try:
            node.read(verifier,verify,*bad)
        except RpcError as e:
            require(e.method=="eth_call" and isinstance(e.error,dict) and e.error.get("code")==3 and
                e.error.get("data")==keccak("0x"+b"InvalidStage()".hex())[:10],"unexpected installed verifier denial")
        else:
            raise ValueError("invalid installed verifier input accepted")
    sealed("latest",True)
    return {"stage":stage,"token":asset,"plan":plan,"record":record,"manifest":manifest,
        "installedVerifierChecks":{"positive":15,"negative":4,"authorization":False},
        "stageRuntimeKeccak":STAGE_PIN,"tokenRuntimeKeccak":asset_hash,"reserveRuntimeKeccak":reserve_hashes,
        "reserveAddresses":reserves,"constructionGas":construction_gas,"finalizationGas":int(final["gasUsed"],16),
        "transferLockChecks":6,"tokenUnbound":True,"burnEnabled":False,"safeNonce":0,"expectedReverts":3}

def run(root,node,bootstrap,directory):
    stage=root/"test"/(NAME+".generated.sol");token=root/"test"/(TOKEN+".generated.sol")
    require(not stage.exists() and not token.exists(),"refuse to overwrite combined source")
    offset=len(node.rows);receipts=directory/"compact-genesis-receipts.json"
    try:
        with tempfile.TemporaryDirectory(prefix="v4-compact-genesis-") as d:
            tmp=pathlib.Path(d)
            def build(path):
                subprocess.run(["forge","build",str(path.relative_to(root)),"--optimizer-runs","200",
                    "--out",str(tmp/"out"),"--cache-path",str(tmp/"cache")],cwd=root,check=True)
            build(root/"test"/FACTORY_FILE)
            part=creation(tmp/"out",FACTORY_FILE,FACTORY)["deployedBytecode"]
            require(not part.get("immutableReferences") and keccak(part["object"])==FACTORY_PIN,"exact alternate factory pin")
            ts,ss=generate(root,FACTORY_PIN);token.write_text(ts);stage.write_text(ss)
            build(stage)
            report=execute(node,root/"out",tmp/"out",creation(tmp/"out",stage.name,NAME),bootstrap)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
        stage.unlink(missing_ok=True);token.unlink(missing_ok=True)
    require(len(node.rows)-offset==10,"compact genesis transaction count")
    report.update({"schema":"climb-v4-local-compact-genesis-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_CONSTRUCTION_AND_FINALIZATION_ONLY","transactionCount":10,
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest(),"releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO"})
    (directory/"compact-genesis-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_GENESIS_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
