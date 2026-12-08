"""Synthetic post-governance staking on the same bound compact Safe, chain 31337 only."""
import copy
import hashlib
import json
from successor_local_receipts import (require,keccak,encode,calldata,word,addrword,keyaddr,signature,
    CHAIN,ZERO,MARKETING,REVIEWER)

def execute(node,bootstrap,genesis,binding,rotation,governance):
    node.check()
    guard,wallet,asset=bootstrap["guard"],bootstrap["wallet"],genesis["token"]
    reserves=genesis["reserveAddresses"]
    rewards=reserves[0]
    children=binding["ancillaryAddresses"]
    principal=children["principal"]
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    holders=[MARKETING,relayer,deployer]
    stakers=[relayer,deployer]
    keys=sorted([0x12345,0x23456,0x34567,0x45679,0x78901],key=keyaddr)
    keys=sorted([0x89012,*keys[1:3]],key=keyaddr)
    month,epoch,budget,total=1,2,101,500
    amounts=[400,100]
    payouts=[budget*a//total for a in amounts]
    z=word(0)
    def now():
        return int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    start=int(node.read(principal,"start()"),16)
    enroll=start+month*30*86400
    close=enroll+30*86400
    require(now()<enroll and int(node.read(principal,"close(uint256)",month),16)==close,"future monthly cohort")
    cap=106666666560000*(month+1)//48-106666666560000*month//48
    require(int(node.read(rewards,"cap(uint256)",month),16)==cap and budget<cap,"finite cohort cap")
    action=keccak(encode("uint256,address,address,address,address,address,uint256,uint256,uint256,uint256",
        CHAIN,rewards,asset,principal,guard,REVIEWER,month,budget,total,epoch))
    require(node.read(rewards,"digest(uint256,uint256,uint256,uint256)",month,budget,total,epoch)==action,"independent reward digest")
    schedule_id=keccak(encode("uint256,bytes32",0,action))
    base=governance["finalState"]
    def state(at):
        def get(a,fn,*args):
            return node.read(a,fn,*args,block=at)
        def num(a,fn,*args):
            return int(get(a,fn,*args),16)
        require(get(guard,"validateConfig()")=="0x" and get(guard,"epoch()")==word(epoch) and
            get(wallet,"getOwners()")==rotation["finalState"]["owners"] and get(wallet,"getThreshold()")==word(3) and
            get(guard,"transactionActive()")==z and get(guard,"token()")==addrword(asset) and
            get(asset,"burnEnabled()")==word(1),"bound Safe state")
        require(get(rewards,"checkPins()")=="0x" and get(rewards,"principal()")==addrword(principal) and
            get(guard,"registryHash()")==binding["ancillaryRuntimeKeccak"]["registry"],"staking bindings")
        require(keccak(node.code(guard,at))==bootstrap["guardRuntimeKeccak"] and
            keccak(node.code(asset,at))==genesis["tokenRuntimeKeccak"],"guard/token runtime")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==genesis["reserveRuntimeKeccak"][i],"reserve runtime")
        for role,a in children.items():
            require(keccak(node.code(a,at))==binding["ancillaryRuntimeKeccak"][role],"ancillary runtime")
        require(get(reserves[10],"active()")==z and get(reserves[10],"paid()")==z,"legacy reserve sealed")
        require([num(children[k],"spent()") for k in ("milestone","dao")]==base["spent"] and
            [get(children["registry"],"consumed(bytes32)",e) for e in (governance["sharedEvidence"],governance["uniqueEvidence"])]==base["registry"],
            "governance evidence and spend unchanged")
        return {"nonce":num(wallet,"nonce()"),"supply":num(asset,"totalSupply()"),"burned":num(asset,"totalBurned()"),
            "holders":[num(asset,"balanceOf(address)",a) for a in holders],
            "reserves":[num(asset,"balanceOf(address)",a) for a in reserves],
            "principalBalance":num(asset,"balanceOf(address)",principal),"liability":num(principal,"totalLiability()"),
            "stakes":[num(principal,"stakeOf(uint256,address)",month,a) for a in stakers],
            "totalStaked":num(principal,"totalStaked(uint256)",month),
            "withdrawn":[get(principal,"withdrawn(uint256,address)",month,a) for a in stakers],
            "allowances":[num(asset,"allowance(address,address)",a,principal) for a in stakers],
            "approval":num(rewards,"approvalUntil(bytes32)",action),
            "schedule":get(guard,"schedules(bytes32)",schedule_id),
            "batch":get(rewards,"batches(uint256)",month),
            "committed":num(rewards,"committed()"),"paid":num(rewards,"paid()"),
            "claimed":[get(rewards,"claimed(uint256,address)",month,a) for a in stakers]}
    initial=state("latest")
    require(initial=={"nonce":base["nonce"],"supply":base["supply"],"burned":base["burned"],"holders":base["holders"],
        "reserves":base["reserves"],"principalBalance":0,"liability":0,"stakes":[0,0],"totalStaked":0,
        "withdrawn":[z,z],"allowances":[0,0],"approval":0,"schedule":encode("uint256,uint256,uint8",0,0,0),
        "batch":encode("uint256,uint256,uint256,bytes32",0,0,0,z),"committed":0,"paid":0,"claimed":[z,z]},
        "staking initial state")
    last=initial
    count=0
    denied=0
    def tx(label,sender,target,data,ok=True,safe=False,at=None,change=None):
        nonlocal last,count,denied
        before=state("latest")
        require(before==last,"staking state continuity")
        if safe:
            digest=node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
                target,0,data,0,0,0,0,ZERO,ZERO,before["nonce"])
            sigs="0x"+"".join(signature(k,digest)[2:] for k in keys)
            data=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
                target,0,data,0,0,0,0,ZERO,ZERO,sigs)
            target=wallet
        receipt=node.send(label,sender,data,target,expected_status="0x1" if ok else "0x0",next_timestamp=at)
        expected=copy.deepcopy(before)
        if ok:
            if safe:expected["nonce"]+=1
            if change:change(expected,int(node.rows[-1]["block"]["timestamp"],16))
        after=state(receipt["blockNumber"])
        require(after==expected,"staking exact transition "+label)
        require(sum(after["holders"])+sum(after["reserves"])+after["principalBalance"]==after["supply"] and
            after["liability"]==after["principalBalance"],"principal and supply conservation")
        node.rows[-1]["stakingState"]={"before":before,"after":after}
        last=after;count+=1;denied+=int(not ok)
    def advance(target,fn,kind):
        # Bounded timestamp jumps with actual rejected transactions, not empty blocks.
        steps=0
        while target-now()>9*86400:
            steps+=1
            require(steps<=4,"unexpected fixture time distance")
            tx("reject-compact-staking-"+kind+"-"+str(steps),relayer,principal,fn,False,at=now()+9*86400)
        return steps
    for i,a in enumerate(stakers):
        tx("compact-staking-approve-principal-"+str(i),a,asset,calldata("approve(address,uint256)",principal,amounts[i]),
            change=lambda s,t,i=i:s["allowances"].__setitem__(i,amounts[i]))
    stake_call=lambda i:calldata("stake(uint256,uint256)",month,amounts[i])
    tx("reject-compact-staking-before-enrollment",relayer,principal,stake_call(0),False)
    jumps_before=advance(enroll,stake_call(0),"pre-enrollment")
    def stake(s,t,i):
        a=amounts[i];s["stakes"][i]=a;s["totalStaked"]+=a;s["principalBalance"]+=a;s["liability"]+=a
        s["holders"][i+1]-=a;s["allowances"][i]-=a
    tx("compact-staking-deposit-0",relayer,principal,stake_call(0),at=enroll,change=lambda s,t:stake(s,t,0))
    tx("compact-staking-deposit-1",deployer,principal,stake_call(1),change=lambda s,t:stake(s,t,1))
    tx("reject-compact-staking-repeat-deposit",relayer,principal,stake_call(0),False)
    withdraw=calldata("withdraw(uint256)",month)
    tx("reject-compact-staking-early-withdraw",relayer,principal,withdraw,False)
    jumps_close=advance(close,withdraw,"pre-close")
    def return_principal(s,t,i):
        a=amounts[i];s["withdrawn"][i]=word(1);s["liability"]-=a;s["principalBalance"]-=a;s["holders"][i+1]+=a
    tx("compact-staking-withdraw-0",relayer,principal,withdraw,at=close,change=lambda s,t:return_principal(s,t,0))
    tx("compact-staking-withdraw-1",deployer,principal,withdraw,change=lambda s,t:return_principal(s,t,1))
    tx("reject-compact-staking-withdraw-replay",relayer,principal,withdraw,False)
    def schedule(ok,tag,change=None):
        t=now()
        tx(tag,relayer,guard,calldata("schedule(uint256,bytes32,uint256,uint256,uint256)",0,action,epoch,t,t+3600),
            ok,safe=True,change=change)
    schedule(False,"reject-compact-staking-schedule-unapproved")
    approve=lambda b,e:calldata("approve(uint256,uint256,uint256,uint256)",month,b,total,e)
    tx("reject-compact-staking-unauthorized-reviewer",relayer,rewards,approve(budget,epoch),False)
    node.rpc("anvil_setBalance",[REVIEWER,hex(10**18)])
    node.rpc("anvil_impersonateAccount",[REVIEWER])
    try:
        tx("reject-compact-staking-over-cap",REVIEWER,rewards,approve(cap+1,epoch),False)
        tx("reject-compact-staking-stale-epoch",REVIEWER,rewards,approve(budget,1),False)
        tx("compact-staking-reviewer-approve",REVIEWER,rewards,approve(budget,epoch),
            change=lambda s,t:s.update(approval=close+30*86400))
    finally:
        node.rpc("anvil_stopImpersonatingAccount",[REVIEWER])
    schedule(True,"compact-staking-schedule",lambda s,t:s.update(schedule=encode("uint256,uint256,uint8",epoch,t+2*86400,1)))
    ready=int(last["schedule"][66:130],16)
    def authorize(ok,tag,at=None,change=None):
        t=now() if at is None else at
        tx(tag,relayer,guard,calldata("authorizeStaking(uint256,uint256,uint256,uint256,uint256,uint256)",month,budget,total,epoch,t,t+3600),
            ok,safe=True,at=at,change=change)
    authorize(False,"reject-compact-staking-early-authorize")
    tx("reject-compact-staking-direct-authorize",relayer,rewards,
        calldata("authorize(uint256,uint256,uint256,uint256)",month,budget,total,epoch),False)
    def commit(s,t):
        s["committed"]=budget;s["batch"]=encode("uint256,uint256,uint256,bytes32",budget,total,0,action)
        s["schedule"]=s["schedule"][:130]+word(3)[2:]
    authorize(True,"compact-staking-authorize",at=ready,change=commit)
    authorize(False,"reject-compact-staking-authorize-replay")
    def claim(s,t,i):
        a=payouts[i];s["paid"]+=a;s["reserves"][0]-=a;s["holders"][i+1]+=a
        s["claimed"][i]=word(1);s["batch"]=encode("uint256,uint256,uint256,bytes32",budget,total,s["paid"],action)
    for i,a in enumerate(stakers):
        tx("compact-staking-claim-"+str(i),a,rewards,calldata("claim(uint256)",month),change=lambda s,t,i=i:claim(s,t,i))
    tx("reject-compact-staking-claim-replay",relayer,rewards,calldata("claim(uint256)",month),False)
    require(count==23+jumps_before+jumps_close and denied==11+jumps_before+jumps_close,"staking expected receipt counts")
    require(last["nonce"]==base["nonce"]+2 and last["liability"]==0 and last["principalBalance"]==0 and
        last["committed"]==budget and last["paid"]==sum(payouts) and budget-last["paid"]==1 and
        last["reserves"]==[base["reserves"][0]-sum(payouts),*base["reserves"][1:]],"staking final accounting")
    return {"transactionCount":count,"expectedReverts":denied,"month":month,"epoch":epoch,"cohortCap":cap,
        "principalReturnedBaseUnits":total,"budgetBaseUnits":budget,"rewardPaidBaseUnits":sum(payouts),
        "unpaidBudgetBaseUnits":budget-sum(payouts),"initialSafeNonce":base["nonce"],"finalSafeNonce":last["nonce"],
        "timeAdvanceDenials":jumps_before+jumps_close,"action":action,"scheduleId":schedule_id,
        "initialState":initial,"finalState":last,"legacyReserveInactive":True,"syntheticReviewerImpersonation":True}

def run(node,bootstrap,genesis,binding,rotation,governance,directory):
    offset=len(node.rows)
    receipts=directory/"compact-staking-receipts.json"
    try:
        report=execute(node,bootstrap,genesis,binding,rotation,governance)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
    require(len(node.rows)-offset==report["transactionCount"],"staking receipt count")
    report.update({"schema":"climb-v4-local-compact-staking-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_POSTGOVERNANCE_STAKING_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-staking-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_STAKING_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
