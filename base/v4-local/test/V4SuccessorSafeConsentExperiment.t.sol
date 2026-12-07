// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {V4LocalEpochGuard,V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";

/// @notice Actual local Safe transaction boundary with simulated binding only.
/// No token, registry creation, transfer enable, custody or production authority.
contract V4SuccessorSafeConsentExperiment is V4LocalEpochGuard {
    error ConsentDenied();
    error SimulatedBindingFailure();
    bytes32 public immutable candidate;
    bytes32 public consumed;
    bool public simulatedBound;
    struct Request {uint256 epoch;uint256 nonce;uint256 from;uint256 until;}
    constructor(Safe w,address implementation,bytes32 id) V4LocalEpochGuard(w,implementation){
        if(id==0)revert ConsentDenied();
        candidate=id;
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_SAFE_SUCCESSOR_CONSENT_EXPERIMENT_V1",
            block.chainid,address(this),address(this).codehash,address(wallet),address(wallet).codehash,candidate,x));
    }
    function _policyCallAllowed(bytes4 selector,uint256 size) internal pure override returns(bool){
        return selector==this.consumeAndSimulateBinding.selector&&size==644;
    }
    function consumeAndSimulateBinding(Request calldata x,bytes32[15] calldata signatures,bool failBinding) external onlyWallet {
        validateConfig();
        _authorizationWindow(x.from,x.until);
        // Safe increments its nonce before guard checkTransaction and target execution.
        if(!transactionActive||consumed!=0||simulatedBound||pending.digest!=0||
           x.epoch!=epoch||x.nonce!=wallet.nonce()-1)revert ConsentDenied();
        bytes32 id=digest(x);
        address last;
        for(uint256 i;i<5;++i){
            uint256 v=uint256(signatures[i*3+2]);
            if(v!=27&&v!=28)revert ConsentDenied();
            (address signer,ECDSA.RecoverError err)=ECDSA.tryRecover(id,uint8(v),signatures[i*3],signatures[i*3+1]);
            if(err!=ECDSA.RecoverError.NoError||signer<=last||signer.code.length!=0||!wallet.isOwner(signer))revert ConsentDenied();
            last=signer;
        }
        consumed=id;simulatedBound=true;
        if(failBinding)revert SimulatedBindingFailure();
    }
}
interface IV4SuccessorSafeConsentVm {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function expectRevert() external;
}
contract V4SuccessorSafeConsentExperimentTest {
    IV4SuccessorSafeConsentVm private constant vm=IV4SuccessorSafeConsentVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    Safe private wallet;
    V4SuccessorSafeConsentExperiment private guard;
    uint256[5] private keys;
    function setUp() public {
        vm.chainId(31337);vm.warp(100 days);
        address[] memory owners=new address[](5);
        for(uint256 i;i<5;++i){keys[i]=i+100;owners[i]=vm.addr(keys[i]);}
        for(uint256 i;i<5;++i)for(uint256 j=i+1;j<5;++j)if(owners[j]<owners[i]){
            (owners[i],owners[j])=(owners[j],owners[i]);(keys[i],keys[j])=(keys[j],keys[i]);
        }
        Safe singleton=new Safe();
        wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4SuccessorSafeConsentExperiment(wallet,address(singleton),keccak256("synthetic successor commitment"));
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        guard.validateConfig();
    }
    function _request() private view returns(V4SuccessorSafeConsentExperiment.Request memory){
        return V4SuccessorSafeConsentExperiment.Request(guard.epoch(),wallet.nonce(),block.timestamp,block.timestamp+1 hours);
    }
    function _consent(V4SuccessorSafeConsentExperiment.Request memory x) private returns(bytes32[15] memory sigs){
        bytes32 id=guard.digest(x);
        for(uint256 i;i<5;++i){
            (uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],id);
            sigs[i*3]=r;sigs[i*3+1]=s;sigs[i*3+2]=bytes32(uint256(v));
        }
    }
    function _safeSigs(bytes memory data,uint256 count) private returns(bytes memory out){
        return _safeSigsTo(address(guard),data,count);
    }
    function _safeSigsTo(address to,bytes memory data,uint256 count) private returns(bytes memory out){
        bytes32 id=wallet.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<count;++i){
            (uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],id);out=abi.encodePacked(out,r,s,v);
        }
    }
    function _exec(bytes memory data,bytes memory sigs) private returns(bool){
        return wallet.execTransaction(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
    }
    function _reject(bytes memory data,uint256 count) private {
        bytes memory sigs=_safeSigs(data,count);vm.expectRevert();_exec(data,sigs);
    }
    function _quorum(bytes memory data) private {require(_exec(data,_safeSigs(data,3)),"Safe call failed");}
    function _data(V4SuccessorSafeConsentExperiment.Request memory x,bytes32[15] memory sigs,bool failBinding) private view returns(bytes memory){
        return abi.encodeCall(guard.consumeAndSimulateBinding,(x,sigs,failBinding));
    }
    function testActualSafeConsentRollbackRetryAndReplay() external {
        V4SuccessorSafeConsentExperiment.Request memory x=_request();
        bytes32[15] memory sigs=_consent(x);
        vm.expectRevert();guard.consumeAndSimulateBinding(x,sigs,false);
        _reject(_data(x,sigs,false),2);
        bytes32[15] memory missing=sigs;missing[14]=0;
        _reject(_data(x,missing,false),3);
        sigs=_consent(x);
        _reject(bytes.concat(_data(x,sigs,false),hex"00"),3);
        _reject(_data(x,sigs,true),3);
        require(wallet.nonce()==0&&guard.consumed()==0&&!guard.simulatedBound()&&!guard.transactionActive(),"atomic rollback");
        _quorum(_data(x,sigs,false));
        require(wallet.nonce()==1&&guard.consumed()==guard.digest(x)&&guard.simulatedBound()&&!guard.transactionActive(),"atomic success");
        x=_request();sigs=_consent(x);_reject(_data(x,sigs,false),3);
        require(wallet.nonce()==1&&guard.simulatedBound(),"replay state");
    }
    function testActualSafeNonceInvalidationAndFreshConsent() external {
        V4SuccessorSafeConsentExperiment.Request memory x=_request();
        bytes32[15] memory sigs=_consent(x);
        _quorum(abi.encodeCall(guard.invalidateAuthorization,(guard.epoch(),wallet.nonce())));
        require(wallet.nonce()==1&&guard.consumed()==0,"nonce invalidation");
        _reject(_data(x,sigs,false),3);
        require(wallet.nonce()==1&&!guard.simulatedBound(),"stale nonce state");
        x=_request();sigs=_consent(x);
        _quorum(_data(x,sigs,false));
        require(wallet.nonce()==2&&guard.consumed()==guard.digest(x)&&!guard.transactionActive(),"fresh consent");
    }
    function _nominate(address replacement) private returns(address previous,address oldOwner){
        oldOwner=vm.addr(keys[4]);
        address[] memory owners=wallet.getOwners();
        for(uint256 i;i<owners.length;++i)if(owners[i]==oldOwner){
            previous=i==0?address(1):owners[i-1];
        }
        require(previous!=address(0),"owner predecessor");
        _quorum(abi.encodeCall(guard.scheduleRotation,(guard.epoch(),previous,oldOwner,replacement,
            block.timestamp,block.timestamp+1 hours)));
    }
    function _swap(bytes memory data,bool allowed) private {
        bytes memory sigs=_safeSigsTo(address(wallet),data,3);
        if(!allowed)vm.expectRevert();
        bool ok=wallet.execTransaction(address(wallet),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        if(allowed)require(ok,"rotation failed");
    }
    function testActualSafeRotationRejectsOldOwnersAndEpoch() external {
        address replacement=vm.addr(999);
        (address previous,address oldOwner)=_nominate(replacement);
        bytes memory data=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",
            previous,oldOwner,replacement),guard.rotationSerial());
        _swap(data,false);
        require(wallet.nonce()==1&&guard.epoch()==1,"early rotation state");
        vm.warp(block.timestamp+2 days);
        _swap(data,true);
        require(wallet.nonce()==2&&guard.epoch()==2&&wallet.isOwner(replacement)&&!wallet.isOwner(oldOwner),"rotation state");
        (bytes32 pendingDigest,,,,)=guard.pending();
        require(pendingDigest==0,"rotation not cleared");
        V4SuccessorSafeConsentExperiment.Request memory x=_request();
        x.epoch=1;
        _reject(_data(x,_consent(x),false),3);
        x=_request();
        _reject(_data(x,_consent(x),false),3);
        require(wallet.nonce()==2&&guard.consumed()==0&&!guard.simulatedBound()&&!guard.transactionActive(),"stale owner rollback");
        keys[4]=999;
        for(uint256 i;i<5;++i)for(uint256 j=i+1;j<5;++j)if(vm.addr(keys[i])>vm.addr(keys[j])){
            (keys[i],keys[j])=(keys[j],keys[i]);
        }
        _quorum(_data(x,_consent(x),false));
        require(wallet.nonce()==3&&guard.consumed()==guard.digest(x)&&guard.simulatedBound(),"replacement consent");
    }
    function testActualSafePendingRotationBlocksConsentUntilCancelled() external {
        _nominate(vm.addr(999));
        V4SuccessorSafeConsentExperiment.Request memory x=_request();
        bytes32[15] memory sigs=_consent(x);
        _reject(_data(x,sigs,false),3);
        require(wallet.nonce()==1&&guard.consumed()==0&&!guard.simulatedBound(),"pending rollback");
        _quorum(abi.encodeCall(guard.cancelRotation,(guard.epoch(),guard.rotationSerial())));
        require(wallet.nonce()==2&&guard.epoch()==1,"cancel state");
        _reject(_data(x,sigs,false),3);
        x=_request();
        _quorum(_data(x,_consent(x),false));
        require(wallet.nonce()==3&&guard.consumed()==guard.digest(x)&&!guard.transactionActive(),"cancel recovery");
    }

}
