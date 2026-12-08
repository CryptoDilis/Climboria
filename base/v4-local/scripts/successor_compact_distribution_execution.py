"""Bound compact distribution policy on a separate synthetic poststaking snapshot branch."""
import copy
import hashlib
import json
from successor_local_receipts import (require,keccak,encode,calldata,word,addrword,keyaddr,signature,
    CHAIN,ZERO,MARKETING)

def execute(node,bootstrap,genesis,binding,rotation,governance,staking):
    node.check()
    guard,wallet,asset=bootstrap["guard"],bootstrap["wallet"],genesis["token"]
    reserves=genesis["reserveAddresses"]
    children=binding["ancillaryAddresses"]
    registry=children["registry"]
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    keys=sorted([0x12345,0x23456,0x34567,0x45679,0x78901],key=keyaddr)
    keys=sorted([0x89012,*keys[1:3]],key=keyaddr)
    epoch=2
    z=word(0)
    base=staking["finalState"]
    pools=(1,2,8)
    def now():
        return int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    start=int(node.read(reserves[1],"start()"),16)
    month=(now()-start)//(30*86400)
    require(month==2 and now()+3*86400<start+3*30*86400,"distribution fixture month")
    caps=[71111111040000//48,53333333280000//48,2*3111111108000]
    initial_spent=[0,0,3111111108000]
    def tag(s):
        return keccak("0x"+("CLIMB_V4_LOCAL_COMPACT_DISTRIBUTION_"+s).encode().hex())
    # The duplicate evidence is proposed before either pool consumes it.
    # A separately scheduled marketing proposal exceeds remaining credit after payment.
    shared,distinct,marketing,over,cancelled=[tag(s) for s in ("shared","distinct","marketing","over","cancelled")]
    specs=[
        (1,relayer,100,shared,tag("p1")),
        (2,deployer,200,shared,tag("collision")),
        (2,deployer,200,distinct,tag("p2")),
        (8,relayer,300,marketing,tag("p8")),
        (8,deployer,caps[2],over,tag("over")),
        (1,deployer,50,cancelled,tag("cancel"))]
    ids=[keccak(encode("uint256,address,address,uint256,address,uint256,bytes32,uint256,bytes32,uint256",
        CHAIN,reserves[p],asset,epoch,r,n,e,month,s,0)) for p,r,n,e,s in specs]
    evidence=[shared,distinct,marketing,over,cancelled]
    require(len(set(ids))==6 and len(set(evidence))==5,"distribution identities")
    def state(at):
        def get(a,fn,*args):return node.read(a,fn,*args,block=at)
        def num(a,fn,*args):return int(get(a,fn,*args),16)
        require(get(guard,"validateConfig()")=="0x" and get(guard,"epoch()")==word(epoch) and
            get(wallet,"getOwners()")==rotation["finalState"]["owners"] and get(wallet,"getThreshold()")==word(3) and
            get(guard,"transactionActive()")==z and get(guard,"token()")==addrword(asset) and
            get(asset,"burnEnabled()")==word(1),"bound Safe configuration")
        require(keccak(node.code(guard,at))==bootstrap["guardRuntimeKeccak"] and
            keccak(node.code(asset,at))==genesis["tokenRuntimeKeccak"],"guard/token runtime")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==genesis["reserveRuntimeKeccak"][i],"reserve runtime")
        for role,a in children.items():
            require(keccak(node.code(a,at))==binding["ancillaryRuntimeKeccak"][role],"ancillary runtime")
        require(get(guard,"registryHash()")==binding["ancillaryRuntimeKeccak"]["registry"] and
            get(reserves[10],"active()")==z and get(reserves[10],"paid()")==z,"legacy reserve remains inactive")
        require([num(children[k],"spent()") for k in ("milestone","dao")]==governance["finalState"]["spent"] and
            [get(registry,"consumed(bytes32)",e) for e in (governance["sharedEvidence"],governance["uniqueEvidence"])]==
            governance["finalState"]["registry"],"governance evidence preserved")
        require(num(children["principal"],"totalLiability()")==0 and num(asset,"balanceOf(address)",children["principal"])==0 and
            num(reserves[0],"committed()")==base["committed"] and num(reserves[0],"paid()")==base["paid"] and
            get(reserves[0],"batches(uint256)",staking["month"])==base["batch"],"staking state preserved")
        require(all(num(reserves[p],"monthNow()")==month for p in pools),"distribution month unchanged")
        return {"nonce":num(wallet,"nonce()"),"supply":num(asset,"totalSupply()"),"burned":num(asset,"totalBurned()"),
            "holders":[num(asset,"balanceOf(address)",a) for a in (MARKETING,relayer,deployer)],
            "reserves":[num(asset,"balanceOf(address)",a) for a in reserves],
            "budgets":[get(reserves[p],"snapshot()") for p in pools],
            "proposals":[get(reserves[p],"proposals(bytes32)",i) for (p,*_),i in zip(specs,ids)],
            "registry":[get(registry,"consumed(bytes32)",e) for e in evidence],
            "proposalEvidence":[get(registry,"evidenceForProposal(address,bytes32)",reserves[p],i) for (p,*_),i in zip(specs,ids)]}
    initial=state("latest")
    require(initial=={"nonce":base["nonce"],"supply":base["supply"],"burned":base["burned"],
        "holders":base["holders"],"reserves":base["reserves"],
        "budgets":[encode("uint256,uint256",s,c) for s,c in zip(initial_spent,caps)],
        "proposals":["0x"+"0"*(9*64)]*6,"registry":[encode("address,bytes32",ZERO,z)]*5,
        "proposalEvidence":[z]*6},"distribution initial state")
    last=initial
    def tx(label,target,data,ok=True,safe=False,at=None,change=None):
        nonlocal last
        before=state("latest")
        require(before==last,"distribution continuity")
        if safe:
            digest=node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
                target,0,data,0,0,0,0,ZERO,ZERO,before["nonce"])
            sigs="0x"+"".join(signature(k,digest)[2:] for k in keys)
            data=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
                target,0,data,0,0,0,0,ZERO,ZERO,sigs)
            target=wallet
        rc=node.send(label,relayer,data,target,expected_status="0x1" if ok else "0x0",next_timestamp=at)
        expected=copy.deepcopy(before)
        if ok:
            if safe:expected["nonce"]+=1
            if change:change(expected,int(node.rows[-1]["block"]["timestamp"],16))
        after=state(rc["blockNumber"])
        require(after==expected,"distribution exact transition "+label)
        require(sum(after["holders"])+sum(after["reserves"])==after["supply"],"distribution supply conservation")
        node.rows[-1]["distributionState"]={"before":before,"after":after}
        last=after
    def proposal(p,r,n,e,s,context=0):
        t=now()
        return calldata("proposeDistribution(uint256,address,uint256,bytes32,uint256,bytes32,uint256,uint256,uint256,uint256)",
            p,r,n,e,month,s,context,epoch,t,t+3600)
    def propose(i):
        p,r,n,e,s=specs[i]
        tx("compact-distribution-propose-"+str(i),guard,proposal(p,r,n,e,s),safe=True,
            change=lambda x,t:x["proposals"].__setitem__(i,encode("address,uint256,bytes32,uint256,uint256,uint256,uint256,bool,bool",
                r,n,e,month,epoch,0,t+2*86400,"false","false")))
    def cancel(i):
        p=specs[i][0];t=now()
        tx("compact-distribution-cancel-"+str(i),guard,calldata("cancelDistribution(uint256,bytes32,uint256,uint256,uint256)",p,ids[i],epoch,t,t+3600),
            safe=True,change=lambda x,t:x["proposals"].__setitem__(i,x["proposals"][i][:-64]+word(1)[2:]))
    def execute_one(i,ok=True,at=None,label=None):
        p,r,n,e,s=specs[i]
        def paid(x,t):
            k=pools.index(p)
            spent=int(x["budgets"][k][2:66],16)
            capacity=int(x["budgets"][k][66:130],16)
            x["budgets"][k]=encode("uint256,uint256",spent+n,capacity-n)
            x["reserves"][p]-=n;x["holders"][1 if r==relayer else 2]+=n
            x["proposals"][i]=x["proposals"][i][:-128]+word(1)[2:]+word(0)[2:]
            x["registry"][evidence.index(e)]=encode("address,bytes32",reserves[p],ids[i])
            x["proposalEvidence"][i]=e
        tx(label or "compact-distribution-execute-"+str(i),reserves[p],calldata("execute(bytes32)",ids[i]),ok,at=at,change=paid)
    tx("reject-compact-distribution-direct-proposal",reserves[1],
        calldata("propose(address,uint256,bytes32,uint256,bytes32,uint256)",relayer,100,shared,month,tag("direct"),0),False)
    tx("reject-compact-distribution-over-community-cap",guard,proposal(1,relayer,caps[0]+1,tag("cap"),tag("cap-salt")),False,safe=True)
    tx("reject-compact-distribution-ineligible-recipient",guard,proposal(2,MARKETING,1,tag("role"),tag("role-salt")),False,safe=True)
    tx("reject-compact-distribution-stale-context",guard,proposal(2,relayer,1,tag("context"),tag("context-salt"),2),False,safe=True)
    tx("reject-compact-distribution-governance-evidence",guard,proposal(1,relayer,1,governance["sharedEvidence"],tag("prior")),False,safe=True)
    for i in range(6):propose(i)
    execute_one(0,False,label="reject-compact-distribution-early")
    cancel(5)
    ready=max(int(p[2+6*64:2+7*64],16) for p in last["proposals"])
    require(ready>now(),"distribution delay")
    execute_one(0,at=ready)
    execute_one(1,False,label="reject-compact-distribution-cross-pool-evidence")
    execute_one(2)
    execute_one(3)
    execute_one(4,False,label="reject-compact-distribution-marketing-credit")
    execute_one(5,False,label="reject-compact-distribution-cancelled")
    execute_one(0,False,label="reject-compact-distribution-replay")
    cancel(4)
    require(last["nonce"]==base["nonce"]+8 and last["reserves"]==[
        v-{1:100,2:200,8:300}.get(i,0) for i,v in enumerate(base["reserves"])] and
        last["proposalEvidence"]==[shared,z,distinct,marketing,z,z],"distribution final accounting")
    return {"transactionCount":21,"expectedReverts":10,"epoch":epoch,"month":month,"poolIds":list(pools),
        "paidBaseUnits":[100,200,300],"initialSafeNonce":base["nonce"],"finalSafeNonce":last["nonce"],
        "crossPoolEvidenceRollbackVerified":True,"governanceEvidenceRejected":True,"marketingCreditLimitVerified":True,
        "legacyReserveInactive":True,"proposalIds":ids,"evidence":evidence,
        "initialState":initial,"finalState":last}

