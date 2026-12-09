#!/usr/bin/env python3
"""Local-only receipt experiment: complete reproducible successor deployment.

No supplied RPC URL, fork, credentials, production keys, or chain selection.
Start and own a fresh loopback Anvil process; only synthetic accounts and
known fixture signing keys. Not public-chain qualification.
"""
import hashlib
import json
import pathlib
import re
import socket
import subprocess
import time
import urllib.request

ZERO="0x"+"00"*20
START=8640000
CHAIN=31337
GAS=28_000_000
SINGLETON="0x891f6017fe9003aa4d371e38f67793d90081292cd07b49ce03b0751975d28eb2"
PROXY="0xfc93f1e38869f2d54332e80a5ed7ff0b0f5d557a0ae6c6f29de4f89865f806bb"
VERIFIER="0x595c141337215bc8aba077ffc1d904e91269a927f9d160022ef951f48064cc97"
REVIEWER="0x"+"0000000000000000000000000000000000100003"
VOTERS=["0x"+"0000000000000000000000000000000000100004","0x"+"0000000000000000000000000000000000100005"]
def require(ok,label):
    if not ok: raise ValueError(label)
def cast(*args):
    return subprocess.check_output(["cast",*args],text=True).strip()
def keccak(data):
    return cast("keccak",data).lower()
def word(n):
    return "0x"+format(n,"064x")
def addrword(a):
    return word(int(a,16))
def array(xs):
    return "["+",".join(map(str,xs))+"]"
def encode(types,*args):
    return cast("abi-encode","f("+types+")",*map(str,args))
def calldata(signature,*args):
    return cast("calldata",signature,*map(str,args))
def key(n):
    return word(n)
def keyaddr(n):
    return cast("wallet","address","--private-key",key(n)).lower()
def signature(n,digest):
    s=cast("wallet","sign","--no-hash","--private-key",key(n),digest)
    require(bool(re.fullmatch(r"0x[0-9a-fA-F]{130}",s)),"synthetic signature encoding")
    return s
def creation(out,file,name):
    return json.loads((out/file/(name+".json")).read_text())
def create_address(sender,nonce):
    # All addresses in this experiment have small CREATE nonces.
    require(0<=nonce<128,"unexpected CREATE nonce")
    encoded="d694"+sender[2:]+("80" if nonce==0 else format(nonce,"02x"))
    return "0x"+keccak("0x"+encoded)[-40:]
def patch(artifact,description,words):
    raw=bytearray.fromhex(artifact["deployedBytecode"]["object"][2:])
    require(hashlib.sha256(raw).hexdigest()==description["sha256"],"template identity")
    require(set(words)==set(description["fields"]),"immutable field set")
    for name,offsets in description["fields"].items():
        v=bytes.fromhex(words[name][2:])
        require(len(v)==32,"immutable word")
        for offset in offsets:
            require(raw[offset:offset+32]==bytes(32),"immutable placeholder")
            raw[offset:offset+32]=v
    return "0x"+raw.hex()

def wait_mined(rpc,tx_hash,row,attempts=120,delay=.1):
    """Poll read-only RPCs for one submitted hash; never resubmit or mine a block."""
    for attempt in range(attempts):
        receipt=rpc("eth_getTransactionReceipt",[tx_hash])
        if receipt is not None:
            row["receipt"]=receipt
            require(isinstance(receipt,dict) and receipt.get("transactionHash")==tx_hash and
                    isinstance(receipt.get("blockHash"),str),"invalid mined receipt")
            actual=rpc("eth_getTransactionByHash",[tx_hash])
            if actual is not None:
                row["transaction"]=actual
                block=rpc("eth_getBlockByHash",[receipt["blockHash"],False])
                if block is not None:
                    row["block"]=block
                    return receipt,actual,block
        if attempt+1<attempts:
            time.sleep(delay)
    raise TimeoutError("local mining/read timeout for "+tx_hash)

class RpcError(RuntimeError):
    def __init__(self,method,error):
        super().__init__(method+": "+str(error))
        self.method=method
        self.error=error

