"""Actual local-only compact Safe bootstrap; no token construction or binding."""
import hashlib
import json
import subprocess
from successor_local_receipts import (
    LocalNode, creation, create_address, keccak, encode, calldata, word,
    addrword, array, require, keyaddr, signature, CHAIN, ZERO, SINGLETON,
    PROXY, VERIFIER, REVIEWER, VOTERS)
from successor_combined_governance_experiment import exact_template

GUARD_CREATION="0xf141f0946b3fd2051d02dff2f3406382c3daeebd033599313beb914200dd4a77"
STAGE_VERIFIER="0x6049a875af6b84645ddd409bdc09dfb02b60faae658333704249137bb7870c50"
BOOTSTRAP_SHA256="423e38b8fe73179468ddde474c16e772854e4dde7cf77a7166fcec38051b5474"
DOMAIN="CLIMB_V4_LOCAL_COMPACT_OPTIMIZED_"

def execute(node,out,controller,bootstrap,stage_verifier):
    accounts=[a.lower() for a in node.rpc("eth_accounts",[])]
    deployer,relayer=accounts[:2]
    keys=[0x12345,0x23456,0x34567,0x45679,0x78901]
    owners=[keyaddr(n) for n in keys]
    witnesses=[keyaddr(n) for n in (0x45678,0x56789,0x67890)]
    context=[word(n) for n in (11,12,13,14)]
    require(len(set(owners+witnesses+[deployer,relayer,REVIEWER]+VOTERS))==13,"role collision")
    def art(file,name):return creation(out,file,name)
    singleton=node.deploy("compact-safe-singleton",deployer,art("Safe.sol","Safe"))
    witness_factory=node.deploy("compact-witness-factory",deployer,art("V4BurnAwareWitnessPolicyFactoryLocal.sol","V4BurnAwareWitnessPolicyFactoryLocal"))
    epoch_verifier=node.deploy("compact-epoch-verifier",deployer,art("V4BurnAwareEpochWitnessVerifierLocal.sol","V4BurnAwareEpochWitnessVerifierLocal"))
    verifier=node.deploy("compact-stage-verifier",deployer,stage_verifier)
    require(keccak(node.code(singleton))==SINGLETON and keccak(node.code(epoch_verifier))==VERIFIER and
        keccak(node.code(verifier))==STAGE_VERIFIER,"exact dependency pins")
    factory=create_address(deployer,node.nonce(deployer))
    source,wallet,guard=[create_address(factory,i) for i in (1,2,3)]
    policy=create_address(witness_factory,1)
    init=controller["bytecode"]["object"]+encode("address,address,address,address,address,address[3],bytes32[4],address,address",
        wallet,singleton,REVIEWER,source,witness_factory,array(witnesses),array(context),epoch_verifier,verifier)[2:]
    require(len(init)==2+2*28252,"exact controller initcode length")
    electorate=keccak(encode("string,address[],uint256[],uint256,uint256",
        DOMAIN+"BOOTSTRAP_ELECTORATE_V1",array(VOTERS),"[1,2]",2,86400))
    plan=keccak(encode("string,uint256,address,address,address,address,bytes32,address[5],bytes32,bytes32",
        DOMAIN+"OWNER_CONSENT_SAFE_BOOTSTRAP_V1",CHAIN,factory,wallet,guard,singleton,SINGLETON,array(owners),keccak(init),electorate))
    require(node.deploy("compact-bootstrap-factory",deployer,bootstrap,encode("bytes32,address[],uint256[],uint256,uint256",
        plan,array(VOTERS),"[1,2]",2,86400))==factory,"bootstrap prediction")
    source_code=node.code(source)
    exact_template(art("V4DaoAuthorizationLocal.sol","V4VoteSourceLocal"),source_code,[word(3),word(2),word(86400)])
    source_hash=keccak(source_code)
    exact_template(bootstrap,node.code(factory),[plan,addrword(source),source_hash,electorate,addrword(wallet),addrword(guard)])
    require(node.read(factory,"digest(address,bytes32,address[5],bytes32)",singleton,SINGLETON,array(owners),keccak(init))==plan,"bootstrap plan")
    start=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    end=start+3600
    inner=keccak(encode("string,uint256,address,bytes32,bytes32,address,bytes32,uint256,uint256",
        DOMAIN+"UNANIMOUS_BOOTSTRAP_CONSENT_V1",CHAIN,factory,plan,electorate,source,source_hash,start,end))
    digest=keccak("0x"+b"\x19Ethereum Signed Message:\n32".hex()+inner[2:])
    require(node.read(factory,"consentDigest(uint256,uint256)",start,end)==digest,"bootstrap consent digest")
    sigs=[signature(n,digest) for n in keys]
    def payload(proofs,code=init):
        return calldata("deploy(address,bytes32,address[5],bytes,uint256,uint256,bytes[5])",
            singleton,SINGLETON,array(owners),code,start,end,array(proofs))
    def state(at):
        return {"factoryNonce":node.rpc("eth_getTransactionCount",[factory,at]),
            "wallet":node.read(factory,"wallet()",block=at),"guard":node.read(factory,"guard()",block=at),
            "record":node.read(factory,"record()",block=at),
            "code":{a:node.code(a,at) for a in (wallet,guard,policy)},
            "sourceCode":node.code(source,at)}
    before=state(node.rows[-1]["block"]["number"])
    require(before["wallet"]==before["guard"]==addrword(ZERO) and before["record"]==word(0) and
        all(code=="0x" for code in before["code"].values()),"uninitialized bootstrap")
    bad_init=init[:2]+("01" if init[2:4]=="00" else "00")+init[4:]
    for label,data in (("reject-compact-missing-owner",payload(sigs[:4]+["0x"])),
        ("reject-compact-swapped-owners",payload([sigs[1],sigs[0],*sigs[2:]])),
        ("reject-compact-altered-initcode",payload(sigs,bad_init))):
        receipt=node.send(label,relayer,data,factory,expected_status="0x0")
        after=state(receipt["blockNumber"])
        require(after==before,"bootstrap negative rollback")
        node.rows[-1]["rollback"]={"before":before,"after":after}
    receipt=node.send("compact-atomic-bootstrap",relayer,payload(sigs),factory)
    at=receipt["blockNumber"]
    policy_hash=keccak(encode("string,uint256,address,address[3],bytes32[4]",
        "CLIMB_V4_LOCAL_BURN_AWARE_WITNESS_POLICY_V1",CHAIN,guard,array(witnesses),array(context)))
    policy_code=node.code(policy,at)
    exact_template(art("V4BurnAwareWitnessPolicyLocal.sol","V4BurnAwareWitnessPolicyLocal"),policy_code,
        [addrword(guard),policy_hash])
    guard_code=node.code(guard,at)
    exact_template(controller,guard_code,[addrword(wallet),addrword(singleton),PROXY,SINGLETON,
        addrword(epoch_verifier),VERIFIER,addrword(policy),keccak(policy_code),addrword(verifier),
        STAGE_VERIFIER,addrword(REVIEWER),addrword(source),source_hash])
    require((len(guard_code)-2)//2==24548 and keccak(node.code(wallet,at))==PROXY,"deployed runtime qualification")
    for name,value in (("wallet",addrword(wallet)),("singleton",addrword(singleton)),("source",addrword(source)),
        ("sourceHash",source_hash),("reviewer",addrword(REVIEWER)),("epochVerifier",addrword(epoch_verifier)),
        ("epochVerifierHash",VERIFIER),("stageVerifier",addrword(verifier)),("stageVerifierHash",STAGE_VERIFIER),
        ("witnessPolicy",addrword(policy)),("witnessPolicyHash",keccak(policy_code))):
        require(node.read(guard,name+"()",block=at)==value,"guard immutable getter "+name)
    require(node.read(guard,"validateConfig()",block=at)=="0x" and node.read(guard,"epoch()",block=at)==word(1) and
        node.read(guard,"token()",block=at)==addrword(ZERO) and node.read(guard,"transactionActive()",block=at)==word(0),"guard unbound config")
    require(node.read(wallet,"getOwners()",block=at)==encode("address[]",array(owners)).lower() and
        node.read(wallet,"getThreshold()",block=at)==word(3) and node.read(wallet,"nonce()",block=at)==word(0),"Safe owners/quorum/nonce")
    require(node.read(source,"weight(address)",VOTERS[0],block=at)==word(1) and
        node.read(source,"weight(address)",VOTERS[1],block=at)==word(2),"electorate weights")
    record=keccak(encode("string,bytes32,address,bytes32,address,bytes32,bytes32,address[5]",
        DOMAIN+"OWNER_CONSENT_SAFE_RECORD_V1",plan,wallet,PROXY,guard,keccak(guard_code),SINGLETON,array(owners)))
    require(node.read(factory,"record()",block=at)==record and node.read(factory,"wallet()",block=at)==addrword(wallet) and
        node.read(factory,"guard()",block=at)==addrword(guard),"bootstrap record")
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,at) for a in (factory,source,wallet,guard,policy,singleton,epoch_verifier,verifier)}
    before=state(at)
    denied=node.send("reject-compact-bootstrap-replay",relayer,payload(sigs),factory,expected_status="0x0")
    require(state(denied["blockNumber"])==before and node.read(wallet,"nonce()")==word(0) and
        node.read(guard,"token()")==addrword(ZERO),"bootstrap replay rollback")
    return {"factory":factory,"wallet":wallet,"guard":guard,"record":record,"plan":plan,
        "guardRuntimeKeccak":keccak(guard_code),"guardRuntimeBytes":(len(guard_code)-2)//2,
        "stageVerifierRuntimeKeccak":STAGE_VERIFIER,"bootstrapReceiptGasUsed":int(receipt["gasUsed"],16),
        "transactionCount":len(node.rows),"expectedReverts":4,"tokenUnbound":True,"safeNonce":0,"ownerCount":5,"threshold":3}

