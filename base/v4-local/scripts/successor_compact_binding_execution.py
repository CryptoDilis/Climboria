"""Actual local-only unanimous compact genesis binding, not public authorization."""
import hashlib
import json
from successor_local_receipts import (creation,create_address,keccak,encode,calldata,word,addrword,array,tup,
    require,keyaddr,signature,safe_digest,verify_balances,legacy_commitment,CHAIN,ZERO,MARKETING,TEAM,ADVISOR,REVIEWER)
from successor_combined_governance_experiment import exact_template

CONSENT="(address,bytes32,bytes32,address,uint256,uint256,uint256,uint256)"
BIND="bindGenesis("+CONSENT+",bytes32[15])"

def execute(node,out,bootstrap,genesis):
    guard,wallet=bootstrap["guard"],bootstrap["wallet"]
    stage,asset,plan,record=[genesis[k] for k in ("stage","token","plan","record")]
    h,asset_hash=bootstrap["guardRuntimeKeccak"],genesis["tokenRuntimeKeccak"]
    reserves,rhash=genesis["reserveAddresses"],genesis["reserveRuntimeKeccak"]
    relayer=node.rpc("eth_accounts",[])[1].lower()
    keys=(0x12345,0x23456,0x34567,0x45679,0x78901)
    sorted_keys=[n for _,n in sorted((keyaddr(n),n) for n in keys)]
    def read_addr(a,fn,at="latest"):
        return "0x"+node.read(a,fn,block=at)[-40:]
    verifier=read_addr(guard,"stageVerifier()")
    policy=read_addr(guard,"witnessPolicy()")
    source=read_addr(guard,"source()")
    require(keccak(node.code(guard))==h and keccak(node.code(asset))==asset_hash and
        keccak(node.code(verifier))==bootstrap["stageVerifierRuntimeKeccak"],"binding runtime pins")
    children={"registry":create_address(verifier,1),"principal":create_address(verifier,2),
        "milestone":create_address(reserves[5],1),"dao":create_address(reserves[6],1),
        "attestation":create_address(policy,1)}
    def state(at):
        return {"nonce":node.read(wallet,"nonce()",block=at),"owners":node.read(wallet,"getOwners()",block=at),
            "epoch":node.read(guard,"epoch()",block=at),"active":node.read(guard,"transactionActive()",block=at),
            "token":node.read(guard,"token()",block=at),"stage":node.read(guard,"genesisStage()",block=at),
            "manifest":node.read(guard,"genesisManifest()",block=at),"registryHash":node.read(guard,"registryHash()",block=at),
            "principal":node.read(reserves[0],"principal()",block=at),"attestation":node.read(policy,"attestation()",block=at),
            "policies":[node.read(reserves[5],"milestone()",block=at),node.read(reserves[6],"dao()",block=at)],
            "burnEnabled":node.read(asset,"burnEnabled()",block=at),"supply":node.read(asset,"totalSupply()",block=at),
            "balances":[node.read(asset,"balanceOf(address)",r,block=at) for r in [MARKETING,*reserves]],
            "children":{a:node.code(a,at) for a in children.values()},
            "parentNonces":{a:node.rpc("eth_getTransactionCount",[a,at]) for a in (verifier,policy,reserves[5],reserves[6])}}
    before=state("latest")
    require(before["nonce"]==word(0) and before["epoch"]==word(1) and before["token"]==addrword(ZERO) and
        before["burnEnabled"]==word(0) and before["active"]==word(0) and before["registryHash"]==word(0) and
        all(code=="0x" for code in before["children"].values()),"binding initial state")
    start=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    fields=[stage,plan,record,MARKETING,start,start+3600,1,0]
    def pack(values):
        digest=keccak(encode("string,uint256,address,bytes32,address,bytes32,address,bytes32,"+CONSENT,
            "CLIMB_V4_LOCAL_OPTIMIZED_GENESIS_CONSENT_V1",CHAIN,guard,h,wallet,keccak(node.code(wallet)),
            verifier,keccak(node.code(verifier)),tup(*values)))
        require(node.read(verifier,"consentDigest(address,"+CONSENT+")",guard,tup(*values))==digest,"unanimous digest")
        words=[]
        for n in sorted_keys:
            sig=signature(n,digest)
            words.extend(["0x"+sig[2:66],"0x"+sig[66:130],word(int(sig[130:132],16))])
        return words
    def data(values,proof):
        call=calldata(BIND,tup(*values),array(proof))
        require((len(call)-2)//2==740,"binding calldata length")
        return call
    def payload(call,count=3,nonce=0):
        digest=node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
            guard,0,call,0,0,0,0,ZERO,ZERO,nonce)
        if nonce==0:require(digest==safe_digest(wallet,guard,call),"independent Safe digest")
        q="0x"+"".join(signature(n,digest)[2:] for n in sorted_keys[:count])
        return calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
            guard,0,call,0,0,0,0,ZERO,ZERO,q)
    sigs=pack(fields);good=data(fields,sigs)
    wrong_record=fields.copy();wrong_record[2]=word(int(record,16)^1)
    wrong_epoch=fields.copy();wrong_epoch[6]=2
    wrong_nonce=fields.copy();wrong_nonce[7]=1
    wrong_marketing=fields.copy();wrong_marketing[3]=TEAM
    cases=[("reject-compact-binding-two-safe-signers",wallet,payload(good,2)),
        ("reject-compact-binding-missing-consent",wallet,payload(data(fields,sigs[:12]+[word(0)]*3))),
        ("reject-compact-binding-swapped-consent",wallet,payload(data(fields,sigs[3:6]+sigs[:3]+sigs[6:]))),
        ("reject-compact-binding-wrong-record",wallet,payload(data(wrong_record,pack(wrong_record)))),
        ("reject-compact-binding-wrong-epoch",wallet,payload(data(wrong_epoch,pack(wrong_epoch)))),
        ("reject-compact-binding-wrong-nonce",wallet,payload(data(wrong_nonce,pack(wrong_nonce)))),
        ("reject-compact-binding-wrong-marketing",wallet,payload(data(wrong_marketing,pack(wrong_marketing)))),
        ("reject-compact-binding-trailing-calldata",wallet,payload(good+"00")),
        ("reject-compact-binding-direct-call",guard,good)]
    for label,target,call in cases:
        denied=node.send(label,relayer,call,target,expected_status="0x0")
        after=state(denied["blockNumber"])
        require(after==before,"binding denial rollback "+label)
        node.rows[-1]["rollback"]={"before":before,"after":after}
    # Fault injection only on the owned synthetic Anvil. Appending an unreachable
    # byte preserves the witness policy getters but changes its authenticated hash.
    # The controller checks this pin after registry/principal/governance creation.
    node.check()
    original_policy=node.code(policy)
    altered_policy=original_policy+"00"
    require(keccak(original_policy)==node.read(guard,"witnessPolicyHash()"),"original witness policy pin")
    try:
        node.rpc("anvil_setCode",[policy,altered_policy])
        require(node.code(policy)==altered_policy and state("latest")==before,"fault injection altered binding state")
        failed=node.send("reject-compact-binding-late-witness-pin",relayer,payload(good),wallet,expected_status="0x0")
        after_fault=state(failed["blockNumber"])
        require(after_fault==before,"late binding rollback")
        # Use nested call frames rather than opcode counts: Anvil's default
        # struct logger may omit reverted child execution steps.
        trace=node.rpc("debug_traceTransaction",[failed["transactionHash"],{"tracer":"callTracer"}])
        def frames(frame):
            yield frame
            for child in frame.get("calls",[]):
                yield from frames(child)
        all_frames=list(frames(trace))
        expected={children[k] for k in ("registry","principal","milestone","dao")}
        created={str(f.get("to","")).lower() for f in all_frames
            if f.get("type","").upper()=="CREATE" and not f.get("error")}
        error_selector=keccak("0x"+b"InvalidConfig()".hex())[:10]
        guard_failures=[f for f in all_frames if str(f.get("to","")).lower()==guard and
            str(f.get("input","")).lower()==good.lower() and f.get("error") and
            str(f.get("output","")).lower()==error_selector]
        print("V4_COMPACT_LATE_FAULT_TRACE",json.dumps({
            "expectedCreates":sorted(expected),"observedCreates":sorted(created),
            "guardPinFailureFrames":len(guard_failures),"rootError":trace.get("error"),
            "frameTypes":[f.get("type") for f in all_frames]},sort_keys=True),flush=True)
        require(expected.issubset(created) and len(guard_failures)==1 and trace.get("error"),
            "late fault did not prove exact ancillary creation and controller pin rejection")
        node.rows[-1]["rollback"]={"before":before,"after":after_fault}
        node.rows[-1]["rawFaultTrace"]=trace
        node.rows[-1]["localFaultInjection"]={"target":policy,"originalRuntimeKeccak":keccak(original_policy),
            "alteredRuntimeKeccak":keccak(altered_policy),"createdBeforeRollback":sorted(expected),
            "controllerRevertSelector":error_selector,
            "kind":"APPENDED_UNREACHABLE_BYTE_WITNESS_PIN"}
    finally:
        node.rpc("anvil_setCode",[policy,original_policy])
    require(node.code(policy)==original_policy and state("latest")==before,"fault restoration")
    receipt=node.send("compact-unanimous-genesis-binding",relayer,payload(good),wallet)
    at=receipt["blockNumber"]
    require(node.read(guard,"validateConfig()",block=at)=="0x" and node.read(wallet,"nonce()",block=at)==word(1) and
        node.read(wallet,"getOwners()",block=at)==before["owners"] and node.read(wallet,"getThreshold()",block=at)==word(3) and
        node.read(guard,"transactionActive()",block=at)==word(0),"bound Safe state")
    require(node.read(guard,"token()",block=at)==addrword(asset) and node.read(guard,"tokenHash()",block=at)==asset_hash and
        node.read(guard,"genesisStage()",block=at)==addrword(stage) and node.read(guard,"genesisManifest()",block=at)==record and
        node.read(asset,"burnEnabled()",block=at)==word(1),"bound token state")
    verify_balances(node,asset,reserves,at)
    for i,r in enumerate(reserves):
        require(node.read(guard,"reserveAddress(uint256)",i,block=at)==addrword(r) and
            node.read(guard,"reserveHash(uint256)",i,block=at)==rhash[i] and keccak(node.code(r,at))==rhash[i],"bound reserve identity")
    require(keccak(node.code(asset,at))==asset_hash,"bound token runtime")
    registry,principal,milestone,dao,attestation=[children[k] for k in ("registry","principal","milestone","dao","attestation")]
    calendar=node.read(reserves[0],"start()",block=at)
    commitment=legacy_commitment(asset,reserves[10])
    context=keccak(encode("string,bytes32[4]","CLIMB_V4_LOCAL_WITNESS_CONTEXT_V1",array([word(i) for i in (11,12,13,14)])))
    domain=keccak(encode("bytes32,bytes32,bytes32,uint256,address",
        keccak("0x"+b"EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)".hex()),
        keccak("0x"+b"CLIMB V4 Local Burn Aware Witness".hex()),keccak("0x"+b"1".hex()),CHAIN,attestation))
    descriptions={
        "registry":("V4SharedEvidenceLocal.sol","V4SharedEvidenceLocal",[addrword(asset),asset_hash,word(5)]),
        "principal":("V4CanonicalStakingLocal.sol","V4CanonicalStakePrincipalLocal",[addrword(asset),asset_hash,calendar,addrword(guard),h]),
        "milestone":("V4MilestoneLocal.sol","V4MilestoneLocal",[addrword(reserves[5]),rhash[5],addrword(REVIEWER),word(1000)]),
        "dao":("V4DaoAuthorizationLocal.sol","V4DaoAuthorizationLocal",[addrword(source),keccak(node.code(source,at)),addrword(asset),asset_hash,addrword(reserves[6]),rhash[6],word(1000)]),
        "attestation":("V4BurnAwareWitnessAttestationLocal.sol","V4BurnAwareWitnessAttestationLocal",
            [addrword(guard),addrword(reserves[10]),addrword(asset),h,asset_hash,rhash[10],commitment,context,domain])}
    hashes={}
    for role,(file,name,words) in descriptions.items():
        code=node.code(children[role],at);exact_template(creation(out,file,name),code,words);hashes[role]=keccak(code)
    require(node.read(guard,"registry()",block=at)==addrword(registry) and node.read(guard,"registryHash()",block=at)==hashes["registry"] and
        node.read(registry,"memberCount()",block=at)==word(5),"registry pin/count")
    for i,r in enumerate(reserves):
        require(node.read(registry,"memberHash(address)",r,block=at)==(rhash[i] if i in (1,2,5,6,8) else word(0)),"registry membership")
    require(node.read(reserves[0],"principal()",block=at)==addrword(principal) and
        node.read(reserves[0],"principalHash()",block=at)==hashes["principal"] and
        node.read(reserves[0],"checkPins()",block=at)=="0x" and node.read(principal,"totalLiability()",block=at)==word(0),"staking binding")
    for role,i in (("milestone",5),("dao",6)):
        r=reserves[i]
        require(node.read(r,role+"()",block=at)==addrword(children[role]) and
            node.read(r,"policyHash()",block=at)==hashes[role] and node.read(guard,role+"Hash()",block=at)==hashes[role] and
            node.read(r,"registry()",block=at)==addrword(registry) and node.read(r,"registryHash()",block=at)==hashes["registry"] and
            node.read(children[role],"spent()",block=at)==word(0),"governance binding "+role)
    require(node.read(reserves[5],"dao()",block=at)==addrword(ZERO) and node.read(reserves[6],"milestone()",block=at)==addrword(ZERO),"specialized policy isolation")
    require(node.read(policy,"attestation()",block=at)==addrword(attestation) and
        node.read(policy,"attestationHash()",block=at)==hashes["attestation"] and
        node.read(reserves[10],"active()",block=at)==word(0) and node.read(reserves[10],"paid()",block=at)==word(0),"witness binding/legacy sealed")
    for i,n in enumerate((0x45678,0x56789,0x67890)):
        require(node.read(attestation,"witnesses(uint256)",i,block=at)==addrword(keyaddr(n)),"witness order")
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,at) for a in [wallet,guard,asset,stage,*reserves,*children.values()]}
    # Check holder movement via non-persistent calls, without changing allocations.
    require(node.rpc("eth_call",[{"from":MARKETING,"to":asset,"data":calldata("transfer(address,uint256)",relayer,1)},at])==word(1),"enabled holder transfer")
    require(node.rpc("eth_call",[{"from":MARKETING,"to":asset,"data":calldata("burn(uint256)",1)},at])=="0x","enabled holder burn")
    after=state(at)
    replay=fields.copy();replay[7]=1
    denied=node.send("reject-compact-binding-replay",relayer,payload(data(replay,pack(replay)),nonce=1),wallet,expected_status="0x0")
    require(state(denied["blockNumber"])==after,"binding replay rollback")
    node.rows[-1]["rollback"]={"before":after,"after":state(denied["blockNumber"])}
    verify_balances(node,asset,reserves,denied["blockNumber"])
    return {"bindingGas":int(receipt["gasUsed"],16),"bindingBlock":at,"token":asset,"record":record,
        "ancillaryAddresses":children,"ancillaryRuntimeKeccak":hashes,"safeNonce":1,"burnEnabled":True,
        "holderTransferSimulationPassed":True,"holderBurnSimulationPassed":True,"legacyReserveInactive":True,
        "lateWitnessPinRollbackVerified":True,"expectedReverts":11,"transactionCount":12}

def run(root,node,bootstrap,genesis,directory):
    offset=len(node.rows);receipts=directory/"compact-binding-receipts.json"
    try:
        report=execute(node,root/"out",bootstrap,genesis)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
    require(len(node.rows)-offset==12,"compact binding receipt count")
    report.update({"schema":"climb-v4-local-compact-binding-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_BINDING_AND_READ_ONLY_MOVEMENT_CHECKS","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-binding-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_BINDING_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
