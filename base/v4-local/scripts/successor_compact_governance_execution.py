"""Synthetic actual bound compact governance after owner rotation; no real funds."""
import copy
import hashlib
import json
from successor_local_receipts import (require,keccak,encode,calldata,word,addrword,array,tup,
    keyaddr,signature,CHAIN,ZERO,MARKETING,REVIEWER,VOTERS)

M="(bytes32,bytes32,address,uint256,uint256,uint256,uint256,bytes32)"
D="(address,uint256,bytes32,uint256,uint256,uint256,bytes32)"

def execute(node,bootstrap,genesis,binding,holder,rotation):
    node.check()
    guard,wallet,asset=bootstrap["guard"],bootstrap["wallet"],genesis["token"]
    reserves=genesis["reserveAddresses"]
    addresses=binding["ancillaryAddresses"]
    milestone,dao,registry=[addresses[k] for k in ("milestone","dao","registry")]
    source="0x"+node.read(guard,"source()")[-40:]
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    keys=sorted([0x12345,0x23456,0x34567,0x45679,0x78901],key=keyaddr)
    keys=sorted([0x89012,*keys[1:3]],key=keyaddr)
    epoch=2
    def now():
        return int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    def tag(s):
        return keccak("0x"+("CLIMB_V4_LOCAL_COMPACT_GOVERNANCE_"+s).encode().hex())
    shared,unique=tag("shared"),tag("unique")
    mid=tag("milestone")
    deadline=now()+8*86400
    m=tup(mid,shared,relayer,100,epoch,0,deadline,tag("m-salt"))
    d1=tup(deployer,200,shared,epoch,0,deadline,tag("collision-salt"))
    d2=tup(deployer,200,unique,epoch,0,deadline,tag("dao-salt"))
    actions=[keccak(encode("uint256,address,address,address,"+M,CHAIN,milestone,reserves[5],REVIEWER,m))]
    for d in (d1,d2):
        actions.append(keccak(encode("uint256,address,address,address,address,"+D,CHAIN,dao,source,asset,reserves[6],d)))
    require(len(set(actions))==3 and node.read(milestone,"digest("+M+")",m)==actions[0] and
        all(node.read(dao,"digest("+D+")",d)==a for d,a in zip((d1,d2),actions[1:])),"independent governance digests")
    schedule_ids=[keccak(encode("uint256,bytes32",p,a)) for p,a in zip((5,6,6),actions)]
    def state(at):
        require(node.read(guard,"validateConfig()",block=at)=="0x" and
            node.read(guard,"epoch()",block=at)==word(epoch) and
            node.read(wallet,"getOwners()",block=at)==rotation["finalState"]["owners"] and
            node.read(wallet,"getThreshold()",block=at)==word(3) and
            node.read(guard,"transactionActive()",block=at)==word(0),"postrotation Safe configuration")
        require(node.read(guard,"token()",block=at)==addrword(asset) and
            node.read(asset,"burnEnabled()",block=at)==word(1) and
            node.read(guard,"registryHash()",block=at)==binding["ancillaryRuntimeKeccak"]["registry"],"bound identities")
        require(keccak(node.code(guard,at))==bootstrap["guardRuntimeKeccak"] and
            keccak(node.code(asset,at))==genesis["tokenRuntimeKeccak"],"guard/token runtime")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==genesis["reserveRuntimeKeccak"][i],"reserve runtime")
        for role,a in addresses.items():
            require(keccak(node.code(a,at))==binding["ancillaryRuntimeKeccak"][role],"ancillary runtime")
        require(node.read(reserves[10],"active()",block=at)==word(0) and
            node.read(reserves[10],"paid()",block=at)==word(0),"legacy sealed")
        require(node.read(reserves[5],"dao()",block=at)==addrword(ZERO) and
            node.read(reserves[6],"milestone()",block=at)==addrword(ZERO),"specialized role isolation")
        return {"nonce":int(node.read(wallet,"nonce()",block=at),16),
            "supply":int(node.read(asset,"totalSupply()",block=at),16),
            "burned":int(node.read(asset,"totalBurned()",block=at),16),
            "holders":[int(node.read(asset,"balanceOf(address)",a,block=at),16) for a in (MARKETING,relayer,deployer)],
            "reserves":[int(node.read(asset,"balanceOf(address)",a,block=at),16) for a in reserves],
            "spent":[int(node.read(a,"spent()",block=at),16) for a in (milestone,dao)],
            "approval":node.read(milestone,"approvals(bytes32)",actions[0],block=at),
            "usedMilestone":node.read(milestone,"usedMilestone(bytes32)",mid,block=at),
            "milestoneEvidence":node.read(milestone,"usedEvidence(bytes32)",shared,block=at),
            "daoConsumed":[node.read(dao,"consumed(bytes32)",a,block=at) for a in actions[1:]],
            "daoEvidence":[node.read(dao,"usedEvidence(bytes32)",e,block=at) for e in (shared,unique)],
            "registry":[node.read(registry,"consumed(bytes32)",e,block=at) for e in (shared,unique)],
            "proposalEvidence":[node.read(registry,"evidenceForProposal(address,bytes32)",reserves[p],a,block=at)
                for p,a in zip((5,6,6),actions)],
            "schedules":[node.read(guard,"schedules(bytes32)",a,block=at) for a in schedule_ids],
            "ballots":[node.read(source,"ballots(bytes32)",a,block=at) for a in actions[1:]],
            "voted":[node.read(source,"voted(bytes32,address)",a,VOTERS[1],block=at) for a in actions[1:]]}
    initial=state("latest")
    z=word(0)
    require(initial=={"nonce":5,"supply":holder["finalSupply"],"burned":100,
        "holders":holder["finalState"]["balances"],"reserves":holder["finalState"]["reserveBalances"],
        "spent":[0,0],"approval":encode("uint256,uint8",0,0),"usedMilestone":z,"milestoneEvidence":z,
        "daoConsumed":[z,z],"daoEvidence":[z,z],"registry":[encode("address,bytes32",ZERO,z)]*2,
        "proposalEvidence":[z]*3,"schedules":[encode("uint256,uint256,uint8",0,0,0)]*3,
        "ballots":[encode("address,uint256,uint256,uint256,bool",ZERO,0,0,0,"false")]*2,"voted":[z,z]},"governance initial state")
    require(node.read(guard,"recipientAllowed(address)",relayer)==word(1) and
        node.read(guard,"recipientAllowed(address)",deployer)==word(1),"eligible fixture recipients")
    last=initial
    def tx(label,sender,target,data,ok=True,safe=False,at=None,change=None):
        nonlocal last
        before=state("latest")
        require(before==last,"governance chain state continuity")
        if safe:
            digest=node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
                target,0,data,0,0,0,0,ZERO,ZERO,before["nonce"])
            sigs="0x"+"".join(signature(k,digest)[2:] for k in keys)
            data=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
                target,0,data,0,0,0,0,ZERO,ZERO,sigs)
            target=wallet
        receipt=node.send(label,sender,data,target,expected_status="0x1" if ok else "0x0",next_timestamp=at)
        after=state(receipt["blockNumber"])
        expected=copy.deepcopy(before)
        if ok:
            if safe:expected["nonce"]+=1
            if change:change(expected,int(node.rows[-1]["block"]["timestamp"],16))
        require(after==expected,"governance state transition "+label)
        require(sum(after["holders"])+sum(after["reserves"])==after["supply"],"governance supply conservation")
        node.rows[-1]["governanceState"]={"before":before,"after":after}
        last=after
    def schedule(i):
        t=now()
        tx("compact-governance-schedule-"+str(i),relayer,guard,
            calldata("schedule(uint256,bytes32,uint256,uint256,uint256)",(5,6,6)[i],actions[i],epoch,t,t+3600),safe=True,
            change=lambda s,stamp:s["schedules"].__setitem__(i,encode("uint256,uint256,uint8",epoch,stamp+2*86400,1)))
    def pay(i,ok=True,at=None,direct=False,label=None,change=None):
        t=now() if at is None else at
        sig="payMilestone("+M+",uint256,uint256)" if i==0 else "payDao("+D+",uint256,uint256)"
        tx(label or "compact-governance-pay-"+str(i),relayer,guard,calldata(sig,(m,d1,d2)[i],t,t+3600),
            ok=ok,safe=not direct,at=at,change=change)
    def milestone_payment(s,stamp):
        s["spent"][0]=100;s["reserves"][5]-=100;s["holders"][1]+=100
        s["approval"]=s["approval"][:66]+word(3)[2:];s["usedMilestone"]=word(1);s["milestoneEvidence"]=word(1)
        s["registry"][0]=encode("address,bytes32",reserves[5],actions[0])
        s["proposalEvidence"][0]=shared
        s["schedules"][0]=s["schedules"][0][:130]+word(3)[2:]
    def dao_payment(s,stamp):
        s["spent"][1]=200;s["reserves"][6]-=200;s["holders"][2]+=200
        s["daoConsumed"][1]=word(1);s["daoEvidence"][1]=word(1)
        s["registry"][1]=encode("address,bytes32",reserves[6],actions[2])
        s["proposalEvidence"][2]=unique
        s["schedules"][2]=s["schedules"][2][:130]+word(3)[2:]
    # Impersonation is strictly a fixture for addresses with no production keys.
    actors=[REVIEWER,*VOTERS]
    for actor in actors:
        node.rpc("anvil_setBalance",[actor,hex(10**18)])
        node.rpc("anvil_impersonateAccount",[actor])
    try:
        pay(0,False,direct=True,label="reject-compact-governance-direct-pay")
        tx("reject-compact-governance-unauthorized-reviewer",relayer,milestone,calldata("approve("+M+")",m),False)
        tx("compact-governance-reviewer-approve",REVIEWER,milestone,calldata("approve("+M+")",m),
            change=lambda s,stamp:s.update(approval=encode("uint256,uint8",stamp,1)))
        schedule(0)
        pay(0,False,label="reject-compact-governance-early-milestone")
        for i in (0,1):
            a=actions[i+1]
            tx("compact-governance-propose-"+str(i),VOTERS[0],source,calldata("propose(bytes32)",a),
                change=lambda s,stamp,i=i:s["ballots"].__setitem__(i,encode("address,uint256,uint256,uint256,bool",VOTERS[0],stamp+86400,0,0,"false")))
            def vote(s,stamp,i=i):
                s["ballots"][i]=s["ballots"][i][:130]+word(2)[2:]+s["ballots"][i][194:]
                s["voted"][i]=word(1)
            tx("compact-governance-vote-"+str(i),VOTERS[1],source,calldata("vote(bytes32,bool)",a,"true"),change=vote)
            if i==0:
                tx("reject-compact-governance-double-vote",VOTERS[1],source,calldata("vote(bytes32,bool)",a,"true"),False)
        schedule(1)
        schedule(2)
        ready=max(int(v[66:130],16)+2*86400 for v in last["ballots"])
        require(ready>now() and ready<deadline,"governance delayed execution window")
        pay(0,at=ready,change=milestone_payment)
        pay(0,False,label="reject-compact-governance-milestone-replay")
        pay(1,False,label="reject-compact-governance-cross-pool-evidence")
        pay(2,change=dao_payment)
        pay(2,False,label="reject-compact-governance-dao-replay")
    finally:
        for actor in actors:node.rpc("anvil_stopImpersonatingAccount",[actor])
    require(last["nonce"]==10 and last["spent"]==[100,200] and last["daoConsumed"]==[z,word(1)] and
        last["schedules"][1][-64:]==word(1)[2:] and last["proposalEvidence"]==[shared,z,unique],"governance final accounting")
    return {"transactionCount":17,"expectedReverts":7,"initialSafeNonce":5,"finalSafeNonce":10,
        "epoch":2,"milestonePaidBaseUnits":100,"daoPaidBaseUnits":200,"crossPoolEvidenceRollbackVerified":True,
        "syntheticReviewerVoterImpersonation":True,"legacyReserveInactive":True,
        "actions":actions,"scheduleIds":schedule_ids,"sharedEvidence":shared,"uniqueEvidence":unique,
        "initialState":initial,"finalState":last}

def run(node,bootstrap,genesis,binding,holder,rotation,directory):
    offset=len(node.rows)
    receipts=directory/"compact-governance-receipts.json"
    try:
        report=execute(node,bootstrap,genesis,binding,holder,rotation)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
    require(len(node.rows)-offset==17,"compact governance receipt count")
    report.update({"schema":"climb-v4-local-compact-governance-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_POSTROTATION_GOVERNANCE_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-governance-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_GOVERNANCE_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
