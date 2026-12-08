"""Postbinding rotation on the actual compact Safe, synthetic chain 31337 only."""
import hashlib
import json
from successor_local_receipts import (require,keccak,encode,calldata,word,addrword,array,
    keyaddr,signature,CHAIN,ZERO,MARKETING,REVIEWER)

def execute(node,bootstrap,genesis,binding,holder):
    node.check()
    guard,wallet,asset=bootstrap["guard"],bootstrap["wallet"],genesis["token"]
    reserves=genesis["reserveAddresses"]
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    keys=[0x12345,0x23456,0x34567,0x45679,0x78901]
    ordered=sorted(keys,key=keyaddr)
    old_key=ordered[0]
    old=keyaddr(old_key)
    replacement_key=0x89012
    replacement=keyaddr(replacement_key)
    witness=keyaddr(0x45678)
    owners=[keyaddr(k) for k in keys]
    previous="0x"+"0"*39+"1" if owners.index(old)==0 else owners[owners.index(old)-1]
    fresh_keys=[replacement_key,*ordered[1:3]]
    require(replacement not in owners+[MARKETING,REVIEWER,witness,deployer,relayer] and
        node.code(replacement)=="0x","synthetic replacement identity")
    def now():
        return int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    def state(at):
        require(node.read(guard,"validateConfig()",block=at)=="0x","actual bound Safe configuration")
        require(keccak(node.code(guard,at))==bootstrap["guardRuntimeKeccak"] and
            keccak(node.code(asset,at))==genesis["tokenRuntimeKeccak"],"bound code identity")
        require(node.read(guard,"registryHash()",block=at)==binding["ancillaryRuntimeKeccak"]["registry"],"registry pin")
        for i,r in enumerate(reserves):
            require(keccak(node.code(r,at))==genesis["reserveRuntimeKeccak"][i],"reserve code identity")
        for role,address in binding["ancillaryAddresses"].items():
            require(keccak(node.code(address,at))==binding["ancillaryRuntimeKeccak"][role],"ancillary code identity")
        s={"nonce":int(node.read(wallet,"nonce()",block=at),16),
           "epoch":int(node.read(guard,"epoch()",block=at),16),
           "serial":int(node.read(guard,"rotationSerial()",block=at),16),
           "pending":node.read(guard,"pending()",block=at),
           "owners":node.read(wallet,"getOwners()",block=at),
           "threshold":node.read(wallet,"getThreshold()",block=at),
           "oldOwner":node.read(wallet,"isOwner(address)",old,block=at),
           "newOwner":node.read(wallet,"isOwner(address)",replacement,block=at),
           "contexts":[int(node.read(guard,"expenseContext(address)",a,block=at),16) for a in (old,replacement)],
           "active":node.read(guard,"transactionActive()",block=at),
           "token":node.read(guard,"token()",block=at),
           "enabled":node.read(asset,"burnEnabled()",block=at),
           "supply":int(node.read(asset,"totalSupply()",block=at),16),
           "burned":int(node.read(asset,"totalBurned()",block=at),16),
           "holderBalances":[int(node.read(asset,"balanceOf(address)",a,block=at),16) for a in (MARKETING,relayer,deployer)],
           "reserveBalances":[int(node.read(asset,"balanceOf(address)",r,block=at),16) for r in reserves],
           "legacyActive":node.read(reserves[10],"active()",block=at),
           "legacyPaid":node.read(reserves[10],"paid()",block=at)}
        h=holder["finalState"]
        require(s["threshold"]==word(3) and s["active"]==word(0) and s["token"]==addrword(asset) and
            s["enabled"]==word(1) and s["supply"]==h["supply"] and s["burned"]==h["burned"] and
            s["holderBalances"]==h["balances"] and s["reserveBalances"]==h["reserveBalances"] and
            s["legacyActive"]==word(0) and s["legacyPaid"]==word(0),"rotation must not move supply or reserves")
        return s
    initial=state("latest")
    require(initial["nonce"]==1 and initial["epoch"]==1 and initial["serial"]==0 and
        initial["pending"]=="0x"+"0"*320 and initial["owners"]==encode("address[]",array(owners)).lower() and
        initial["oldOwner"]==word(1) and initial["newOwner"]==word(0) and initial["contexts"]==[0,0],"rotation initial state")
    def tx(label,to,data,ok=True,signers=None,at=None):
        before=state("latest")
        ks=ordered[:3] if signers is None else sorted(signers,key=keyaddr)
        digest=node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
            to,0,data,0,0,0,0,ZERO,ZERO,before["nonce"])
        q="0x"+"".join(signature(k,digest)[2:] for k in ks)
        payload=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
            to,0,data,0,0,0,0,ZERO,ZERO,q)
        receipt=node.send(label,relayer,payload,wallet,expected_status="0x1" if ok else "0x0",next_timestamp=at)
        after=state(receipt["blockNumber"])
        if not ok:require(before==after,"rotation rollback "+label)
        else:require(after["nonce"]==before["nonce"]+1,"rotation nonce advancement")
        node.rows[-1]["rotationState"]={"before":before,"after":after}
        return after
    def nominate(candidate):
        t=now()
        return calldata("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,previous,old,candidate,t,t+3600)
    for label,candidate in (("marketing",MARKETING),("reviewer",REVIEWER),("witness",witness)):
        tx("reject-compact-rotation-"+label,guard,nominate(candidate),False)
    scheduled=tx("compact-rotation-nominate",guard,nominate(replacement))
    prefix=calldata("swapOwner(address,address,address)",previous,old,replacement)+word(1)[2:]
    pending=scheduled["pending"]
    ready=int(pending[2+3*64:2+4*64],16)
    expiry=int(pending[2+4*64:2+5*64],16)
    require(scheduled["serial"]==1 and scheduled["epoch"]==1 and scheduled["contexts"]==[1,1] and
        scheduled["pending"]==keccak(prefix)+addrword(old)[2:]+addrword(replacement)[2:]+word(ready)[2:]+word(expiry)[2:] and
        ready==now()+2*86400 and expiry==ready+7*86400,"rotation commitment/delay")
    def proof(nonce,t,signer):
        inner=keccak(encode("string,uint256,address,address,uint256,bytes32,uint256,uint256,uint256",
            "CLIMB_V4_ROTATION_CONSENT_EXPERIMENT_V1",CHAIN,guard,wallet,1,keccak(prefix),nonce,t,t+3600))
        digest=keccak("0x"+b"\x19Ethereum Signed Message:\n32".hex()+inner[2:])
        data=prefix+word(t)[2:]+word(t+3600)[2:]+signature(signer,digest)[2:]
        require((len(data)-2)//2==261,"rotation calldata length")
        return data
    tx("reject-compact-rotation-early",wallet,proof(scheduled["nonce"],now(),replacement_key),False)
    stale=proof(scheduled["nonce"],ready,replacement_key)
    invalidated=tx("compact-rotation-invalidate",guard,
        calldata("invalidateAuthorization(uint256,uint256)",1,scheduled["nonce"]),at=ready)
    require(invalidated["pending"]==pending and invalidated["epoch"]==1 and invalidated["contexts"]==[1,1],"invalidation preserves nomination")
    tx("reject-compact-rotation-stale-consent",wallet,stale,False)
    tx("reject-compact-rotation-wrong-consent",wallet,proof(invalidated["nonce"],now(),old_key),False)
    rotated=tx("compact-rotation-execute",wallet,proof(invalidated["nonce"],now(),replacement_key))
    new_owners=[replacement if a==old else a for a in owners]
    require(rotated["epoch"]==2 and rotated["serial"]==1 and rotated["pending"]==initial["pending"] and
        rotated["owners"]==encode("address[]",array(new_owners)).lower() and rotated["oldOwner"]==word(0) and
        rotated["newOwner"]==word(1) and rotated["contexts"]==[1,1],"replacement identity/epoch")
    tx("reject-compact-rotation-former-owner-quorum",guard,
        calldata("invalidateAuthorization(uint256,uint256)",2,rotated["nonce"]),False)
    tx("reject-compact-rotation-stale-epoch",guard,
        calldata("invalidateAuthorization(uint256,uint256)",1,rotated["nonce"]),False,signers=fresh_keys)
    final=tx("compact-rotation-fresh-quorum",guard,
        calldata("invalidateAuthorization(uint256,uint256)",2,rotated["nonce"]),signers=fresh_keys)
    require(final=={**rotated,"nonce":5},"fresh owner quorum state")
    return {"transactionCount":12,"expectedReverts":8,"initialEpoch":1,"finalEpoch":2,
        "initialSafeNonce":1,"finalSafeNonce":5,"replacementConsentVerified":True,
        "reserveBalancesUnchanged":True,"legacyReserveInactive":True,"initialState":initial,"finalState":final}

def run(node,bootstrap,genesis,binding,holder,directory):
    offset=len(node.rows)
    receipts=directory/"compact-rotation-receipts.json"
    try:
        report=execute(node,bootstrap,genesis,binding,holder)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
    require(len(node.rows)-offset==12,"compact rotation receipt count")
    report.update({"schema":"climb-v4-local-compact-rotation-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_POSTBINDING_ROTATION_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-rotation-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_ROTATION_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
