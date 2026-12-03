// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {BaseGuard} from "safe-contracts/base/GuardManager.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";

// TEST FIXTURE ONLY: no production custody policy, nomination delay or reserve
// authority. Never install on a funded Safe. Characterizes the pinned callback.
contract ReplacementCallbackProbe is BaseGuard {
    Safe immutable wallet;
    bytes32 immutable prefixHash;
    address immutable replacement;
    bool immutable rejectAfter;
    uint256 public observedNonce;
    bytes32 public observedPayload;
    bytes32 public observedTxHash;
    constructor(Safe w,bytes32 h,address r,bool failAfter) {
        require(block.chainid==31337);
        wallet=w;prefixHash=h;replacement=r;rejectAfter=failAfter;
    }
    function digest(uint256 nonce,uint256 from,uint256 until) public view returns(bytes32) {
        return ECDSA.toEthSignedMessageHash(keccak256(abi.encode(
            "CLIMB_V4_LOCAL_CALLBACK_PROBE_V1",block.chainid,address(this),address(wallet),
            prefixHash,nonce,from,until)));
    }
    function parse(bytes calldata data) external pure returns(bytes32,uint256,uint256,bytes memory) {
        require(data.length==261,"length");
        (uint256 from,uint256 until)=abi.decode(data[132:196],(uint256,uint256));
        return (keccak256(data[:132]),from,until,data[196:]);
    }
    function checkTransaction(address to,uint256 value,bytes memory data,Enum.Operation operation,
        uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address payable refundReceiver,
        bytes memory signatures,address) external override {
        require(msg.sender==address(wallet)&&block.chainid==31337);
        require(to==address(wallet)&&value==0&&operation==Enum.Operation.Call);
        require(safeTxGas==0&&baseGas==0&&gasPrice==0&&gasToken==address(0)&&refundReceiver==address(0));
        require(signatures.length==195);
        _observe(data);
    }
    function _observe(bytes memory data) private {
        (bytes32 h,uint256 from,uint256 until,bytes memory sig)=this.parse(data);
        require(h==prefixHash&&from<=block.timestamp&&block.timestamp<until&&until-from<=1 days);
        uint256 current=wallet.nonce();
        require(current>0&&ECDSA.recover(digest(current-1,from,until),sig)==replacement);
        observedNonce=current;observedPayload=keccak256(data);
    }
    function checkAfterExecution(bytes32 txHash,bool success) external override {
        require(msg.sender==address(wallet)&&success);
        require(wallet.nonce()==observedNonce&&wallet.isOwner(replacement));
        observedTxHash=txHash;
        require(!rejectAfter,"synthetic post-execution failure");
    }
}
interface VmReplacementCallback {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function expectRevert() external;
}
contract V4ReplacementCallbackLocalTest {
    VmReplacementCallback constant vm=VmReplacementCallback(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant REPLACEMENT_KEY=0x89012;
    uint256[3] keys=[uint256(0x12345),0x23456,0x34567];
    Safe account;
    ReplacementCallbackProbe probe;
    address oldOwner=address(0x100004);
    address next;
    bytes prefix;
    function setUp() public { setupProbe(false); }
    function setupProbe(bool failAfter) private {
        vm.chainId(31337);vm.warp(START);
        Safe singleton=new Safe();
        account=Safe(payable(address(new SafeProxy(address(singleton)))));
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);
        owners[3]=oldOwner;owners[4]=address(0x100005);
        next=vm.addr(REPLACEMENT_KEY);
        prefix=abi.encodePacked(abi.encodeCall(account.swapOwner,(owners[2],oldOwner,next)),uint256(1));
        probe=new ReplacementCallbackProbe(account,keccak256(prefix),next,failAfter);
        V4LocalGuardBootstrap installer=new V4LocalGuardBootstrap();
        account.setup(owners,3,address(installer),abi.encodeCall(installer.install,(address(probe))),
            address(0),address(0),0,payable(address(0)));
    }
    function txHash(bytes memory data) private view returns(bytes32) {
        return account.getTransactionHash(address(account),0,data,Enum.Operation.Call,0,0,0,address(0),address(0),account.nonce());
    }
    function sig(uint256 key,bytes32 d) private returns(bytes memory) {
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(key,d);return abi.encodePacked(r,s,v);
    }
    function quorum(bytes memory data) private returns(bytes memory out) {
        uint256[3] memory k=keys;
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)
            if(vm.addr(k[i])>vm.addr(k[j]))(k[i],k[j])=(k[j],k[i]);
        bytes32 d=txHash(data);
        for(uint256 i;i<3;++i)out=abi.encodePacked(out,sig(k[i],d));
    }
    function payload(uint256 nonce,uint256 from,uint256 until,uint256 key) private returns(bytes memory) {
        return abi.encodePacked(prefix,from,until,sig(key,probe.digest(nonce,from,until)));
    }
    function execute(bytes memory data,bytes memory signatures) private {
        require(account.execTransaction(address(account),0,data,Enum.Operation.Call,0,0,0,
            address(0),payable(address(0)),signatures));
    }
    function reject(bytes memory data) private {
        bytes memory q=quorum(data);
        vm.expectRevert();account.execTransaction(address(account),0,data,Enum.Operation.Call,0,0,0,
            address(0),payable(address(0)),q);
        require(account.nonce()==0&&account.isOwner(oldOwner)&&!account.isOwner(next));
        require(probe.observedNonce()==0&&probe.observedPayload()==0&&probe.observedTxHash()==0);
    }
    function testCallbackObservesIncrementedNonceAndExactSignedPayload() public {
        bytes memory data=payload(0,START,START+1 hours,REPLACEMENT_KEY);
        bytes32 expected=txHash(data);
        execute(data,quorum(data));
        require(probe.observedNonce()==1&&account.nonce()==1);
        require(probe.observedPayload()==keccak256(data)&&probe.observedTxHash()==expected);
        require(account.isOwner(next)&&!account.isOwner(oldOwner)&&account.getThreshold()==3&&account.getOwners().length==5);
    }
    function testCallbackRejectsPostIncrementNonceAndWrongKey() public {
        reject(payload(1,START,START+1 hours,REPLACEMENT_KEY));
        reject(payload(0,START,START+1 hours,keys[0]));
        reject(payload(0,START-1 hours,START,REPLACEMENT_KEY));
        execute(payload(0,START,START+1 hours,REPLACEMENT_KEY),quorum(payload(0,START,START+1 hours,REPLACEMENT_KEY)));
        require(account.nonce()==1&&account.isOwner(next));
    }
    function testCallbackRejectsMissingTrailingAndAlteredPrefix() public {
        bytes memory good=payload(0,START,START+1 hours,REPLACEMENT_KEY);
        reject(prefix);
        reject(abi.encodePacked(good,bytes1(0)));
        bytes memory altered=payload(0,START,START+1 hours,REPLACEMENT_KEY);
        altered[131]=bytes1(uint8(2));
        reject(altered);
        execute(good,quorum(good));
        require(account.nonce()==1&&account.isOwner(next));
    }

    function testCallbackRejectsMalleableAndMalformedReplacementSignature() public {
        uint256 order=0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(REPLACEMENT_KEY,probe.digest(0,START,START+1 hours));
        bytes memory highS=abi.encodePacked(prefix,START,START+1 hours,r,bytes32(order-uint256(s)),uint8(55-v));
        reject(highS);
        reject(abi.encodePacked(prefix,START,START+1 hours,r,s,uint8(0)));
        reject(abi.encodePacked(prefix,START,START+1 hours,bytes32(0),bytes32(0),uint8(27)));
        reject(abi.encodePacked(prefix,START,START+1 hours,r,s));
        bytes memory good=payload(0,START,START+1 hours,REPLACEMENT_KEY);
        execute(good,quorum(good));
        require(account.nonce()==1&&account.isOwner(next));
    }
    function testCallbackPostExecutionFailureRollsBackSwapAndProbeWrites() public {
        setupProbe(true);
        bytes memory good=payload(0,START,START+1 hours,REPLACEMENT_KEY);
        // The replacement signature and quorum are valid; the probe deliberately
        // fails only after observing the completed swap inside the after hook.
        reject(good);
        require(account.getThreshold()==3&&account.getOwners().length==5);
        setupProbe(false);
        good=payload(0,START,START+1 hours,REPLACEMENT_KEY);
        execute(good,quorum(good));
        require(account.nonce()==1&&account.isOwner(next));
    }
}
