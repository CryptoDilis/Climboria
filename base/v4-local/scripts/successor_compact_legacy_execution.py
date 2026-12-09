"""Exact synthetic legacy activation/claim on an isolated post-governance branch."""
import copy
import hashlib
import json
from successor_local_receipts import (require,keccak,encode,calldata,word,addrword,array,tup,keyaddr,signature,
    legacy_commitment,CHAIN,START,ZERO,MARKETING,RpcError)

T="(bytes32,bytes32,bytes32,uint64,uint256,uint256,uint256)"
C="(bytes32,uint64,address,uint256)"
ACTION="legacyAction("+T+",uint256,uint256,uint256,bool,bytes32[9])"

def execute(node,b,g,a,rotation,governance):
    node.check()
    guard,wallet,asset=b["guard"],b["wallet"],g["token"]
    reserves=g["reserveAddresses"];reserve=reserves[10]
    children=a["ancillaryAddresses"];attestation=children["attestation"]
    verifier="0x"+node.read(guard,"epochVerifier()")[-40:]
    policy="0x"+node.read(guard,"witnessPolicy()")[-40:]
    deployer,relayer=[x.lower() for x in node.rpc("eth_accounts",[])[:2]]
    keys=sorted([0x12345,0x23456,0x34567,0x45679,0x78901],key=keyaddr)
    keys=sorted([0x89012,*keys[1:3]],key=keyaddr)
    witness_keys=[0x45678,0x56789,0x67890]
    dest="0x"+format(0x20001,"040x")
    epoch=2;z=word(0)
    opens=START+8*86400;closes=START+20*86400
    claim=tup(word(1),99,dest,100)
    root=keccak(keccak(encode("uint256,address,address,bytes32,uint64,"+C,CHAIN,reserve,asset,word(7),100,claim)))
    terms=tup(root,word(7),word(8),100,opens,closes,100)
    badterms=tup(root,word(7),word(8),100,opens,closes,101)
    commitment=keccak(encode("string,uint256,address,address,"+T,
        "CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",CHAIN,reserve,asset,terms))
    require(commitment==legacy_commitment(asset,reserve)==node.read(reserve,"commitment()"),"exact genesis legacy commitment")
    def now():return int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    require(now()+2*86400+30<opens,"legacy window still ahead")
    def text_hash(s):return keccak("0x"+s.encode().hex())
    context=keccak(encode("string,bytes32[4]","CLIMB_V4_LOCAL_WITNESS_CONTEXT_V1",array([word(i) for i in (11,12,13,14)])))
    domain=keccak(encode("bytes32,bytes32,bytes32,uint256,address",
        text_hash("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
        text_hash("CLIMB V4 Local Burn Aware Witness"),text_hash("1"),CHAIN,attestation))
    attestation_digest=keccak("0x1901"+domain[2:]+keccak(encode("bytes32,bytes32,bytes32,bytes32,address,address,address",
        text_hash("LegacyAttestation(bytes32 contextHash,bytes32 commitment,bytes32 sealId,address controller,address asset,address reserve)"),
        context,commitment,word(8),guard,asset,reserve))[2:])
    require(node.read(attestation,"contextHash()")==context and node.read(attestation,"domainSeparator()")==domain and
        node.read(attestation,"digest(bytes32)",word(8))==attestation_digest,"independent attestation digest")
    for i,k in enumerate(witness_keys):
        require(node.read(attestation,"witnesses(uint256)",i)==addrword(keyaddr(k)) and
            node.read(guard,"witnessAllowed(address)",keyaddr(k))==word(1),"exact eligible synthetic witness")
    base=governance["finalState"]
    def state(at):
        def get(x,f,*args):return node.read(x,f,*args,block=at)
        def num(x,f,*args):return int(get(x,f,*args),16)
        require(get(guard,"validateConfig()")=="0x" and get(guard,"epoch()")==word(epoch) and
            get(wallet,"getOwners()")==rotation["finalState"]["owners"] and get(wallet,"getThreshold()")==word(3) and
            get(guard,"transactionActive()")==z and get(guard,"token()")==addrword(asset) and
            get(asset,"burnEnabled()")==word(1),"bound Safe")
        require(keccak(node.code(guard,at))==b["guardRuntimeKeccak"] and keccak(node.code(asset,at))==g["tokenRuntimeKeccak"],"runtime identity")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==g["reserveRuntimeKeccak"][i],"reserve runtime")
        for role,r in children.items():
            require(keccak(node.code(r,at))==a["ancillaryRuntimeKeccak"][role],"ancillary runtime")
        require(keccak(node.code(verifier,at))==get(guard,"epochVerifierHash()") and
            keccak(node.code(policy,at))==get(guard,"witnessPolicyHash()") and
            get(policy,"attestation()")==addrword(attestation) and get(policy,"attestationHash()")==a["ancillaryRuntimeKeccak"]["attestation"],
            "witness pins")
        require([num(children[k],"spent()") for k in ("milestone","dao")]==base["spent"] and
            [get(children["registry"],"consumed(bytes32)",e) for e in (governance["sharedEvidence"],governance["uniqueEvidence"])]==base["registry"],
            "governance state unchanged")
        require(num(children["principal"],"totalLiability()")==0 and num(asset,"balanceOf(address)",children["principal"])==0 and
            num(reserves[0],"committed()")==0 and num(reserves[0],"paid()")==0,"staking remains untouched")
        return {"nonce":num(wallet,"nonce()"),"supply":num(asset,"totalSupply()"),"burned":num(asset,"totalBurned()"),
            "holders":[num(asset,"balanceOf(address)",r) for r in (MARKETING,relayer,deployer)],
            "reserves":[num(asset,"balanceOf(address)",r) for r in reserves],"destination":num(asset,"balanceOf(address)",dest),
            "active":get(reserve,"active()"),"paid":num(reserve,"paid()"),"consumed":get(reserve,"consumed(bytes32)",word(1)),
            "terms":get(reserve,"terms()"),"tokenHash":get(reserve,"tokenHash()"),"schedule":get(guard,"legacySchedule()")}
    initial=state("latest")
    require(initial=={"nonce":base["nonce"],"supply":base["supply"],"burned":base["burned"],"holders":base["holders"],
        "reserves":base["reserves"],"destination":0,"active":z,"paid":0,"consumed":z,
        "terms":"0x"+"0"*448,"tokenHash":z,"schedule":encode("uint256,uint256,uint8",0,0,0)},"legacy initial state")
    last=initial
    def tx(label,target,data,ok=True,safe=False,at=None,change=None,count=3):
        nonlocal last
        before=state("latest");require(before==last,"legacy continuity")
        if safe:
            d=node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
                target,0,data,0,0,0,0,ZERO,ZERO,before["nonce"])
            sigs="0x"+"".join(signature(k,d)[2:] for k in keys[:count])
            data=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
                target,0,data,0,0,0,0,ZERO,ZERO,sigs);target=wallet
        receipt=node.send(label,relayer,data,target,expected_status="0x1" if ok else "0x0",next_timestamp=at)
        expected=copy.deepcopy(before)
        if ok:
            if safe:expected["nonce"]+=1
            if change:change(expected,int(node.rows[-1]["block"]["timestamp"],16))
        after=state(receipt["blockNumber"])
        require(after==expected,"legacy exact transition "+label)
        require(sum(after["holders"])+sum(after["reserves"])+after["destination"]==after["supply"] and
            after["supply"]+after["burned"]==888888888000000,"legacy supply conservation")
        node.rows[-1]["legacyState"]={"before":before,"after":after};last=after
    claim_sig="claim("+C+",bytes32[])"
    def claim_call(x=claim,proof="[]"):return calldata(claim_sig,x,proof)
    tx("reject-compact-legacy-inactive-claim",reserve,claim_call(),False)
    tx("reject-compact-legacy-direct-activation",reserve,calldata("activate("+T+")",terms),False)
    def action(t,execute,packed,from_,until,e=epoch):
        return calldata(ACTION,t,e,from_,until,"true" if execute else "false",array(packed))
    zeros=[z]*9
    tx("reject-compact-legacy-wrong-terms",guard,action(badterms,False,zeros,now(),now()+3600),False,True)
    tx("reject-compact-legacy-schedule-two-owners",guard,action(terms,False,zeros,now(),now()+3600),False,True,count=2)
    tx("compact-legacy-schedule",guard,action(terms,False,zeros,now(),now()+3600),True,True,
        change=lambda s,t:s.update(schedule=encode("uint256,uint256,uint8",epoch,t+2*86400,1)))
    ready=int(last["schedule"][66:130],16)
    require(ready<opens,"legacy activation before opening")
    def proofs(from_,until,e=epoch):
        d=keccak("0x1901"+domain[2:]+keccak(encode("bytes32,bytes32,uint256,uint256,uint256,uint256",
            text_hash("LegacyActivationAuthorization(bytes32 attestationDigest,uint256 epoch,uint256 readyAt,uint256 validAfter,uint256 validUntil)"),
            attestation_digest,e,ready,from_,until))[2:])
        require(node.read(verifier,"digest(address,bytes32,uint256,uint256,uint256,uint256)",attestation,word(8),e,ready,from_,until)==d,
            "independent activation digest")
        out=[]
        for k in witness_keys:
            s=signature(k,d)
            out.extend(["0x"+s[2:66],"0x"+s[66:130],word(int(s[130:132],16))])
        return out
    good=proofs(ready,ready+3600)
    tx("reject-compact-legacy-early-activation",guard,action(terms,True,good,ready,ready+3600),False,True)
    missing=good.copy();missing[8]=z
    tx("reject-compact-legacy-missing-witness",guard,action(terms,True,missing,ready,ready+3600),False,True,at=ready)
    swapped=good[3:6]+good[:3]+good[6:]
    tx("reject-compact-legacy-swapped-witness",guard,action(terms,True,swapped,ready,ready+3600),False,True)
    tx("reject-compact-legacy-stale-epoch-witness",guard,action(terms,True,proofs(ready,ready+3600,1),ready,ready+3600),False,True)
    def activated(s,t):
        s.update(active=word(1),terms=encode(T,terms),tokenHash=g["tokenRuntimeKeccak"],
            schedule=encode("uint256,uint256,uint8",epoch,ready,3))
    tx("compact-legacy-activate",guard,action(terms,True,good,ready,ready+3600),True,True,change=activated)
    # Each time-boundary observation starts with exactly the same valid, unused
    # claim and full remaining budget. No mined claim or storage override.
    boundary_anchor=node.rpc("eth_getBlockByNumber",["latest",False])
    require(boundary_anchor["hash"]==node.rows[-1]["block"]["hash"] and last["paid"]==0 and
        last["consumed"]==z and last["active"]==word(1) and last["destination"]==0,
        "unspent boundary anchor")
    boundary_checks=[]
    denial=keccak("0x"+b"Denied()".hex())[:10]
    for t,allowed in ((opens-1,False),(opens,True),(closes-1,True),(closes,False)):
        node.check()
        snapshot=node.rpc("evm_snapshot",[])
        try:
            node.rpc("evm_setNextBlockTimestamp",[t])
            node.rpc("evm_mine",[])
            block=node.rpc("eth_getBlockByNumber",["latest",False])
            require(int(block["timestamp"],16)==t and block["parentHash"]==boundary_anchor["hash"] and
                int(block["number"],16)==int(boundary_anchor["number"],16)+1 and not block["transactions"] and
                block["stateRoot"]==boundary_anchor["stateRoot"] and state("latest")==last,
                "boundary clock-only state")
            call={"from":relayer,"to":reserve,"data":claim_call()}
            try:
                output=node.rpc("eth_call",[call,block["number"]])
            except RpcError as e:
                require(not allowed and e.method=="eth_call" and isinstance(e.error,dict) and
                    e.error.get("code")==3 and e.error.get("data")==denial,"unexpected boundary denial")
                output=denial
            else:
                require(allowed and output=="0x","unexpected boundary acceptance")
            require(state("latest")==last and node.rpc("eth_getBlockByNumber",["latest",False])["hash"]==block["hash"],
                "read-only claim changed state")
            boundary_checks.append({"timestamp":t,"allowed":allowed,"output":output,
                "blockHash":block["hash"],"parentHash":block["parentHash"],"stateRoot":block["stateRoot"]})
        finally:
            require(node.rpc("evm_revert",[snapshot]) is True,"boundary snapshot restore")
            node.check()
            restored=node.rpc("eth_getBlockByNumber",["latest",False])
            require(all(restored[k]==boundary_anchor[k] for k in ("hash","number","stateRoot","timestamp")) and
                state("latest")==last,"boundary exact restoration")

    tx("reject-compact-legacy-activation-replay",guard,action(terms,True,good,ready,ready+3600),False,True)
    tx("reject-compact-legacy-before-open",reserve,claim_call(),False)
    tx("reject-compact-legacy-wrong-proof",reserve,claim_call(proof=array([word(42)])),False,at=opens)
    tx("reject-compact-legacy-wrong-destination",reserve,claim_call(tup(word(1),99,relayer,100)),False)
    tx("reject-compact-legacy-after-cutoff",reserve,claim_call(tup(word(1),101,dest,100)),False)
    def paid(s,t):
        s["paid"]=100;s["consumed"]=word(1);s["destination"]=100;s["reserves"][10]-=100
    tx("compact-legacy-claim",reserve,claim_call(),True,change=paid)
    tx("reject-compact-legacy-claim-replay",reserve,claim_call(),False)
    # Bounded clock advances preserve the receipt chain, even for rejected calls.
    tx("reject-compact-legacy-clock-advance",reserve,claim_call(),False,at=now()+9*86400)
    tx("reject-compact-legacy-closed-window",reserve,claim_call(tup(word(2),99,dest,1)),False,at=closes)
    require(last["nonce"]==base["nonce"]+2 and last["paid"]==last["destination"]==100 and last["consumed"]==word(1) and
        last["reserves"]==[*base["reserves"][:10],base["reserves"][10]-100],"legacy exact final accounting")
    return {"transactionCount":19,"expectedReverts":16,"epoch":epoch,"claimBudget":100,"paidBaseUnits":100,
        "initialSafeNonce":base["nonce"],"finalSafeNonce":last["nonce"],"commitment":commitment,"root":root,
        "attestationDigest":attestation_digest,"opensAt":opens,"closesAt":closes,"destination":dest,
        "syntheticWitnessOnly":True,"initialState":initial,"finalState":last,
        "claimWindowBoundaryChecks":{"scope":"LOCAL_READ_ONLY_UNSPENT_CLAIM","anchor":{"blockHash":boundary_anchor["hash"],
        "blockNumber":boundary_anchor["number"],"stateRoot":boundary_anchor["stateRoot"],"timestamp":boundary_anchor["timestamp"]},
        "inputKeccak":keccak(claim_call()),"observations":boundary_checks,"snapshotRestored":True,"authorization":False}}