class LocalNode:
    def __enter__(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1",0));port=s.getsockname()[1]
        self.url=f"http://127.0.0.1:{port}"
        self.proc=subprocess.Popen(["anvil","--host","127.0.0.1","--port",str(port),
            "--chain-id",str(CHAIN),"--hardfork","london","--gas-limit","30000000",
            "--timestamp",str(START),"--silent"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
        self.genesis=None
        self.rows=[]
        try:
            for _ in range(100):
                if self.proc.poll() is not None: raise RuntimeError("local Anvil exited")
                try:
                    self.genesis=self.rpc("eth_getBlockByNumber",["0x0",False])["hash"]
                    self.check()
                    return self
                except (OSError,KeyError,TypeError):
                    time.sleep(.05)
            raise RuntimeError("local Anvil startup timeout")
        except BaseException:
            self.__exit__(None,None,None);raise
    def __exit__(self,*args):
        self.proc.terminate()
        try:self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:self.proc.kill();self.proc.wait()
    def rpc(self,method,params):
        require(self.proc.poll() is None,"local node not running")
        req=urllib.request.Request(self.url,data=json.dumps({"jsonrpc":"2.0","id":1,
            "method":method,"params":params}).encode(),headers={"Content-Type":"application/json"})
        with self.opener.open(req,timeout=15) as response:
            obj=json.load(response)
        if "error" in obj: raise RpcError(method,obj["error"])
        return obj["result"]
    def check(self):
        require(int(self.rpc("eth_chainId",[]),16)==CHAIN,"nonlocal chain")
        require(self.rpc("eth_getBlockByNumber",["0x0",False])["hash"]==self.genesis,"genesis changed")
    def nonce(self,a):
        return int(self.rpc("eth_getTransactionCount",[a,"latest"]),16)
    def code(self,a,block="latest"):
        return self.rpc("eth_getCode",[a,block]).lower()
    def read(self,a,signature,*args,block="latest"):
        return self.rpc("eth_call",[{"to":a,"data":calldata(signature,*args)},block]).lower()
    def require_revert(self,a,signature,error_signature,block):
        expected=keccak("0x"+error_signature.encode("ascii").hex())[:10]
        try:
            self.read(a,signature,block=block)
        except RpcError as e:
            require(e.method=="eth_call" and isinstance(e.error,dict) and
                e.error.get("code")==3 and e.error.get("data")==expected,"unexpected protected getter revert")
            return expected
        raise ValueError("protected getter unexpectedly returned")
    def send(self,label,sender,data,target=None,expected_status="0x1",next_timestamp=None,vesting_clock=False):
        require(expected_status in ("0x0","0x1"),"invalid expected status")
        self.check()
        n=self.nonce(sender)
        tx={"from":sender,"data":data,"gas":hex(GAS),"gasPrice":hex(2_000_000_000),
            "nonce":hex(n),"value":"0x0"}
        if target is not None: tx["to"]=target
        # Fix each transaction's next-block timestamp independently of host time.
        previous_timestamp=int(self.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
        timestamp=previous_timestamp+1 if next_timestamp is None else next_timestamp
        # Long jumps are reserved for explicit local vesting release boundary tests.
        if vesting_clock:
            require(label.startswith(("compact-vesting-","reject-compact-vesting-")) and target is not None and
                data==calldata("release()") and next_timestamp is not None,"invalid vesting clock scope")
        limit=(1080 if vesting_clock else 9)*86400
        require(type(timestamp) is int and previous_timestamp<timestamp<=previous_timestamp+limit,"invalid local timestamp advance")
        self.rpc("evm_setNextBlockTimestamp",[timestamp])
        h=self.rpc("eth_sendTransaction",[tx])
        # Save the submission before reading a possibly still-pending receipt.
        # Do not retry eth_sendTransaction, change nonce or force empty blocks.
        row={"label":label,"submittedHash":h,"expectedTransaction":tx,
             "transaction":None,"receipt":None,"block":None,
             "inputKeccak":keccak(data),"inputBytes":(len(data)-2)//2}
        if vesting_clock:
            row["localVestingClock"]={"previousTimestamp":previous_timestamp,"nextTimestamp":timestamp,"syntheticOnly":True}
        self.rows.append(row)
        require(isinstance(h,str) and re.fullmatch(r"0x[0-9a-f]{64}",h),"invalid submitted transaction hash")
        receipt,actual,block=wait_mined(self.rpc,h,row)
        self.check()
        require(receipt["status"]==expected_status and receipt["transactionHash"]==h==actual["hash"],"unexpected transaction outcome: "+label)
        if expected_status=="0x0":
            require(receipt["contractAddress"] is None and not receipt["logs"],"reverted transaction emitted state")
        require(isinstance(actual,dict) and isinstance(block,dict),"invalid transaction/block response")
        require(actual["blockHash"]==receipt["blockHash"]==block["hash"] and
                actual["blockNumber"]==receipt["blockNumber"]==block["number"] and h in block["transactions"],"receipt/block mismatch")
        require(actual["from"].lower()==sender and int(actual["nonce"],16)==n and
                actual["input"].lower()==data.lower() and int(actual["value"],16)==0,"transaction plan mismatch")
        require((actual["to"].lower() if actual["to"] else None)==target,"destination mismatch")
        require(0<int(receipt["gasUsed"],16)<=int(actual["gas"],16)==GAS,"gas accounting mismatch")
        require(int(block["timestamp"],16)==timestamp,"transaction timestamp mismatch")
        if len(self.rows)>1:
            prev=self.rows[-2]["block"]
            require(int(block["number"],16)==int(prev["number"],16)+1 and block["parentHash"]==prev["hash"],"block order mismatch")
        return receipt
    def deploy(self,label,sender,artifact,args="0x"):
        expected=create_address(sender,self.nonce(sender))
        receipt=self.send(label,sender,artifact["bytecode"]["object"]+args[2:])
        require(receipt["contractAddress"].lower()==expected,"CREATE prediction mismatch")
        self.rows[-1]["runtimeSnapshots"]={expected:self.code(expected,receipt["blockNumber"])}
        return expected

def experiment(out,descriptions,node,negative=False):
    maps={d["label"]:d for d in descriptions}
    accounts=[a.lower() for a in node.rpc("eth_accounts",[])]
    require(len(accounts)>=2,"missing local actors")
    deployer,relayer=accounts[:2]
    keys=[0x12345,0x23456,0x34567,0x45679,0x78901]
    owners=[keyaddr(n) for n in keys]
    witnesses=[keyaddr(n) for n in (0x45678,0x56789,0x67890)]
    context=[word(n) for n in (11,12,13,14)]
    require(len(set(owners+witnesses+[deployer,relayer,REVIEWER]+VOTERS))==13,"role collision")
    def art(file,name):return creation(out,file,name)
    singleton=node.deploy("safe-singleton",deployer,art("Safe.sol","Safe"))
    witness_factory=node.deploy("witness-factory",deployer,art("V4BurnAwareWitnessPolicyFactoryLocal.sol","V4BurnAwareWitnessPolicyFactoryLocal"))
    verifier=node.deploy("epoch-verifier",deployer,art("V4BurnAwareEpochWitnessVerifierLocal.sol","V4BurnAwareEpochWitnessVerifierLocal"))
    require(keccak(node.code(singleton))==SINGLETON and keccak(node.code(verifier))==VERIFIER,"dependency runtime pin")
    factory=create_address(deployer,node.nonce(deployer))
    source,wallet,guard=[create_address(factory,i) for i in (1,2,3)]
    policy=create_address(witness_factory,1)
    stage=create_address(guard,1)
    controller_art=art("V4ConsentControllerSizeExperiment.generated.sol","V4ConsentControllerSizeExperiment")
    bootstrap_art=art("V4SuccessorOwnerConsentBootstrap.generated.sol","V4SuccessorOwnerConsentBootstrapExperiment")
    init=controller_art["bytecode"]["object"]+encode("address,address,address,address,address,address[3],bytes32[4],address",
        wallet,singleton,REVIEWER,source,witness_factory,array(witnesses),array(context),verifier)[2:]
    require(len(init)==2+2*44468 and keccak(controller_art["bytecode"]["object"])=="0x9a213e20105a1e57d2c593bcf1577312e613f39e5261f795caac752dfcf730b9","controller creation pin")
    electorate=keccak(encode("string,address[],uint256[],uint256,uint256",
        "CLIMB_V4_LOCAL_SUCCESSOR_BOOTSTRAP_ELECTORATE_V1",array(VOTERS),"[1,2]",2,86400))
    plan=keccak(encode("string,uint256,address,address,address,address,bytes32,address[5],bytes32,bytes32",
        "CLIMB_V4_LOCAL_SUCCESSOR_OWNER_CONSENT_SAFE_BOOTSTRAP_V1",CHAIN,factory,wallet,guard,singleton,SINGLETON,array(owners),keccak(init),electorate))
    require(node.deploy("bootstrap-factory",deployer,bootstrap_art,encode("bytes32,address[],uint256[],uint256,uint256",
        plan,array(VOTERS),"[1,2]",2,86400))==factory,"factory prediction")
    source_code=patch(art("V4DaoAuthorizationLocal.sol","V4VoteSourceLocal"),maps["electorate"],
        {"totalWeight":word(3),"quorum":word(2),"duration":word(86400)})
    source_hash=keccak(source_code)
    require(node.code(source)==source_code,"electorate runtime")
    factory_code=patch(bootstrap_art,maps["bootstrap"],{"plan":plan,"voteSource":addrword(source),
        "voteSourceHash":source_hash,"electorateHash":electorate,"expectedWallet":addrword(wallet),"expectedGuard":addrword(guard)})
    require(node.code(factory)==factory_code,"bootstrap runtime")
    start=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)
    end=start+3600
    inner=keccak(encode("string,uint256,address,bytes32,bytes32,address,bytes32,uint256,uint256",
        "CLIMB_V4_LOCAL_SUCCESSOR_UNANIMOUS_BOOTSTRAP_CONSENT_V1",CHAIN,factory,plan,electorate,source,source_hash,start,end))
    digest=keccak("0x"+b"\x19Ethereum Signed Message:\n32".hex()+inner[2:])
    require(node.read(factory,"consentDigest(uint256,uint256)",start,end)==digest,"consent digest mismatch")
    sigs=[signature(n,digest) for n in keys]
    payload=calldata("deploy(address,bytes32,address[5],bytes,uint256,uint256,bytes[5])",
        singleton,SINGLETON,array(owners),init,start,end,array(sigs))
    if negative:
        def bootstrap_state(block):
            return {"factoryNonce":node.rpc("eth_getTransactionCount",[factory,block]),
                "wallet":node.read(factory,"wallet()",block=block),"guard":node.read(factory,"guard()",block=block),
                "record":node.read(factory,"record()",block=block),
                "predictedCode":{a:node.code(a,block) for a in (wallet,guard,policy,stage)},
                "sourceRuntime":node.code(source,block)}
        for label,bad in (("reject-missing-bootstrap-signature",sigs[:4]+["0x"]),
                          ("reject-swapped-bootstrap-signatures",[sigs[1],sigs[0],*sigs[2:]])):
            previous=node.rows[-1]["block"]["number"]
            before=bootstrap_state(previous)
            require(before["wallet"]==addrword(ZERO) and before["guard"]==addrword(ZERO) and
                before["record"]==word(0) and all(code=="0x" for code in before["predictedCode"].values()),"bootstrap negative initial state")
            bad_payload=calldata("deploy(address,bytes32,address[5],bytes,uint256,uint256,bytes[5])",
                singleton,SINGLETON,array(owners),init,start,end,array(bad))
            rejected=node.send(label,relayer,bad_payload,factory,expected_status="0x0")
            after=bootstrap_state(rejected["blockNumber"])
            require(before==after,"bootstrap rollback mismatch")
            node.rows[-1]["rollback"]={"beforeBlock":previous,"afterBlock":rejected["blockNumber"],"before":before,"after":after}
    receipt=node.send("atomic-bootstrap",relayer,payload,factory)
    block=receipt["blockNumber"]
    policy_hash=keccak(encode("string,uint256,address,address[3],bytes32[4]",
        "CLIMB_V4_LOCAL_BURN_AWARE_WITNESS_POLICY_V1",CHAIN,guard,array(witnesses),array(context)))
    policy_code=patch(art("V4BurnAwareWitnessPolicyLocal.sol","V4BurnAwareWitnessPolicyLocal"),maps["policy"],
        {"controller":addrword(guard),"policyHash":policy_hash})
    stage_hash=maps["stage"]["keccak"]
    guard_code=patch(controller_art,maps["controller"],{"wallet":addrword(wallet),"singleton":addrword(singleton),
        "proxyHash":PROXY,"singletonHash":SINGLETON,"epochVerifier":addrword(verifier),"epochVerifierHash":VERIFIER,
        "witnessPolicy":addrword(policy),"witnessPolicyHash":keccak(policy_code),"stageVerifier":addrword(stage),
        "stageVerifierHash":stage_hash,"reviewer":addrword(REVIEWER),"source":addrword(source),"sourceHash":source_hash})
    require(node.code(guard,block)==guard_code and node.code(policy,block)==policy_code and
        keccak(node.code(wallet,block))==PROXY and keccak(node.code(stage,block))==stage_hash,"bound runtime mismatch")
    require(node.read(guard,"validateConfig()",block=block)=="0x","guard config")
    require(node.read(wallet,"getOwners()",block=block)==encode("address[]",array(owners)).lower(),"ordered owner mismatch")
    require(node.read(wallet,"getThreshold()",block=block)==word(3) and node.read(wallet,"nonce()",block=block)==word(0),"Safe state mismatch")
    require(node.read(guard,"epoch()",block=block)==word(1) and node.read(guard,"token()",block=block)==addrword(ZERO),"unbound state mismatch")
    require(node.read(source,"weight(address)",VOTERS[0],block=block)==word(1) and
        node.read(source,"weight(address)",VOTERS[1],block=block)==word(2),"electorate weights mismatch")
    record=keccak(encode("string,bytes32,address,bytes32,address,bytes32,bytes32,address[5]",
        "CLIMB_V4_LOCAL_SUCCESSOR_OWNER_CONSENT_SAFE_RECORD_V1",plan,wallet,PROXY,guard,keccak(guard_code),SINGLETON,array(owners)))
    require(node.read(factory,"record()",block=block)==record,"record mismatch")
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,block) for a in (factory,source,wallet,guard,policy,stage,singleton,verifier)}
    return {"factory":factory,"wallet":wallet,"guard":guard,"plan":plan,"record":record,
        "owners":owners,"runtimeKeccak":{"controller":keccak(guard_code),"bootstrap":keccak(factory_code),
        "policy":keccak(policy_code),"electorate":source_hash,"wallet":PROXY,"stageVerifier":stage_hash},
        "bootstrapReceiptGasUsed":int(receipt["gasUsed"],16),"receiptBlock":block}

# Exact fixed local allocation and constructor parameters, not observed balances.
ALLOCATIONS=(106666666560000,71111111040000,53333333280000,35555555520000,
    177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000)
MARKETING="0x"+format(0x100001,"040x")
TEAM="0x"+format(0x100007,"040x")
ADVISOR="0x"+format(0x100008,"040x")
MODULES=(
    ("V4ModularFactoriesLocal.sol","V4ModularStakeFactoryLocal","0x5ce4dc99eaa35598efccc0813ffb533726ff69c3d65ba84bd2ef58cd3fe1715b"),
    ("V4ModularFactoriesLocal.sol","V4ModularDistributionFactoryLocal","0xe217153b906d5928c43a30344d2aaae353a8ac6f2ae64e8623fe2bf2a32eb1ad"),
    ("V4ModularFactoriesLocal.sol","V4ModularGovernanceFactoryLocal","0xab0ca4dc0a836c3add84c0da378e76278b894a4a500e529d81db649a39fe0459"),
    ("V4ModularBurnAwareLegacyFactoryLocal.sol","V4ModularBurnAwareLegacyFactoryLocal","0xebc05f33ce2b7f2ab9ef07242ccf34263b0555dfa41900c0ae7091030b7ca76f"),
)
CONFIG="(address,address,address,address,address[3],bytes32)"
def tup(*xs):
    return "("+",".join(map(str,xs))+")"
def legacy_commitment(asset,reserve):
    claim=tup(word(1),99,"0x"+format(0x20001,"040x"),100)
    root=keccak(keccak(encode("uint256,address,address,bytes32,uint64,(bytes32,uint64,address,uint256)",
        CHAIN,reserve,asset,word(7),100,claim)))
    terms=tup(root,word(7),word(8),100,START+8*86400,START+20*86400,100)
    return keccak(encode("string,uint256,address,address,(bytes32,bytes32,bytes32,uint64,uint256,uint256,uint256)",
        "CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",CHAIN,reserve,asset,terms))

def reserve_code(out,maps,asset,guard,h,calendar,commitment,i):
    common={"token":addrword(asset),"control":addrword(guard),"controlHash":h}
    if i==0:
        file,name,label,words="V4CanonicalStakingLocal.sol","V4CanonicalStakeRewardsLocal","stakeRewards",{**common,"start":word(calendar)}
    elif i in (1,2,8):
        file,name,label,words="V4DistributionLocal.sol","V4DistributionLocal","distribution",{**common,"start":word(calendar),"pool":word(i)}
    elif i in (3,4):
        file,name,label,words="V4GenesisLocalFixture.sol","V4ClosedReserveFixture","closed",{"token":addrword(asset),"reserveId":word(i)}
    elif i in (5,6):
        file,name,label,words="V4GovernancePaymentLocal.sol","V4GovernancePaymentLocal","governance",{**common,"pool":word(i)}
    elif i in (7,9):
        file,name,label,words="V4BoundVestingLocal.sol","V4BoundVestingLocal","vesting",{**common,"start":word(calendar),
            "beneficiary":addrword(TEAM if i==7 else ADVISOR),"reserveId":word(i),"allocation":word(ALLOCATIONS[i])}
    else:
        require(i==10,"invalid reserve")
        file,name,label,words="V4BurnAwareLegacyReserveLocal.sol","V4BurnAwareLegacyReserveLocal","legacyReserve",{
            "token":addrword(asset),"controller":addrword(guard),"controllerHash":h,"commitment":commitment}
    return patch(creation(out,file,name),maps[label],words)

def verify_balances(node,asset,reserves,block):
    require(node.read(asset,"totalSupply()",block=block)==word(888888888000000) and
        node.read(asset,"totalBurned()",block=block)==word(0) and node.read(asset,"decimals()",block=block)==word(6),"token supply/decimals")
    require(node.read(asset,"balanceOf(address)",MARKETING,block=block)==word(3111111108000),"marketing allocation")
    require(sum(ALLOCATIONS)+3111111108000==888888888000000,"allocation conservation")
    for i,r in enumerate(reserves):
        require(node.read(asset,"reserves(uint256)",i,block=block)==addrword(r) and
            node.read(asset,"balanceOf(address)",r,block=block)==word(ALLOCATIONS[i]) and
            node.read(asset,"reserveAmount(uint256)",i,block=block)==word(ALLOCATIONS[i]),"reserve allocation "+str(i))

def safe_digest(wallet,guard,data):
    domain=keccak(encode("bytes32,uint256,address",
        keccak("0x"+b"EIP712Domain(uint256 chainId,address verifyingContract)".hex()),CHAIN,wallet))
    tx=keccak(encode("bytes32,address,uint256,bytes32,uint8,uint256,uint256,uint256,address,address,uint256",
        keccak("0x"+b"SafeTx(address to,uint256 value,bytes data,uint8 operation,uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address refundReceiver,uint256 nonce)".hex()),
        guard,0,keccak(data),0,0,0,0,ZERO,ZERO,0))
    return keccak("0x1901"+domain[2:]+tx[2:])

def principal_code(out,maps,node,block,words):
    # Name compiler groups by unique sentinel getters on a temporary eth_call
    # state override, never by reading the target principal's immutable values.
    artifact=creation(out,"V4CanonicalStakingLocal.sol","V4CanonicalStakePrincipalLocal")
    desc=maps["principal"]
    groups=list(desc["fields"])
    require(len(groups)==5 and set(words)=={"token","tokenHash","start","control","controlHash"},"principal groups")
    probe=patch(artifact,desc,{g:word(i+1) for i,g in enumerate(groups)})
    scratch="0x"+keccak("0x"+b"CLIMB_V4_LOCAL_PRINCIPAL_IMMUTABLE_PROBE".hex())[-40:]
    require(node.code(scratch,block)=="0x","scratch code exists")
    require(int(node.rpc("eth_getBalance",[scratch,block]),16)==0 and
        int(node.rpc("eth_getTransactionCount",[scratch,block]),16)==0,"scratch account exists")
    node.check()
    mapped={}
    for name,value in words.items():
        raw=node.rpc("eth_call",[{"to":scratch,"data":calldata(name+"()")},block,{scratch:{"code":probe}}])
        require(isinstance(raw,str) and re.fullmatch(r"0x[0-9a-fA-F]{64}",raw),"principal probe result")
        n=int(raw,16)
        require(1<=n<=5 and groups[n-1] not in mapped,"principal probe collision")
        mapped[groups[n-1]]=value
    require(set(mapped)==set(groups) and node.code(scratch,block)=="0x","principal probe completeness")
    return patch(artifact,desc,mapped)

def verify_ancillary(out,maps,node,guard,asset,h,asset_hash,reserves,reserve_hashes,calendar,commitment,bootstrap,preblock,block):
    # Predictions use CREATE addresses of already authenticated parents.
    helper=create_address(guard,1)
    policy=create_address(create_address(node.rows[0]["transaction"]["from"].lower(),1),1)
    source=create_address(bootstrap["factory"],1)
    require(node.read(guard,"stageVerifier()",block=preblock)==addrword(helper) and
        node.read(guard,"witnessPolicy()",block=preblock)==addrword(policy),"ancillary parent identities")
    require(keccak(node.code(helper,preblock))==bootstrap["runtimeKeccak"]["stageVerifier"] and
        keccak(node.code(policy,preblock))==bootstrap["runtimeKeccak"]["policy"],"ancillary parent runtimes")
    registry,principal=create_address(helper,1),create_address(helper,2)
    milestone,dao=create_address(reserves[5],1),create_address(reserves[6],1)
    attestation=create_address(policy,1)
    addresses={"registry":registry,"principal":principal,"milestone":milestone,"dao":dao,"attestation":attestation}
    require(len(set(addresses.values()))==5 and all(node.code(a,preblock)=="0x" for a in addresses.values()),"ancillary prebinding state")
    def check(role,file,name,words):
        code=patch(creation(out,file,name),maps[role],words)
        require(node.code(addresses[role],block)==code,role+" exact runtime")
        return keccak(code)
    hashes={}
    hashes["registry"]=check("registry","V4SharedEvidenceLocal.sol","V4SharedEvidenceLocal",
        {"token":addrword(asset),"tokenHash":asset_hash,"memberCount":word(5)})
    require(node.read(guard,"registry()",block=block)==addrword(registry) and
        node.read(guard,"registryHash()",block=block)==hashes["registry"],"registry controller pin")
    require(node.read(registry,"memberCount()",block=block)==word(5),"registry member count")
    for i,r in enumerate(reserves):
        expected=reserve_hashes[i] if i in (1,2,5,6,8) else word(0)
        require(node.read(registry,"memberHash(address)",r,block=block)==expected,"registry member "+str(i))
    for a in (asset,guard,principal,registry):
        require(node.read(registry,"memberHash(address)",a,block=block)==word(0),"unexpected registry member")
    code=principal_code(out,maps,node,block,{"token":addrword(asset),"tokenHash":asset_hash,
        "start":word(calendar),"control":addrword(guard),"controlHash":h})
    require(node.code(principal,block)==code,"principal exact runtime")
    hashes["principal"]=keccak(code)
    rewards=reserves[0]
    require(node.read(rewards,"principal()",block=block)==addrword(principal) and
        node.read(rewards,"principalHash()",block=block)==hashes["principal"] and
        node.read(rewards,"tokenHash()",block=block)==asset_hash and
        node.read(rewards,"reviewer()",block=block)==addrword(REVIEWER),"staking pins")
    require(node.read(principal,"totalLiability()",block=block)==word(0) and
        node.read(asset,"balanceOf(address)",principal,block=block)==word(0) and
        node.read(rewards,"committed()",block=block)==word(0) and node.read(rewards,"paid()",block=block)==word(0),"initial staking state")
    hashes["milestone"]=check("milestone","V4MilestoneLocal.sol","V4MilestoneLocal",
        {"controller":addrword(reserves[5]),"controllerHash":reserve_hashes[5],
         "reviewer":addrword(REVIEWER),"perMilestoneCap":word(1000)})
    hashes["dao"]=check("dao","V4DaoAuthorizationLocal.sol","V4DaoAuthorizationLocal",
        {"source":addrword(source),"sourceHash":bootstrap["runtimeKeccak"]["electorate"],
         "token":addrword(asset),"tokenHash":asset_hash,"controller":addrword(reserves[6]),
         "controllerHash":reserve_hashes[6],"perActionCap":word(1000)})
    for role,i in (("milestone",5),("dao",6)):
        r=reserves[i]
        require(node.read(r,role+"()",block=block)==addrword(addresses[role]) and
            node.read(r,"policyHash()",block=block)==hashes[role] and
            node.read(guard,role+"Hash()",block=block)==hashes[role] and
            node.read(r,"registry()",block=block)==addrword(registry) and
            node.read(r,"registryHash()",block=block)==hashes["registry"] and
            node.read(addresses[role],"spent()",block=block)==word(0),"governance initial "+role)
    context_hash=keccak(encode("string,bytes32[4]","CLIMB_V4_LOCAL_WITNESS_CONTEXT_V1",array([word(i) for i in (11,12,13,14)])))
    domain=keccak(encode("bytes32,bytes32,bytes32,uint256,address",
        keccak("0x"+b"EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)".hex()),
        keccak("0x"+b"CLIMB V4 Local Burn Aware Witness".hex()),keccak("0x"+b"1".hex()),CHAIN,attestation))
    hashes["attestation"]=check("attestation","V4BurnAwareWitnessAttestationLocal.sol","V4BurnAwareWitnessAttestationLocal",
        {"controller":addrword(guard),"reserve":addrword(reserves[10]),"asset":addrword(asset),
         "controllerHash":h,"assetHash":asset_hash,"reserveHash":reserve_hashes[10],"commitment":commitment,
         "contextHash":context_hash,"domainSeparator":domain})
    require(node.read(policy,"attestation()",block=block)==addrword(attestation) and
        node.read(policy,"attestationHash()",block=block)==hashes["attestation"] and
        node.read(policy,"controllerHash()",block=block)==h,"attestation pins")
    for i,k in enumerate((0x45678,0x56789,0x67890)):
        require(node.read(attestation,"witnesses(uint256)",i,block=block)==addrword(keyaddr(k)),"witness order")
    require(node.read(reserves[10],"active()",block=block)==word(0) and
        node.read(reserves[10],"paid()",block=block)==word(0),"legacy reserve remains inactive")
    return {"addresses":addresses,"runtimeKeccak":hashes,"initialStateVerified":True,"observationBlock":block}

def compose(out,descriptions,node,bootstrap,negative=False):
    maps={d["label"]:d for d in descriptions}
    deployer,relayer=[a.lower() for a in node.rpc("eth_accounts",[])[:2]]
    guard=bootstrap["guard"];wallet=bootstrap["wallet"];h=bootstrap["runtimeKeccak"]["controller"]
    modules=[];hashes=[]
    for file,name,pin in MODULES:
        m=node.deploy(name,deployer,creation(out,file,name))
        require(keccak(node.code(m))==pin,"factory runtime pin "+name)
        modules.append(m);hashes.append(pin)
    stage=create_address(deployer,node.nonce(deployer));asset=create_address(stage,1)
    reserves=[create_address(asset,i+1) for i in range(11)]
    commitment=legacy_commitment(asset,reserves[10])
    cfg=tup(guard,MARKETING,TEAM,ADVISOR,array([ZERO]*3),commitment)
    plan=keccak(encode("string,uint256,address,address,"+CONFIG+",bytes32,address[4],bytes32[4]",
        "CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_PLAN_V1",CHAIN,stage,asset,cfg,h,array(modules),array(hashes)))
    require(node.deploy("staged-provenance-factory",deployer,creation(out,
        "V4TransferGatedModularProvenanceLocal.sol","V4TransferGatedModularProvenanceLocal"),encode("bytes32",plan))==stage,"stage prediction")
    require(keccak(node.code(stage))=="0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199","stage runtime pin")
    require(node.read(stage,"planDigest("+CONFIG+",address[4],bytes32[4])",cfg,array(modules),array(hashes))==plan,"stage plan")
    # Pin constructor timestamp before signing/constructing. Only on our owned local node.
    node.check()
    calendar=int(node.rpc("eth_getBlockByNumber",["latest",False])["timestamp"],16)+1
    receipt=node.send("staged-token-construction",relayer,calldata("deploy("+CONFIG+",address[4],bytes32[4])",
        cfg,array(modules),array(hashes)),stage)
    block=receipt["blockNumber"]
    require(int(node.rows[-1]["block"]["timestamp"],16)==calendar,"constructor timestamp")
    token_code=patch(creation(out,"V4TransferGatedModularGenesisLocal.sol","V4TransferGatedModularGenesisLocal"),
        maps["asset"],{"controllerHash":h,"controller":addrword(guard),"marketing":addrword(MARKETING)})
    require(node.code(asset,block)==token_code,"token runtime")
    asset_hash=keccak(token_code)
    reserve_hashes=[]
    manifest=keccak(encode("string,uint256,address,"+CONFIG+",address[4],bytes32[4]",
        "CLIMB_V4_TRANSFER_GATED_MODULAR_GENESIS_LOCAL_V1",CHAIN,asset,cfg,array(modules),array(hashes)))
    for i,r in enumerate(reserves):
        code=reserve_code(out,maps,asset,guard,h,calendar,commitment,i)
        require(node.code(r,block)==code,"reserve runtime "+str(i))
        rh=keccak(code);reserve_hashes.append(rh)
        manifest=keccak(encode("bytes32,uint256,address,bytes32,uint256",manifest,i,r,rh,ALLOCATIONS[i]))
    record=keccak(encode("string,uint256,address,bytes32,address,bytes32,bytes32,address,bytes32",
        "CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_RECORD_V1",CHAIN,stage,plan,asset,asset_hash,manifest,guard,h))
    for i,r in enumerate(reserves):
        record=keccak(encode("bytes32,uint256,address,bytes32,uint256",record,i,r,reserve_hashes[i],ALLOCATIONS[i]))
        require(node.read(stage,"reserveAddress(uint256)",i,block=block)==addrword(r) and
            node.read(stage,"reserveHash(uint256)",i,block=block)==reserve_hashes[i],"stage reserve pins")
    require(node.read(stage,"record()",block=block)==record and node.read(stage,"genesisManifest()",block=block)==manifest and
        node.read(asset,"manifest()",block=block)==manifest and node.read(stage,"token()",block=block)==addrword(asset),"stage record")
    require(node.read(asset,"burnEnabled()",block=block)==word(0) and node.read(guard,"token()",block=block)==addrword(ZERO),"prebinding gate")
    verify_balances(node,asset,reserves,block)
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,block) for a in [stage,asset,*reserves,*modules]}
    construction_gas=int(receipt["gasUsed"],16)
    from_time=calendar
    data=calldata("bindGenesis((address,bytes32,bytes32,address,uint256,uint256))",
        tup(stage,plan,record,MARKETING,from_time,from_time+3600))
    digest=safe_digest(wallet,guard,data)
    require(node.read(wallet,"getTransactionHash(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,uint256)",
        guard,0,data,0,0,0,0,ZERO,ZERO,0)==digest,"independent Safe digest")
    signers=sorted((keyaddr(n),n) for n in (0x12345,0x23456,0x34567))
    q="0x"+"".join(signature(n,digest)[2:] for _,n in signers)
    payload=calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
        guard,0,data,0,0,0,0,ZERO,ZERO,q)
    if negative:
        def binding_state(at):
            return {"safeNonce":node.read(wallet,"nonce()",block=at),
                "owners":node.read(wallet,"getOwners()",block=at),"threshold":node.read(wallet,"getThreshold()",block=at),
                "epoch":node.read(guard,"epoch()",block=at),"token":node.read(guard,"token()",block=at),
                "stage":node.read(guard,"genesisStage()",block=at),"manifest":node.read(guard,"genesisManifest()",block=at),
                "registryHash":node.read(guard,"registryHash()",block=at),
                "registryRevert":node.require_revert(guard,"registry()","InvalidConfig()",at),
                "active":node.read(guard,"transactionActive()",block=at),
                "burnEnabled":node.read(asset,"burnEnabled()",block=at),
                "supply":node.read(asset,"totalSupply()",block=at),
                "balances":[node.read(asset,"balanceOf(address)",r,block=at) for r in [MARKETING,*reserves]],
                "ancillaryCode":{a:node.code(a,at) for a in (
                    create_address(create_address(guard,1),1),create_address(create_address(guard,1),2),
                    create_address(reserves[5],1),create_address(reserves[6],1),
                    create_address(create_address(create_address(deployer,1),1),1))}}
        def safe_payload(d,s):
            return calldata("execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)",
                guard,0,d,0,0,0,0,ZERO,ZERO,s)
        wrong_data=calldata("bindGenesis((address,bytes32,bytes32,address,uint256,uint256))",
            tup(stage,plan,word(int(record,16)^1),MARKETING,from_time,from_time+3600))
        wrong_digest=safe_digest(wallet,guard,wrong_data)
        wrong_q="0x"+"".join(signature(n,wrong_digest)[2:] for _,n in signers)
        for label,bad_payload in (("reject-two-owner-binding",safe_payload(data,q[:2+130*2])),
                                  ("reject-wrong-record-binding",safe_payload(wrong_data,wrong_q))):
            previous=node.rows[-1]["block"]["number"]
            before=binding_state(previous)
            require(before["safeNonce"]==word(0) and before["token"]==addrword(ZERO) and
                before["burnEnabled"]==word(0) and before["registryHash"]==word(0) and
                before["registryRevert"]=="0x35be3ac8" and
                before["active"]==word(0) and all(code=="0x" for code in before["ancillaryCode"].values()),"binding negative initial state")
            rejected=node.send(label,relayer,bad_payload,wallet,expected_status="0x0")
            after=binding_state(rejected["blockNumber"])
            require(before==after,"binding rollback mismatch")
            verify_balances(node,asset,reserves,rejected["blockNumber"])
            node.rows[-1]["rollback"]={"beforeBlock":previous,"afterBlock":rejected["blockNumber"],"before":before,"after":after}
    binding_receipt=node.send("safe-genesis-binding",relayer,payload,wallet)
    bound_block=binding_receipt["blockNumber"]
    require(node.read(guard,"validateConfig()",block=bound_block)=="0x" and
        node.read(wallet,"nonce()",block=bound_block)==word(1) and
        node.read(wallet,"getOwners()",block=bound_block)==encode("address[]",array(bootstrap["owners"])).lower() and
        node.read(wallet,"getThreshold()",block=bound_block)==word(3),"bound Safe state")
    require(node.read(guard,"token()",block=bound_block)==addrword(asset) and node.read(guard,"tokenHash()",block=bound_block)==asset_hash and
        node.read(guard,"genesisStage()",block=bound_block)==addrword(stage) and node.read(guard,"genesisManifest()",block=bound_block)==record and
        node.read(asset,"burnEnabled()",block=bound_block)==word(1),"bound token state")
    verify_balances(node,asset,reserves,bound_block)
    for i,r in enumerate(reserves):
        require(node.read(guard,"reserveAddress(uint256)",i,block=bound_block)==addrword(r) and
            node.read(guard,"reserveHash(uint256)",i,block=bound_block)==reserve_hashes[i] and
            keccak(node.code(r,bound_block))==reserve_hashes[i],"bound reserve identity")
    require(node.code(asset,bound_block)==token_code,"bound asset code")
    ancillary=verify_ancillary(out,maps,node,guard,asset,h,asset_hash,reserves,reserve_hashes,
        calendar,commitment,bootstrap,block,bound_block)
    node.rows[-1]["runtimeSnapshots"]={a:node.code(a,bound_block) for a in [wallet,guard,asset,stage,*reserves,*ancillary["addresses"].values()]}
    return {"stage":stage,"token":asset,"plan":plan,"record":record,"manifest":manifest,
        "tokenRuntime":asset_hash,"reserveAddresses":reserves,"reserveRuntimeHashes":reserve_hashes,
        "calendar":calendar,"constructionReceiptGasUsed":construction_gas,"constructionBlock":block,
        "bindingReceiptGasUsed":int(binding_receipt["gasUsed"],16),"bindingBlock":bound_block,
        "ancillary":ancillary}

