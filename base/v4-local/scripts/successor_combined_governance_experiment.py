"""Local-only split provenance experiment. Existing guard must reject new stage."""
import hashlib
import json
import pathlib
import subprocess
import tempfile

from successor_local_receipts import (LocalNode,RpcError,experiment,creation,create_address,keccak,encode,
    calldata,word,addrword,array,tup,patch,require,legacy_commitment,reserve_code,verify_balances,
    safe_digest,keyaddr,signature,CHAIN,CONFIG,MODULES,ALLOCATIONS,MARKETING,TEAM,ADVISOR,ZERO)

NAME="V4CombinedGovernanceSplitExperiment"
TOKEN="V4CombinedGovernanceTokenExperiment"
FACTORY_FILE="V4SpecializedGovernanceFactoryExperiment.t.sol"
FACTORY="V4SpecializedGovernanceFactoryExperiment"
POOL_FILE="V4GovernanceSpecializationIsolation.t.sol"
PROBE="V4CombinedReadOnlyAdmissionProbe"
CONSENT_PROBE="V4CombinedSuccessorConsentProbe"
VERIFIER_FILE="V4CombinedSuccessorBindingVerifierExperiment.sol"
VERIFIER_PROBE="V4CombinedSuccessorVerifierProbe"
CONSENT="(address,bytes32,bytes32,uint256,uint256,uint256,uint256)"

def exact_template(artifact,observed,expected_words):
    """Check each immutable group against known independent constructor values."""
    part=artifact["deployedBytecode"]
    template=bytearray.fromhex(part["object"][2:])
    actual=bytes.fromhex(observed[2:])
    require(len(template)==len(actual) and not part.get("linkReferences"),"candidate runtime shape")
    seen=[]
    for group in part.get("immutableReferences",{}).values():
        values=set()
        for item in group:
            start,length=item["start"],item["length"]
            require(length==32 and template[start:start+length]==bytes(32),"immutable slot")
            value=actual[start:start+length]
            values.add("0x"+value.hex())
            template[start:start+length]=value
        require(len(values)==1,"inconsistent immutable group")
        seen.append(values.pop())
    require(sorted(seen)==sorted(expected_words) and bytes(template)==actual,"candidate exact template/immutable values")

def generate(root,pin):
    source=(root/"src/V4TransferGatedModularGenesisLocal.sol").read_text()
    stage=(root/"scripts/fixtures/V4SplitProvenanceExperiment.sol.template").read_text()
    canonical=MODULES[2][2]
    require(source.count(canonical)==1 and source.count("contract V4TransferGatedModularGenesisLocal ")==1,"canonical source divergence")
    require(pin!=canonical,"alternate factory identity")
    source=source.replace(canonical,pin).replace("V4TransferGatedModularGenesisLocal",TOKEN)
    source=source.replace("CLIMB_V4_TRANSFER_GATED_MODULAR_GENESIS_LOCAL_V1","CLIMB_V4_COMBINED_GOVERNANCE_GENESIS_EXPERIMENT_V1")
    source=source.replace('from "./','from "../src/')
    stage=stage.replace('from "../src/V4TransferGatedModularGenesisLocal.sol"','from "./'+TOKEN+'.generated.sol"')
    stage=stage.replace("V4TransferGatedModularGenesisLocal",TOKEN).replace("V4SplitProvenanceExperiment",NAME)
    stage=stage.replace("CLIMB_V4_LOCAL_SPLIT_PROVENANCE_EXPERIMENT_","CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_")
    stage=stage.replace("CLIMB_V4_TRANSFER_GATED_MODULAR_GENESIS_LOCAL_V1","CLIMB_V4_COMBINED_GOVERNANCE_GENESIS_EXPERIMENT_V1")
    return source,stage
def inspect_frozen_candidate(node,artifact,sender,stage,plan,cfg,block,should_pass):
    data=artifact["bytecode"]["object"]+encode("address,bytes32,"+CONFIG,stage,plan,cfg)[2:]
    try:
        result=node.rpc("eth_call",[{"from":sender,"data":data,"gas":hex(30000000)},block])
    except RpcError as e:
        require(not should_pass and e.method=="eth_call" and isinstance(e.error,dict) and
            e.error.get("code")==3 and e.error.get("data")==keccak("0x"+b"Denied()".hex())[:10],"unexpected read-only probe rejection")
        return
    require(should_pass and result==artifact["deployedBytecode"]["object"],"unexpected read-only probe success/runtime")

