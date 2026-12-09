"""Actual compact fixed-beneficiary vesting after staking; only owned synthetic Anvil."""
import copy
import hashlib
import json
from successor_local_receipts import require,keccak,calldata,word,addrword,MARKETING,TEAM,ADVISOR

def execute(node,bootstrap,genesis,binding,rotation,governance,staking):
    node.check()
    guard,wallet,asset=bootstrap["guard"],bootstrap["wallet"],genesis["token"]
    reserves=genesis["reserveAddresses"]
    children=binding["ancillaryAddresses"]
    principal=children["principal"]
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    ids=(7,9)
    beneficiaries=(TEAM,ADVISOR)
    allocations=(88888888800000,17777777760000)
    z=word(0)
    base=staking["finalState"]
    start=int(node.read(reserves[7],"start()"),16)
    cliff=start+360*86400
    duration=1080*86400
    end=cliff+duration
    def vested(i,t):
        return allocations[i]*min(duration,max(0,t-cliff))//duration
    for i,p in enumerate(ids):
        r=reserves[p]
        require(node.read(r,"start()")==word(start) and node.read(r,"reserveId()")==word(p) and
            node.read(r,"beneficiary()")==addrword(beneficiaries[i]) and node.read(r,"allocation()")==word(allocations[i]) and
            node.read(r,"control()")==addrword(guard) and node.read(r,"controlHash()")==bootstrap["guardRuntimeKeccak"] and
            node.read(r,"token()")==addrword(asset),"vesting immutable identity")
        for t in (start,cliff-1,cliff,cliff+1,cliff+duration//2,end-1,end,end+86400):
            require(node.read(r,"vestedAt(uint256)",t)==word(vested(i,t)),"independent vesting curve")
    require(node.read(guard,"teamBeneficiary()")==addrword(TEAM) and node.read(guard,"advisorBeneficiary()")==addrword(ADVISOR) and
        node.read(guard,"vestingReleaseAllowed(address)",TEAM)==z and node.read(guard,"vestingReleaseAllowed(address)",ADVISOR)==z,
        "fixed beneficiaries and direct caller isolation")
    require(len({TEAM,ADVISOR,MARKETING,deployer,relayer,*reserves})==16,"distinct fixture accounts")
    def state(at):
        def get(a,fn,*args):return node.read(a,fn,*args,block=at)
        def num(a,fn,*args):return int(get(a,fn,*args),16)
        require(get(guard,"validateConfig()")=="0x" and get(guard,"epoch()")==word(2) and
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
            get(reserves[10],"active()")==z and get(reserves[10],"paid()")==z,"registry and legacy state")
        require([num(children[k],"spent()") for k in ("milestone","dao")]==governance["finalState"]["spent"] and
            [get(children["registry"],"consumed(bytes32)",e) for e in (governance["sharedEvidence"],governance["uniqueEvidence"])]==
            governance["finalState"]["registry"],"governance accounting preserved")
        require(num(principal,"totalLiability()")==0 and num(asset,"balanceOf(address)",principal)==0 and
            num(reserves[0],"committed()")==base["committed"] and num(reserves[0],"paid()")==base["paid"] and
            get(reserves[0],"batches(uint256)",staking["month"])==base["batch"],"staking accounting preserved")
        s={"nonce":num(wallet,"nonce()"),"supply":num(asset,"totalSupply()"),"burned":num(asset,"totalBurned()"),
            "holders":[num(asset,"balanceOf(address)",a) for a in (MARKETING,relayer,deployer)],
            "reserves":[num(asset,"balanceOf(address)",a) for a in reserves],
            "beneficiaries":[num(asset,"balanceOf(address)",a) for a in beneficiaries],
            "released":[num(reserves[p],"released()") for p in ids]}
        require(s["nonce"]==base["nonce"] and s["supply"]==base["supply"] and s["burned"]==base["burned"] and
            s["holders"]==base["holders"],"vesting cannot alter Safe nonce or holder supply")
        require(sum(s["holders"])+sum(s["reserves"])+sum(s["beneficiaries"])==s["supply"],"vesting supply conservation")
        return s
    initial=state("latest")
    require(initial["beneficiaries"]==[0,0] and initial["released"]==[0,0] and initial["reserves"]==base["reserves"],
        "vesting initial state")
    last=initial
    def release(label,i,t,sender):
        nonlocal last
        before=state("latest")
        require(before==last,"vesting state continuity")
        cumulative=vested(i,t)
        amount=cumulative-before["released"][i]
        require(amount>=0,"vesting monotonicity")
        receipt=node.send(label,sender,calldata("release()"),reserves[ids[i]],
            expected_status="0x1" if amount else "0x0",next_timestamp=t,vesting_clock=True)
        expected=copy.deepcopy(before)
        expected["released"][i]+=amount
        expected["reserves"][ids[i]]-=amount
        expected["beneficiaries"][i]+=amount
        after=state(receipt["blockNumber"])
        require(after==expected,"vesting exact transition "+label)
        for j,p in enumerate(ids):
            require(node.read(reserves[p],"releasable()",block=receipt["blockNumber"])==
                word(vested(j,t)-after["released"][j]),"vesting releasable remainder")
        node.rows[-1]["vestingState"]={"before":before,"after":after,"reserveId":ids[i],"amount":amount}
        last=after
    now=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    require(now<cliff-1,"vesting cliff still ahead")
    # Permissionless triggering is intentional; all value goes only to fixed beneficiaries.
    release("reject-compact-vesting-advisor-before-cliff",1,cliff-1,relayer)
    release("reject-compact-vesting-team-at-cliff",0,cliff,deployer)
    release("compact-vesting-team-first-second",0,cliff+1,relayer)
    release("compact-vesting-advisor-first-release",1,cliff+2,deployer)
    release("compact-vesting-team-half",0,cliff+duration//2,relayer)
    release("compact-vesting-advisor-half",1,cliff+duration//2+1,deployer)
    release("compact-vesting-team-full",0,end,relayer)
    release("compact-vesting-advisor-full",1,end+1,deployer)
    release("reject-compact-vesting-team-full-replay",0,end+2,relayer)
    release("reject-compact-vesting-advisor-full-replay",1,end+3,deployer)
    require(last["released"]==list(allocations) and last["beneficiaries"]==list(allocations) and
        all(last["reserves"][i]==(0 if i in ids else base["reserves"][i]) for i in range(11)),"vesting final accounting")
    return {"transactionCount":10,"expectedReverts":4,"readOnlyCurveChecks":16,"start":start,"cliff":cliff,"end":end,
        "teamReleasedBaseUnits":allocations[0],"advisorReleasedBaseUnits":allocations[1],
        "safeNonce":base["nonce"],"fixedBeneficiaries":list(beneficiaries),"permissionlessTriggerOnly":True,
        "legacyReserveInactive":True,"initialState":initial,"finalState":last}

def run(node,bootstrap,genesis,binding,rotation,governance,staking,directory):
    offset=len(node.rows)
    receipts=directory/"compact-vesting-receipts.json"
    try:
        report=execute(node,bootstrap,genesis,binding,rotation,governance,staking)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
    require(len(node.rows)-offset==10,"compact vesting receipt count")
    report.update({"schema":"climb-v4-local-compact-vesting-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_FIXED_BENEFICIARY_VESTING_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-vesting-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_VESTING_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
