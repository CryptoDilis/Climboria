"""Mined holder movement on owned synthetic Anvil after authenticated compact binding."""
import hashlib
import json
from successor_local_receipts import require,keccak,calldata,word,addrword,MARKETING,ALLOCATIONS

def execute(node,bootstrap,genesis,binding):
    node.check()
    asset,guard,wallet=genesis["token"],bootstrap["guard"],bootstrap["wallet"]
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    reserves=genesis["reserveAddresses"]
    require(len({MARKETING,deployer,relayer,*reserves})==14 and node.code(MARKETING)=="0x","synthetic holder identities")
    initial=888888888000000
    marketing=3111111108000
    def state(at):
        return {"supply":int(node.read(asset,"totalSupply()",block=at),16),
            "burned":int(node.read(asset,"totalBurned()",block=at),16),
            "balances":[int(node.read(asset,"balanceOf(address)",a,block=at),16) for a in (MARKETING,relayer,deployer)],
            "allowance":int(node.read(asset,"allowance(address,address)",MARKETING,relayer,block=at),16),
            "reserveBalances":[int(node.read(asset,"balanceOf(address)",a,block=at),16) for a in reserves],
            "safeNonce":node.read(wallet,"nonce()",block=at),"guardToken":node.read(guard,"token()",block=at),
            "enabled":node.read(asset,"burnEnabled()",block=at),"legacyActive":node.read(reserves[10],"active()",block=at),
            "legacyPaid":node.read(reserves[10],"paid()",block=at)}
    def check(at,balances,burned,allowance):
        s=state(at)
        require(s["balances"]==balances and s["burned"]==burned and s["supply"]==initial-burned and s["allowance"]==allowance,
            "holder balance/burn/allowance accounting")
        require(s["reserveBalances"]==list(ALLOCATIONS) and sum(s["reserveBalances"])+sum(balances)==s["supply"],"supply conservation")
        require(s["safeNonce"]==word(1) and s["guardToken"]==addrword(asset) and s["enabled"]==word(1) and
            s["legacyActive"]==word(0) and s["legacyPaid"]==word(0),"custody state unchanged")
        require(keccak(node.code(asset,at))==genesis["tokenRuntimeKeccak"] and
            keccak(node.code(guard,at))==bootstrap["guardRuntimeKeccak"],"token/controller runtime unchanged")
        for i,a in enumerate(reserves):
            require(keccak(node.code(a,at))==genesis["reserveRuntimeKeccak"][i],"reserve runtime unchanged")
        for role,a in binding["ancillaryAddresses"].items():
            require(keccak(node.code(a,at))==binding["ancillaryRuntimeKeccak"][role],"ancillary runtime unchanged")
        return s
    check("latest",[marketing,0,0],0,0)
    # Fixture marketing address has no private key in the repo. Only this owned
    # loopback node is impersonated; ETH gas balance is a synthetic test input.
    node.rpc("anvil_setBalance",[MARKETING,hex(10**18)])
    node.rpc("anvil_impersonateAccount",[MARKETING])
    try:
        rows=[
            ("reject-compact-holder-unapproved-spend",relayer,calldata("transferFrom(address,address,uint256)",MARKETING,deployer,1),"0x0",[marketing,0,0],0,0),
            ("compact-holder-transfer",MARKETING,calldata("transfer(address,uint256)",relayer,1000),"0x1",[marketing-1000,1000,0],0,0),
            ("compact-holder-approve",MARKETING,calldata("approve(address,uint256)",relayer,200),"0x1",[marketing-1000,1000,0],0,200),
            ("compact-holder-transfer-from",relayer,calldata("transferFrom(address,address,uint256)",MARKETING,deployer,200),"0x1",[marketing-1200,1000,200],0,0),
            ("compact-holder-burn",relayer,calldata("burn(uint256)",100),"0x1",[marketing-1200,900,200],100,0),
            ("reject-compact-holder-overdraw",relayer,calldata("transfer(address,uint256)",deployer,901),"0x0",[marketing-1200,900,200],100,0),
            ("reject-compact-holder-zero-burn",relayer,calldata("burn(uint256)",0),"0x0",[marketing-1200,900,200],100,0),
            ("reject-compact-holder-enable-replay",relayer,calldata("enableBurn()"),"0x0",[marketing-1200,900,200],100,0)]
        for label,sender,data,status,balances,burned,allowance in rows:
            before=state("latest")
            receipt=node.send(label,sender,data,asset,expected_status=status)
            after=check(receipt["blockNumber"],balances,burned,allowance)
            if status=="0x0":require(before==after,"rejected holder operation altered state")
            node.rows[-1]["holderState"]={"before":before,"after":after}
    finally:
        node.rpc("anvil_stopImpersonatingAccount",[MARKETING])
    final=check("latest",[marketing-1200,900,200],100,0)
    return {"transactionCount":8,"expectedReverts":4,"initialSupply":initial,"finalSupply":final["supply"],
        "burnedBaseUnits":100,"reserveBalancesUnchanged":True,"safeNonce":1,
        "syntheticMarketingImpersonation":True,"finalState":final}

def run(node,bootstrap,genesis,binding,directory):
    offset=len(node.rows)
    receipts=directory/"compact-holder-receipts.json"
    try:
        report=execute(node,bootstrap,genesis,binding)
    finally:
        receipts.write_text(json.dumps(node.rows[offset:],sort_keys=True,indent=2)+"\n")
    require(len(node.rows)-offset==8,"compact holder receipt count")
    report.update({"schema":"climb-v4-local-compact-holder-execution-v1","authorization":False,
        "scope":"LOCAL_SYNTHETIC_HOLDER_MOVEMENT_ONLY","releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO",
        "receiptsSha256":hashlib.sha256(receipts.read_bytes()).hexdigest()})
    (directory/"compact-holder-execution.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_COMPACT_OPTIMIZED_HOLDER_EXECUTION",json.dumps(report,sort_keys=True),flush=True)
    return report