def run(node,b,g,a,rotation,governance,directory):
    node.check();offset=len(node.rows)
    anchor=node.rpc("eth_getBlockByNumber",["latest",False])
    require(anchor["hash"]==node.rows[-1]["block"]["hash"],"legacy branch anchor")
    snapshot=node.rpc("evm_snapshot",[])
    receipts=directory/"compact-legacy-receipts.json"
    try:
        report=execute(node,b,g,a,rotation,governance)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
        require(node.rpc("evm_revert",[snapshot]) is True,"legacy snapshot restore")
        del node.rows[offset:];node.check()
        restored=node.rpc("eth_getBlockByNumber",["latest",False])
        require(all(restored[k]==anchor[k] for k in ("hash","number","stateRoot","timestamp")),"exact legacy anchor restoration")
    rows=json.loads(receipts.read_text())
    require(len(rows)==report["transactionCount"] and rows[0]["block"]["parentHash"]==anchor["hash"] and
        sum(r["receipt"]["status"]=="0x0" for r in rows)==report["expectedReverts"],"legacy receipt count/anchor")
    report.update({"schema":"climb-v4-local-compact-legacy-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_POSTGOVERNANCE_SNAPSHOT_BRANCH_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "branchAnchor":{"blockHash":anchor["hash"],"blockNumber":anchor["number"],"stateRoot":anchor["stateRoot"],"timestamp":anchor["timestamp"]},
        "snapshotRestored":True,"receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-legacy-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_LEGACY_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
