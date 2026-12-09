"""Local-only split provenance experiment. Existing guard must reject new stage."""
import hashlib
import json
import pathlib
import subprocess
import tempfile

from successor_local_receipts import (LocalNode,experiment,creation,create_address,keccak,encode,
    calldata,word,addrword,array,tup,patch,require,legacy_commitment,reserve_code,verify_balances,
    safe_digest,keyaddr,signature,CHAIN,CONFIG,MODULES,ALLOCATIONS,MARKETING,TEAM,ADVISOR,ZERO)

NAME="V4SplitProvenanceExperiment"
def execute(out,maps,stage_artifact,node,baseline):
    bootstrap=experiment(out,maps,node)
    maps={d["label"]:d for d in maps}
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    guard,wallet=bootstrap["guard"],bootstrap["wallet"]
    h=bootstrap["runtimeKeccak"]["controller"]
    modules=[];hashes=[]
    for file,name,pin in MODULES:
        m=node.deploy(name,deployer,creation(out,file,name))
        require(keccak(node.code(m))==pin,"factory pin")
        modules.append(m);hashes.append(pin)
    stage=create_address(deployer,node.nonce(deployer));asset=create_address(stage,1)
    reserves=[create_address(asset,i+1) for i in range(11)]
    commitment=legacy_commitment(asset,reserves[10])
    cfg=tup(guard,MARKETING,TEAM,ADVISOR,array([ZERO]*3),commitment)
    types=CONFIG+",address[4],bytes32[4]"
    args=(cfg,array(modules),array(hashes))
    plan=keccak(encode("string,uint256,address,address,"+CONFIG+",bytes32,address[4],bytes32[4]",
        "CLIMB_V4_LOCAL_SPLIT_PROVENANCE_EXPERIMENT_PLAN_V1",CHAIN,stage,asset,cfg,h,array(modules),array(hashes)))
    require(node.deploy("split-provenance-factory",deployer,stage_artifact,encode("bytes32",plan))==stage,"split stage prediction")
    stage_hash=keccak(node.code(stage))
    require(stage_hash!="0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199","canonical stage unexpectedly reused")
    require(node.read(stage,"planDigest("+types+")",*args)==plan,"split plan")
    calendar=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)+1
    receipt=node.send("split-token-construction",relayer,calldata("deploy("+types+")",*args),stage)
    block=receipt["blockNumber"];construction_gas=int(receipt["gasUsed"],16)
    token_code=patch(creation(out,"V4TransferGatedModularGenesisLocal.sol","V4TransferGatedModularGenesisLocal"),
        maps["asset"],{"controllerHash":h,"controller":addrword(guard),"marketing":addrword(MARKETING)})
    require(node.code(asset,block)==token_code,"split exact asset code")
    asset_hash=keccak(token_code)
    manifest=keccak(encode("string,uint256,address,"+CONFIG+",address[4],bytes32[4]",
        "CLIMB_V4_TRANSFER_GATED_MODULAR_GENESIS_LOCAL_V1",CHAIN,asset,*args))
    reserve_hashes=[]
    for i,r in enumerate(reserves):
        code=reserve_code(out,maps,asset,guard,h,calendar,commitment,i)
        require(node.code(r,block)==code,"split reserve runtime "+str(i))
        rh=keccak(code);reserve_hashes.append(rh)
        manifest=keccak(encode("bytes32,uint256,address,bytes32,uint256",manifest,i,r,rh,ALLOCATIONS[i]))
    # The same addresses/timestamp/runtime and token manifest as the verified normal run.
    normal=baseline["composition"]
    require(asset==normal["token"] and asset_hash==normal["tokenRuntime"] and
        reserves==normal["reserveAddresses"] and reserve_hashes==normal["reserveRuntimeHashes"] and
        calendar==normal["calendar"] and manifest==normal["manifest"],"split comparable construction identity")
    require(node.read(stage,"genesisManifest()",block=block)==manifest and node.read(asset,"manifest()",block=block)==manifest,
        "split manifest")
    record=keccak(encode("string,uint256,address,bytes32,address,bytes32,bytes32,address,bytes32",
        "CLIMB_V4_LOCAL_SPLIT_PROVENANCE_EXPERIMENT_RECORD_V1",CHAIN,stage,plan,asset,asset_hash,manifest,guard,h))
    for i,r in enumerate(reserves):
        record=keccak(encode("bytes32,uint256,address,bytes32,uint256",record,i,r,reserve_hashes[i],ALLOCATIONS[i]))
    def state(at,finalized):
        verify_balances(node,asset,reserves,at)
        require(node.read(asset,"burnEnabled()",block=at)==word(0) and
            node.read(guard,"token()",block=at)==addrword(ZERO) and node.read(wallet,"nonce()",block=at)==word(0),
            "split remains unbound")
        require(node.read(stage,"record()",block=at)==(record if finalized else word(0)),"split record state")
        require(node.code(asset,at)==token_code,"split asset unchanged")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==reserve_hashes[i],"split reserve unchanged")
            require(node.read(stage,"reserveAddress(uint256)",i,block=at)==(addrword(r) if finalized else addrword(ZERO)) and
                node.read(stage,"reserveHash(uint256)",i,block=at)==(reserve_hashes[i] if finalized else word(0)),"split reserve record")
    state(block,False)
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,block) for a in [stage,asset,*reserves]}
    wrong=tup(guard,MARKETING,TEAM,ADVISOR,array([ZERO]*3),word(int(commitment,16)^1))
    rejected=node.send("reject-split-wrong-plan",relayer,calldata("finalize("+types+")",wrong,*args[1:]),stage,expected_status="0x0")
    state(rejected["blockNumber"],False)
    finalized=node.send("split-provenance-finalize",relayer,calldata("finalize("+types+")",*args),stage)
    final_block=finalized["blockNumber"];finalize_gas=int(finalized["gasUsed"],16)
    state(final_block,True)
    require(node.read(stage,"validate(address,bytes32,bytes32)",asset,plan,record,block=final_block)=="0x","split validate")
    for label,method in (("reject-split-construction-replay","deploy"),("reject-split-finalization-replay","finalize")):
        denied=node.send(label,relayer,calldata(method+"("+types+")",*args),stage,expected_status="0x0")
        state(denied["blockNumber"],True)
    # Exact canonical guard pin must still deny even a correctly signed request for the new stage.
    start=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    data=calldata("bindGenesis((address,bytes32,bytes32,address,uint256,uint256))",
        tup(stage,plan,record,MARKETING,start,start+3600))
    digest=safe_digest(wallet,guard,data)
    require(node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
        guard,0,data,0,0,0,0,ZERO,ZERO,0)==digest,"split Safe digest")
    signers=sorted((keyaddr(n),n) for n in (0x12345,0x23456,0x34567))
    q="0x"+"".join(signature(n,digest)[2:] for _,n in signers)
    payload=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
        guard,0,data,0,0,0,0,ZERO,ZERO,q)
    denied=node.send("reject-split-canonical-admission",relayer,payload,wallet,expected_status="0x0")
    state(denied["blockNumber"],True)
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,denied["blockNumber"]) for a in [wallet,guard,stage,asset,*reserves]}
    baseline_gas=normal["constructionReceiptGasUsed"]
    return {"stageRuntimeKeccak":stage_hash,"tokenRuntime":asset_hash,"tokenManifest":manifest,"splitRecord":record,
        "sameTokenReserveRuntimeAndAllocation":True,"canonicalAdmissionRejected":True,
        "allTransfersRemainGated":True,"baselineConstructionGas":baseline_gas,
        "splitConstructionGas":construction_gas,"splitFinalizeGas":finalize_gas,
        "constructionGasReduction":baseline_gas-construction_gas,
        "combinedGas":construction_gas+finalize_gas,
        "hypotheticalCap":16777216,"illustrativeMarginTarget":15252014,
        "constructionBelowHypotheticalCap":construction_gas<=16777216,
        "constructionBelowIllustrativeTarget":construction_gas<=15252014,
        "transactionCount":len(node.rows),"expectedReverts":4}