def receipt_projection(rows):
    """Compare execution semantics, not a claim of identical block hashes."""
    require(len(rows)==12,"unexpected receipt count")
    return [{"label":r["label"],"inputKeccak":r["inputKeccak"],"inputBytes":r["inputBytes"],
        "sender":r["transaction"]["from"].lower(),"destination":(r["transaction"]["to"] or "").lower(),
        "nonce":r["transaction"]["nonce"],"value":r["transaction"]["value"],
        "input":r["transaction"]["input"].lower(),"gasLimit":r["transaction"]["gas"],
        "gasUsed":r["receipt"]["gasUsed"],"status":r["receipt"]["status"],
        "created":(r["receipt"]["contractAddress"] or "").lower(),
        "blockNumber":r["block"]["number"],"timestamp":r["block"]["timestamp"],
        "runtimeSnapshots":r.get("runtimeSnapshots",{})} for r in rows]

def execute_fresh(out,maps,path,negative=False):
    with LocalNode() as node:
        try:
            expected=experiment(out,maps,node,negative)
            composition=compose(out,maps,node,expected,negative)
        finally:
            path.write_text(json.dumps(node.rows,sort_keys=True,indent=2)+"\n")
    return expected,composition,node.rows

def gas_sensitivity(first,second):
    """Hypothetical caps only: a receipt's gasUsed is a lower bound, not a safe gas limit."""
    require(len(first)==len(second)==12,"gas screen receipt count")
    operations=[]
    for a,b in zip(first,second):
        require(a["label"]==b["label"] and a["receipt"]["status"]==b["receipt"]["status"]=="0x1",
                "gas screen execution identity")
        measured=max(int(r["receipt"]["gasUsed"],16) for r in (a,b))
        require(0<measured<=GAS,"gas screen invalid measurement")
        operations.append({"label":a["label"],"localGasUsed":measured,
                           "illustrativeTenPercentTarget":(measured*110+99)//100})
    scenarios=[]
    # Scenario numbers are NOT sourced public Base or Sepolia limits.
    for cap in (16_777_216,20_000_000,30_000_000):
        scenarios.append({"hypotheticalCap":cap,
            "exceedsMeasuredGas":[r["label"] for r in operations if r["localGasUsed"]>cap],
            "exceedsIllustrativeTarget":[r["label"] for r in operations if r["illustrativeTenPercentTarget"]>cap]})
    return {"scope":"HYPOTHETICAL_LOCAL_GAS_SENSITIVITY_ONLY",
        "baseMainnet":"UNVERIFIED_NO_GO","baseSepolia":"UNVERIFIED_NO_GO",
        "authorization":False,"marginPercent":10,"operations":operations,"scenarios":scenarios,
        "limitations":"gasUsed is not a safe gas limit; no current chain rules, fee, fork or public receipt evidence"}

def run(out,maps,checkout,directory):
    directory.mkdir(parents=True,exist_ok=True)
    first_path=directory/"atomic-bootstrap-receipts.json"
    second_path=directory/"reproduced-bootstrap-receipts.json"
    expected,composition,first=execute_fresh(out,maps,first_path)
    reproduced,reproduced_composition,second=execute_fresh(out,maps,second_path)
    require(expected==reproduced,"bootstrap reproducibility mismatch")
    require(composition==reproduced_composition,"composition reproducibility mismatch")
    projection=receipt_projection(first)
    require(projection==receipt_projection(second),"receipt execution reproducibility mismatch")
    projection_digest=hashlib.sha256(json.dumps(projection,sort_keys=True,separators=(",",":")).encode()).hexdigest()
    negative_path=directory/"negative-bootstrap-receipts.json"
    neg_bootstrap,neg_composition,negative=execute_fresh(out,maps,negative_path,True)
    rejected=[r for r in negative if r["receipt"]["status"]=="0x0"]
    require(len(negative)==16 and len(rejected)==4 and all(r["rollback"]["before"]==r["rollback"]["after"] for r in rejected),"negative receipt coverage")
    require(neg_bootstrap["wallet"]==expected["wallet"] and neg_composition["token"]==composition["token"],"recovery deployment addresses")
    report={"schema":"climb-v4-local-isolated-bootstrap-receipts-v2","checkout":checkout,
            "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO","chainId":CHAIN,
            "scope":"three fresh local London Anvil processes; no public finality or fees",
            "transactionCount":len(first),"receiptsSha256":hashlib.sha256(first_path.read_bytes()).hexdigest(),
            "verified":expected,"composition":composition,
            "gasSensitivity":gas_sensitivity(first,second),
            "reproduction":{"freshNodeRuns":2,"transactionCount":len(second),
                "receiptsSha256":hashlib.sha256(second_path.read_bytes()).hexdigest(),
                "executionProjectionSha256":projection_digest,"exactExecutionMatch":True,
                "blockHashEqualityRequired":False},
            "negativeExecution":{"transactionCount":len(negative),"failedCount":len(rejected),"successfulCount":12,
                "receiptsSha256":hashlib.sha256(negative_path.read_bytes()).hexdigest(),
                "rollbackVerified":True,"recoveryVerified":True,
                "failedLabels":[r["label"] for r in rejected],"recoveredComposition":neg_composition}}
    (directory/"atomic-bootstrap-verification.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_SUCCESSOR_ISOLATED_BOOTSTRAP_RECEIPTS",json.dumps(report,sort_keys=True),flush=True)
    return report