def inspect_successor_verifier(node,artifact,sender,stage,plan,record,guard,marketing,block,allowed):
    data=artifact["bytecode"]["object"]+encode("address,bytes32,bytes32,address,address",
        stage,plan,record,guard,marketing)[2:]
    try:
        result=node.rpc("eth_call",[{"from":sender,"data":data,"gas":hex(30000000)},block])
    except RpcError as e:
        require(not allowed and e.method=="eth_call" and isinstance(e.error,dict) and
            e.error.get("code")==3 and e.error.get("data")==keccak("0x"+b"InvalidStage()".hex())[:10],
            "unexpected successor verifier rejection")
        return
    require(allowed and result==artifact["deployedBytecode"]["object"],"unexpected successor verifier outcome")

def inspect_successor_consent(node,artifact,sender,stage,plan,record,guard,wallet,asset,block):
    at=int(node.rpc("eth_getBlockByNumber",[block,False])["timestamp"],16)
    epoch=int(node.read(guard,"epoch()",block=block),16)
    nonce=int(node.read(wallet,"nonce()",block=block),16)
    owners=sorted((keyaddr(n),n) for n in (0x12345,0x23456,0x34567,0x45679,0x78901))
    base=[stage,plan,record,epoch,nonce,at,at+3600]
    def signed(fields):
        digest=keccak(encode("string,uint256,"+CONSENT+",address,bytes32,address,bytes32,address,bytes32",
            "CLIMB_V4_LOCAL_COMBINED_SUCCESSOR_CONSENT_PROBE_V1",CHAIN,tup(*fields),
            guard,keccak(node.code(guard,block)),wallet,keccak(node.code(wallet,block)),
            asset,keccak(node.code(asset,block))))
        return [signature(n,digest) for _,n in owners]
    def check(fields,sigs,allowed):
        data=artifact["bytecode"]["object"]+encode(CONSENT+",bytes[]",tup(*fields),array(sigs))[2:]
        try:
            result=node.rpc("eth_call",[{"from":sender,"data":data,"gas":hex(30000000)},block])
        except RpcError as e:
            require(not allowed and e.method=="eth_call" and isinstance(e.error,dict) and
                e.error.get("code")==3 and e.error.get("data")==keccak("0x"+b"Denied()".hex())[:10],
                "unexpected consent probe rejection")
            return
        require(allowed and result==artifact["deployedBytecode"]["object"],"unexpected consent probe success/runtime")
    sigs=signed(base)
    check(base,sigs,True)
    check(base,sigs[:4],False)
    check(base,[sigs[1],sigs[0],*sigs[2:]],False)
    check(base,[sigs[0],sigs[0],*sigs[2:]],False)
    for index,value in ((3,epoch+1),(4,nonce+1),(6,at),(5,at+1)):
        changed=base.copy();changed[index]=value
        check(changed,signed(changed),False)
    changed=base.copy();changed[6]+=1
    check(changed,sigs,False)
    return {"positive":1,"negative":8,"authorization":False,"stateUnchanged":True,"requiredOwners":5}