def run(root,controller,bootstrap,stage_verifier,directory):
    require(keccak(controller["bytecode"]["object"])==GUARD_CREATION,"unreviewed controller creation")
    require(hashlib.sha256(bytes.fromhex(bootstrap["bytecode"]["object"][2:])).hexdigest()==BOOTSTRAP_SHA256,"unreviewed bootstrap creation")
    require(keccak(stage_verifier["deployedBytecode"]["object"])==STAGE_VERIFIER,"unreviewed verifier runtime")
    receipts=directory/"compact-bootstrap-receipts.json"
    with LocalNode() as node:
        try:
            report=execute(node,root/"out",controller,bootstrap,stage_verifier)
        finally:
            receipts.write_text(json.dumps(node.rows,sort_keys=True,indent=2)+"\n")
        require(report["transactionCount"]==10,"compact bootstrap receipt count")
        from successor_compact_genesis_execution import run as execute_genesis
        report["genesisExecution"]=execute_genesis(root,node,report,directory)
        from successor_compact_binding_execution import run as execute_binding
        report["bindingExecution"]=execute_binding(root,node,report,report["genesisExecution"],directory)
        from successor_compact_holder_execution import run as execute_holders
        report["holderExecution"]=execute_holders(node,report,report["genesisExecution"],report["bindingExecution"],directory)
        # Separate evidence until the postbinding receipt verifier is qualified.
        from successor_compact_rotation_execution import run as execute_rotation
        rotation=execute_rotation(node,report,report["genesisExecution"],report["bindingExecution"],report["holderExecution"],directory)
        # Keep policy qualification separate from the frozen signed compact V2 package.
        from successor_compact_governance_execution import run as execute_governance
        governance=execute_governance(node,report,report["genesisExecution"],report["bindingExecution"],report["holderExecution"],rotation,directory)
        # Independent legacy activation/claim branch, restored before staking.
        from successor_compact_legacy_execution import run as execute_legacy
        execute_legacy(node,report,report["genesisExecution"],report["bindingExecution"],rotation,governance,directory)
        from successor_compact_staking_execution import run as execute_staking
        staking=execute_staking(node,report,report["genesisExecution"],report["bindingExecution"],rotation,governance,directory)
        # Independent snapshot branch, restored before the frozen V3 vesting sequence.
        from successor_compact_distribution_execution import run as execute_distribution
        execute_distribution(node,report,report["genesisExecution"],report["bindingExecution"],rotation,governance,staking,directory)
        from successor_compact_vesting_execution import run as execute_vesting
        execute_vesting(node,report,report["genesisExecution"],report["bindingExecution"],rotation,governance,staking,directory)
    report.update({"schema":"climb-v4-local-compact-bootstrap-execution-v1",
        "checkout":subprocess.check_output(["git","rev-parse","HEAD"],cwd=root,text=True).strip(),
        "scope":"LOCAL_SYNTHETIC_BOOTSTRAP_ONLY_NO_TOKEN_BINDING","authorization":False,
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest(),
        "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO"})
    (directory/"compact-bootstrap-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_BOOTSTRAP_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