def run(node,bootstrap,genesis,binding,rotation,governance,staking,directory):
    node.check()
    offset=len(node.rows)
    anchor=node.rpc("eth_getBlockByNumber",["latest",False])
    require(anchor["hash"]==node.rows[-1]["block"]["hash"],"distribution branch anchor")
    snapshot=node.rpc("evm_snapshot",[])
    receipts=directory/"compact-distribution-receipts.json"
    try:
        report=execute(node,bootstrap,genesis,binding,rotation,governance,staking)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
        require(node.rpc("evm_revert",[snapshot]) is True,"restore synthetic branch snapshot")
        del node.rows[offset:]
        node.check()
        restored=node.rpc("eth_getBlockByNumber",["latest",False])
        require(restored["hash"]==anchor["hash"] and restored["number"]==anchor["number"] and
            restored["stateRoot"]==anchor["stateRoot"] and restored["timestamp"]==anchor["timestamp"],"distribution branch restoration")
    rows=json.loads(receipts.read_text())
    require(len(rows)==report["transactionCount"] and rows[0]["block"]["parentHash"]==anchor["hash"] and
        sum(r["receipt"]["status"]=="0x0" for r in rows)==report["expectedReverts"],"distribution receipt count/anchor")
    report.update({"schema":"climb-v4-local-compact-distribution-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_POSTSTAKING_SNAPSHOT_BRANCH_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "branchAnchor":{"blockHash":anchor["hash"],"blockNumber":anchor["number"],"stateRoot":anchor["stateRoot"],"timestamp":anchor["timestamp"]},
        "snapshotRestored":True,"receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-distribution-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_DISTRIBUTION_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