def execute(out,maps,candidate_out,stage_artifact,pin,node,baseline):
    bootstrap=experiment(out,maps,node)
    maps={d["label"]:d for d in maps}
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    guard,wallet=bootstrap["guard"],bootstrap["wallet"]
    h=bootstrap["runtimeKeccak"]["controller"]
    modules=[];hashes=[]
    for i,(file,name,expected) in enumerate(MODULES):
        if i==2:
            file,name,expected=FACTORY_FILE,FACTORY,pin
        m=node.deploy(name,deployer,creation(candidate_out if i==2 else out,file,name))
        require(keccak(node.code(m))==expected,"factory pin")
        modules.append(m);hashes.append(expected)
        if i==2:
            node.rows[-1]["runtimeSnapshots"]={m:node.code(m)}
    stage=create_address(deployer,node.nonce(deployer));asset=create_address(stage,1)
    reserves=[create_address(asset,i+1) for i in range(11)]
    commitment=legacy_commitment(asset,reserves[10])
    cfg=tup(guard,MARKETING,TEAM,ADVISOR,array([ZERO]*3),commitment)
    types=CONFIG+",address[4],bytes32[4]"
    args=(cfg,array(modules),array(hashes))
    plan=keccak(encode("string,uint256,address,address,"+CONFIG+",bytes32,address[4],bytes32[4]",
        "CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_PLAN_V1",CHAIN,stage,asset,cfg,h,array(modules),array(hashes)))
    require(node.deploy("split-provenance-factory",deployer,stage_artifact,encode("bytes32",plan))==stage,"split stage prediction")
    stage_hash=keccak(node.code(stage))
    require(stage_hash!="0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199","canonical stage unexpectedly reused")
    require(node.read(stage,"planDigest("+types+")",*args)==plan,"split plan")
    calendar=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)+1
    receipt=node.send("split-token-construction",relayer,calldata("deploy("+types+")",*args),stage)
    block=receipt["blockNumber"];construction_gas=int(receipt["gasUsed"],16)
    token_code=node.code(asset,block)
    exact_template(creation(candidate_out,TOKEN+".generated.sol",TOKEN),token_code,[h,addrword(guard),addrword(MARKETING)])
    asset_hash=keccak(token_code)
    manifest=keccak(encode("string,uint256,address,"+CONFIG+",address[4],bytes32[4]",
        "CLIMB_V4_COMBINED_GOVERNANCE_GENESIS_EXPERIMENT_V1",CHAIN,asset,*args))
    reserve_hashes=[]
    for i,r in enumerate(reserves):
        if i in (5,6):
            code=node.code(r,block)
            exact_template(creation(candidate_out,POOL_FILE,f"V4GovernancePool{i}SizeExperiment"),code,
                [addrword(asset),addrword(guard),h,word(i)])
            require(node.read(r,"pool()",block=block)==word(i) and node.read(r,"control()",block=block)==addrword(guard)
                and node.read(r,"token()",block=block)==addrword(asset),"specialized role identity")
        else:
            code=reserve_code(out,maps,asset,guard,h,calendar,commitment,i)
            require(node.code(r,block)==code,"unchanged reserve runtime "+str(i))
        rh=keccak(code);reserve_hashes.append(rh)
        manifest=keccak(encode("bytes32,uint256,address,bytes32,uint256",manifest,i,r,rh,ALLOCATIONS[i]))
    # The same addresses/timestamp/runtime and token manifest as the verified normal run.
    normal=baseline["composition"]
    require(asset==normal["token"] and asset_hash!=normal["tokenRuntime"] and
        reserves==normal["reserveAddresses"] and calendar==normal["calendar"] and manifest!=normal["manifest"],
        "combined comparable construction identity")
    require(all((rh==normal["reserveRuntimeHashes"][i])==(i not in (5,6)) for i,rh in enumerate(reserve_hashes)),
        "only governance reserve runtime identities change")
    require(node.read(stage,"genesisManifest()",block=block)==manifest and node.read(asset,"manifest()",block=block)==manifest,
        "split manifest")
    record=keccak(encode("string,uint256,address,bytes32,address,bytes32,bytes32,address,bytes32",
        "CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_RECORD_V1",CHAIN,stage,plan,asset,asset_hash,manifest,guard,h))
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
    probe=creation(candidate_out,PROBE+".sol",PROBE)
    before_nonce=node.nonce(relayer)
    before_head=node.rpc("eth_getBlockByNumber",["latest",False])["hash"]
    inspect_frozen_candidate(node,probe,relayer,stage,plan,cfg,block,False)
    inspect_frozen_candidate(node,probe,relayer,stage,plan,wrong,final_block,False)
    inspect_frozen_candidate(node,probe,relayer,stage,word(int(plan,16)^1),cfg,final_block,False)
    inspect_frozen_candidate(node,probe,relayer,asset,plan,cfg,final_block,False)
    inspect_frozen_candidate(node,probe,relayer,stage,plan,cfg,final_block,True)
    consent=inspect_successor_consent(node,creation(candidate_out,CONSENT_PROBE+".sol",CONSENT_PROBE),relayer,
        stage,plan,record,guard,wallet,asset,final_block)
    verifier=creation(candidate_out,VERIFIER_FILE,VERIFIER_PROBE)
    inspect_successor_verifier(node,verifier,relayer,stage,plan,record,guard,MARKETING,final_block,True)
    inspect_successor_verifier(node,verifier,relayer,stage,plan,record,guard,MARKETING,block,False)
    inspect_successor_verifier(node,verifier,relayer,stage,word(int(plan,16)^1),record,guard,MARKETING,final_block,False)
    inspect_successor_verifier(node,verifier,relayer,stage,plan,word(int(record,16)^1),guard,MARKETING,final_block,False)
    inspect_successor_verifier(node,verifier,relayer,asset,plan,record,guard,MARKETING,final_block,False)
    inspect_successor_verifier(node,verifier,relayer,stage,plan,record,guard,TEAM,final_block,False)
    require(node.nonce(relayer)==before_nonce and node.rpc("eth_getBlockByNumber",["latest",False])["hash"]==before_head,
        "read-only probe changed chain")
    baseline_gas=normal["constructionReceiptGasUsed"]
    snapshot_addresses=[stage,asset,*reserves]
    runtime_sha256={a:hashlib.sha256(bytes.fromhex(node.code(a,denied["blockNumber"])[2:])).hexdigest() for a in snapshot_addresses}
    return {"checkout":baseline["checkout"],"stageRuntimeKeccak":stage_hash,"tokenRuntime":asset_hash,"tokenManifest":manifest,"splitRecord":record,
        "stageAddress":stage,"tokenAddress":asset,"reserveAddresses":reserves,"runtimeSha256":runtime_sha256,
        "reserveRuntimeKeccak":reserve_hashes,
        "alternateFactoryAddress":modules[2],"alternateFactoryRuntimeSha256":hashlib.sha256(bytes.fromhex(node.code(modules[2])[2:])).hexdigest(),
        "sameAllocation":True,"onlyGovernanceReserveRuntimeChanges":True,"canonicalAdmissionRejected":True,
        "alternateFactoryRuntimeKeccak":pin,
        "readOnlyFrozenAdmissionProbe":{"positive":1,"negative":4,"authorization":False,"stateUnchanged":True},
        "readOnlySuccessorConsentProbe":consent,
        "readOnlySuccessorVerifierProbe":{"positive":1,"negative":5,"authorization":False,"stateUnchanged":True},
        "allTransfersRemainGated":True,"baselineConstructionGas":baseline_gas,
        "splitConstructionGas":construction_gas,"splitFinalizeGas":finalize_gas,
        "constructionGasReduction":baseline_gas-construction_gas,
        "combinedGas":construction_gas+finalize_gas,
        "hypotheticalCap":16777216,"illustrativeMarginTarget":15252014,
        "constructionBelowHypotheticalCap":construction_gas<=16777216,
        "constructionBelowIllustrativeTarget":construction_gas<=15252014,
        "transactionCount":len(node.rows),"expectedReverts":4}