def run(root,out,maps,baseline,directory):
    source=root/"scripts/fixtures/V4SplitProvenanceExperiment.sol.template"
    generated=root/"test/V4SplitProvenanceExperiment.generated.sol"
    require(not generated.exists(),"split generated source already exists")
    try:
        generated.write_text(source.read_text())
        with tempfile.TemporaryDirectory(prefix="v4-split-provenance-") as d:
            tmp=pathlib.Path(d)
            subprocess.run(["forge","build",str(generated.relative_to(root)),"--optimizer-runs","200",
                "--out",str(tmp/"out"),"--cache-path",str(tmp/"cache")],cwd=root,check=True)
            artifact=creation(tmp/"out",generated.name,NAME)
            receipt_path=directory/"split-provenance-receipts.json"
            with LocalNode() as node:
                try:
                    report=execute(out,maps,artifact,node,baseline)
                finally:
                    receipt_path.write_text(json.dumps(node.rows,sort_keys=True,indent=2)+"\n")
            report.update({"schema":"climb-v4-local-split-provenance-experiment-v1",
                "scope":"LOCAL_EXPERIMENT_CANONICAL_ADMISSION_DENIED","authorization":False,
                "sourceSha256":hashlib.sha256(source.read_bytes()).hexdigest(),
                "receiptsSha256":hashlib.sha256(receipt_path.read_bytes()).hexdigest()})
            require(report["transactionCount"]==16,"split receipt count")
            print("V4_SUCCESSOR_SPLIT_PROVENANCE_EXPERIMENT",json.dumps(report,sort_keys=True),flush=True)
            return report
    finally:
        generated.unlink(missing_ok=True)
