#!/usr/bin/env python3
"""Local-only receipt experiment, phase one: atomic successor bootstrap.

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
        if "error" in obj: raise RuntimeError(method+": "+str(obj["error"]))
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
    def send(self,label,sender,data,target=None):
        self.check()
        n=self.nonce(sender)
        tx={"from":sender,"data":data,"gas":hex(GAS),"gasPrice":hex(2_000_000_000),
            "nonce":hex(n),"value":"0x0"}
        if target is not None: tx["to"]=target
        h=self.rpc("eth_sendTransaction",[tx])
        # Save the submission before reading a possibly still-pending receipt.
        # Do not retry eth_sendTransaction, change nonce or force empty blocks.
        row={"label":label,"submittedHash":h,"expectedTransaction":tx,
             "transaction":None,"receipt":None,"block":None,
             "inputKeccak":keccak(data),"inputBytes":(len(data)-2)//2}
        self.rows.append(row)
        require(isinstance(h,str) and re.fullmatch(r"0x[0-9a-f]{64}",h),"invalid submitted transaction hash")
        receipt,actual,block=wait_mined(self.rpc,h,row)
        self.check()
        require(receipt["status"]=="0x1" and receipt["transactionHash"]==h==actual["hash"],"transaction failed: "+label)
        require(isinstance(actual,dict) and isinstance(block,dict),"invalid transaction/block response")
        require(actual["blockHash"]==receipt["blockHash"]==block["hash"] and
                actual["blockNumber"]==receipt["blockNumber"]==block["number"] and h in block["transactions"],"receipt/block mismatch")
        require(actual["from"].lower()==sender and int(actual["nonce"],16)==n and
                actual["input"].lower()==data.lower() and int(actual["value"],16)==0,"transaction plan mismatch")
        require((actual["to"].lower() if actual["to"] else None)==target,"destination mismatch")
        require(0<int(receipt["gasUsed"],16)<=int(actual["gas"],16)==GAS,"gas accounting mismatch")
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

def experiment(out,descriptions,node):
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

def run(out,maps,checkout,directory):
    directory.mkdir(parents=True,exist_ok=True)
    with LocalNode() as node:
        try:
            expected=experiment(out,maps,node)
        finally:
            (directory/"atomic-bootstrap-receipts.json").write_text(json.dumps(node.rows,sort_keys=True,indent=2)+"\n")
    report={"schema":"climb-v4-local-isolated-bootstrap-receipts-v1","checkout":checkout,
            "releaseStatus":"TESTNET_NO_GO_MAINNET_NO_GO","chainId":CHAIN,
            "scope":"fresh local London Anvil; bootstrap only; no public finality or fees",
            "transactionCount":len(node.rows),"receiptsSha256":hashlib.sha256((directory/"atomic-bootstrap-receipts.json").read_bytes()).hexdigest(),"verified":expected}
    (directory/"atomic-bootstrap-verification.json").write_text(json.dumps(report,sort_keys=True,indent=2)+"\n")
    print("V4_SUCCESSOR_ISOLATED_BOOTSTRAP_RECEIPTS",json.dumps(report,sort_keys=True),flush=True)
    return report
