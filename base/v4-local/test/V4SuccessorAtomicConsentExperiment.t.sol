// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";

interface IV4AtomicConsentController {
    function epoch() external view returns(uint256);
    function nonce() external view returns(uint256);
    function active() external view returns(bool);
    function isOwner(address) external view returns(bool);
    function ownerCount() external view returns(uint256);
}

/// @notice Synthetic one-shot consent state machine, not an actual Safe guard.
/// No token, transfer, external callback, or release capability.
contract V4AtomicConsentExperiment {
    error Denied();
    IV4AtomicConsentController public immutable controller;
    bytes32 public immutable controllerHash;
    bytes32 public immutable candidate;
    bytes32 public consumed;
    struct Request {uint256 epoch;uint256 nonce;uint256 from;uint256 until;}
    constructor(IV4AtomicConsentController c,bytes32 id){
        if(block.chainid!=31337||address(c).code.length==0||id==0)revert Denied();
        controller=c;controllerHash=address(c).codehash;candidate=id;
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_ATOMIC_CONSENT_EXPERIMENT_V1",block.chainid,
            address(this),address(controller),controllerHash,candidate,x));
    }
    function consume(Request calldata x,bytes[] calldata signatures) external {
        if(block.chainid!=31337||msg.sender!=address(controller)||address(controller).codehash!=controllerHash||
           consumed!=0||!controller.active()||controller.ownerCount()!=5||
           x.epoch!=controller.epoch()||x.nonce!=controller.nonce()||x.from>block.timestamp||
           x.until<=block.timestamp||x.until<=x.from||x.until-x.from>1 days||signatures.length!=5)revert Denied();
        bytes32 id=digest(x);address last;
        for(uint256 i;i<5;++i){
            if(signatures[i].length!=65)revert Denied();
            (address signer,ECDSA.RecoverError err)=ECDSA.tryRecover(id,signatures[i]);
            if(err!=ECDSA.RecoverError.NoError||signer<=last||signer.code.length!=0||!controller.isOwner(signer))revert Denied();
            last=signer;
        }
        consumed=id;
    }
}
contract V4AtomicConsentControllerFixture is IV4AtomicConsentController {
    error SimulatedBindingFailure();
    mapping(address=>bool) public override isOwner;
    uint256 public constant override ownerCount=5;
    uint256 public override epoch=1;
    uint256 public override nonce;
    bool public override active;
    bool public bound;
    constructor(address[5] memory owners){
        for(uint256 i;i<5;++i){require(owners[i]!=address(0)&&!isOwner[owners[i]]);isOwner[owners[i]]=true;}
    }
    V4AtomicConsentExperiment public installed;
    function setup(bytes32 candidate) external {
        require(address(installed)==address(0));
        installed=new V4AtomicConsentExperiment(this,candidate);
    }
    function advance() external {epoch++;nonce++;}
    function execute(V4AtomicConsentExperiment.Request calldata x,bytes[] calldata sigs,bool failBinding) external {
        require(!active);
        active=true;
        installed.consume(x,sigs);
        bound=true;
        nonce++;
        if(failBinding)revert SimulatedBindingFailure();
        active=false;
    }
}
interface IV4AtomicConsentVm {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
}
contract V4SuccessorAtomicConsentExperimentTest {
    IV4AtomicConsentVm private constant vm=IV4AtomicConsentVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    function _fixture() private returns(V4AtomicConsentControllerFixture h,uint256[5] memory keys){
        vm.chainId(31337);vm.warp(100 days);
        address[5] memory owners;
        for(uint256 i;i<5;++i){keys[i]=i+100;owners[i]=vm.addr(keys[i]);}
        for(uint256 i;i<5;++i)for(uint256 j=i+1;j<5;++j)if(owners[j]<owners[i]){
            (owners[i],owners[j])=(owners[j],owners[i]);(keys[i],keys[j])=(keys[j],keys[i]);
        }
        h=new V4AtomicConsentControllerFixture(owners);
        h.setup(keccak256("synthetic successor"));
    }
    function _sigs(V4AtomicConsentExperiment g,V4AtomicConsentExperiment.Request memory x,uint256[5] memory keys)
        private returns(bytes[] memory s){
        s=new bytes[](5);bytes32 id=g.digest(x);
        for(uint256 i;i<5;++i){(uint8 v,bytes32 r,bytes32 t)=vm.sign(keys[i],id);s[i]=abi.encodePacked(r,t,v);}
    }
    function testAtomicConsentRollbackAndOneShotReplay() external {
        (V4AtomicConsentControllerFixture h,uint256[5] memory keys)=_fixture();
        V4AtomicConsentExperiment g=h.installed();
        V4AtomicConsentExperiment.Request memory x=V4AtomicConsentExperiment.Request(1,0,block.timestamp,block.timestamp+1 hours);
        bytes[] memory sigs=_sigs(g,x,keys);
        try g.consume(x,sigs){revert("direct consumption accepted");}catch{}
        try h.execute(x,sigs,true){revert("failure accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("SimulatedBindingFailure()")),"wrong rollback reason");
        }
        require(g.consumed()==0&&!h.bound()&&!h.active()&&h.nonce()==0,"rollback failed");
        h.execute(x,sigs,false);
        require(g.consumed()==g.digest(x)&&h.bound()&&!h.active()&&h.nonce()==1,"consume failed");
        x.nonce=1;sigs=_sigs(g,x,keys);
        try h.execute(x,sigs,false){revert("second consent accepted");}catch{}
        require(h.nonce()==1&&h.bound(),"replay altered state");
    }
    function testAtomicConsentStaleAndCrossInstanceDenied() external {
        (V4AtomicConsentControllerFixture h,uint256[5] memory keys)=_fixture();
        V4AtomicConsentExperiment g=h.installed();
        V4AtomicConsentExperiment.Request memory x=V4AtomicConsentExperiment.Request(1,0,block.timestamp,block.timestamp+1 hours);
        bytes[] memory sigs=_sigs(g,x,keys);
        (V4AtomicConsentControllerFixture other,)=_fixture();
        try other.execute(x,sigs,false){revert("cross instance accepted");}catch{}
        h.advance();
        try h.execute(x,sigs,false){revert("stale consent accepted");}catch{}
        require(g.consumed()==0&&!h.bound()&&h.nonce()==1&&other.installed().consumed()==0,"denial altered state");
        x.epoch=2;x.nonce=1;sigs=_sigs(g,x,keys);
        h.execute(x,sigs,false);
        require(g.consumed()==g.digest(x)&&h.nonce()==2,"fresh consent denied");
    }
}