def run(root,out,maps,baseline,directory):
    directory.mkdir(parents=True,exist_ok=True)
    generated=root/"test"/(NAME+".generated.sol")
    token=root/"test"/(TOKEN+".generated.sol")
    require(not generated.exists() and not token.exists(),"combined generated source already exists")
    try:
        with tempfile.TemporaryDirectory(prefix="v4-combined-governance-") as d:
            tmp=pathlib.Path(d)
            def build(target,sub):
                subprocess.run(["forge","build",str(target.relative_to(root)),"--optimizer-runs","200",
                    "--out",str(tmp/sub/"out"),"--cache-path",str(tmp/sub/"cache")],cwd=root,check=True)
                return tmp/sub/"out"
            first=build(root/"test"/FACTORY_FILE,"factory")
            part=creation(first,FACTORY_FILE,FACTORY)["deployedBytecode"]
            require(not part.get("immutableReferences") and not part.get("linkReferences"),"factory must have fixed runtime")
            pin=keccak(part["object"])
            require(pin!=MODULES[2][2] and (len(part["object"])-2)//2<=24576,"alternate factory identity/size")
            token_source,stage_source=generate(root,pin)
            token.write_text(token_source);generated.write_text(stage_source)
            candidate=build(generated,"combined")
            # Build the alternate factory again in the candidate artifact tree (separate compiler cache).
            second=build(root/"test"/FACTORY_FILE,"combined")
            require(creation(second,FACTORY_FILE,FACTORY)["deployedBytecode"]==part,"independent factory build mismatch")
            build(root/"test"/(PROBE+".sol"),"combined")
            build(root/"test"/(CONSENT_PROBE+".sol"),"combined")
            build(root/"test"/VERIFIER_FILE,"combined")
            artifact=creation(candidate,generated.name,NAME)
            receipt_path=directory/"combined-governance-receipts.json"
            with LocalNode() as node:
                try:
                    report=execute(out,maps,candidate,artifact,pin,node,baseline)
                finally:
                    receipt_path.write_text(json.dumps(node.rows,sort_keys=True,indent=2)+"\n")
            report.update({"schema":"climb-v4-local-combined-governance-experiment-v1",
                "scope":"LOCAL_EXPERIMENT_CANONICAL_ADMISSION_DENIED","authorization":False,
                "tokenSourceSha256":hashlib.sha256(token_source.encode()).hexdigest(),
                "stageSourceSha256":hashlib.sha256(stage_source.encode()).hexdigest(),
                "receiptsSha256":hashlib.sha256(receipt_path.read_bytes()).hexdigest()})
            require(report["transactionCount"]==16,"combined receipt count")
            # Preserve the exact generated compiler inputs alongside their recorded hashes.
            for source, hash_key in ((token, "tokenSourceSha256"), (generated, "stageSourceSha256")):
                exported = directory / source.name
                exported.write_bytes(source.read_bytes())
                require(hashlib.sha256(exported.read_bytes()).hexdigest() == report[hash_key], "exported generated source hash mismatch")
            (directory/"combined-governance-report.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
            print("V4_SUCCESSOR_COMBINED_GOVERNANCE_EXPERIMENT",json.dumps(report,sort_keys=True),flush=True)
            return report
    finally:
        generated.unlink(missing_ok=True)
        token.unlink(missing_ok=True)
