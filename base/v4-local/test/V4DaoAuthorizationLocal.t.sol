// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
interface VmDao {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract DaoSyntheticToken {} // identity only; no token operations
contract V4DaoAuthorizationLocalTest {
    VmDao constant vm=VmDao(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant A=address(0x100001);
    address constant B=address(0x100002);
    address constant C=address(0x100003);
    address constant PAYEE=address(0x100004);
    uint256 constant START=100 days;
    uint256 constant CAP=10666666656000;
    V4VoteSourceLocal source;
    V4DaoAuthorizationLocal gate;
    DaoSyntheticToken asset;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        address[] memory voters=new address[](3);voters[0]=A;voters[1]=B;voters[2]=C;
        uint256[] memory weights=new uint256[](3);weights[0]=40;weights[1]=35;weights[2]=25;
        source=new V4VoteSourceLocal(voters,weights,60,1 days);
        asset=new DaoSyntheticToken();gate=new V4DaoAuthorizationLocal(source,address(asset),address(this),CAP);
    }
    function request(uint256 n,uint256 amount) private pure returns(V4DaoAuthorizationLocal.Request memory){
        return V4DaoAuthorizationLocal.Request(PAYEE,amount,bytes32(n),1,0,START+10 days,bytes32(n+100));
    }
    function propose(V4DaoAuthorizationLocal.Request memory x) private returns(bytes32 id){
        id=gate.digest(x);vm.prank(A);source.propose(id);
    }
    function cast(bytes32 id,address voter,bool yes) private {vm.prank(voter);source.vote(id,yes);}
    function pass(V4DaoAuthorizationLocal.Request memory x) private returns(bytes32 id){
        id=propose(x);cast(id,A,true);cast(id,B,true);
    }
    function ready() private {vm.warp(START+3 days);}
    function testVoteFinalityDelayAndController() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);bytes32 id=pass(x);
        (bool ok,)=source.result(id);require(!ok);
        vm.warp(START+1 days);(ok,)=source.result(id);require(ok);
        vm.warp(START+3 days-1);vm.expectRevert();gate.record(x,1,0);
        ready();vm.prank(A);vm.expectRevert();gate.record(x,1,0);
        gate.record(x,1,0);require(gate.spent()==10&&gate.consumed(id));
        vm.expectRevert();gate.record(x,1,0);
    }
    function testInsufficientQuorumAndDefeat() public {
        V4DaoAuthorizationLocal.Request memory a=request(1,10);
        bytes32 id=propose(a);cast(id,A,true);
        V4DaoAuthorizationLocal.Request memory b=request(2,10);
        id=propose(b);cast(id,A,true);cast(id,B,false);cast(id,C,false);
        ready();vm.expectRevert();gate.record(a,1,0);vm.expectRevert();gate.record(b,1,0);
        require(gate.spent()==0);
    }
    function testUnauthorizedDoubleAndLateVoting() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);bytes32 id=propose(x);
        vm.expectRevert();source.propose(bytes32(uint256(99)));
        vm.expectRevert();source.vote(id,true);
        cast(id,A,true);vm.prank(A);vm.expectRevert();source.vote(id,false);
        vm.warp(START+1 days);vm.prank(B);vm.expectRevert();source.vote(id,true);
        vm.prank(A);vm.expectRevert();source.propose(id);
        vm.prank(A);vm.expectRevert();source.cancel(id);
    }
    function testCancelledVoteCannotBeRevived() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);bytes32 id=pass(x);
        vm.prank(B);vm.expectRevert();source.cancel(id);
        vm.prank(A);source.cancel(id);
        vm.prank(C);vm.expectRevert();source.vote(id,true);
        vm.prank(A);vm.expectRevert();source.propose(id);
        ready();vm.expectRevert();gate.record(x,1,0);
    }
    function testActionAndInstanceBinding() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);pass(x);
        V4DaoAuthorizationLocal other=new V4DaoAuthorizationLocal(source,address(asset),address(this),CAP);
        require(gate.digest(x)!=other.digest(x));ready();
        vm.expectRevert();other.record(x,1,0);
        x.amount=11;vm.expectRevert();gate.record(x,1,0);
        x=request(1,10);x.recipient=address(0x100005);vm.expectRevert();gate.record(x,1,0);
        x=request(1,10);gate.record(x,1,0);require(gate.spent()==10);
    }
    function testContextAndExpiry() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);pass(x);ready();
        vm.expectRevert();gate.record(x,2,0);vm.expectRevert();gate.record(x,1,2);
        vm.warp(x.deadline);vm.expectRevert();gate.record(x,1,0);
    }
    function testIndependentEvidenceReplay() public {
        V4DaoAuthorizationLocal.Request memory a=request(1,10);
        V4DaoAuthorizationLocal.Request memory b=request(2,20);b.evidence=a.evidence;
        pass(a);bytes32 id=pass(b);ready();gate.record(a,1,0);
        vm.expectRevert();gate.record(b,1,0);require(!gate.consumed(id)&&gate.spent()==10);
    }
    function testLifetimeAndActionCaps() public {
        for(uint256 i=1;i<=11;++i)pass(request(i,CAP));
        V4DaoAuthorizationLocal.Request memory tooBig=request(12,CAP+1);pass(tooBig);
        ready();vm.expectRevert();gate.record(tooBig,1,0);
        for(uint256 i=1;i<=10;++i)gate.record(request(i,CAP),1,0);
        vm.expectRevert();gate.record(request(11,CAP),1,0);
        require(gate.spent()==gate.ALLOCATION());
    }
    function testPinnedSourceTokenAndChain() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);pass(x);ready();
        vm.chainId(8453);vm.expectRevert();gate.record(x,1,0);
        vm.chainId(84532);vm.expectRevert();gate.record(x,1,0);
        vm.expectRevert();new V4DaoAuthorizationLocal(source,address(asset),address(this),CAP);
        vm.chainId(31337);
        bytes memory code=address(source).code;vm.etch(address(source),hex"60006000f3");
        vm.expectRevert();gate.record(x,1,0);vm.etch(address(source),code);
        code=address(asset).code;vm.etch(address(asset),hex"60006000f3");
        vm.expectRevert();gate.record(x,1,0);vm.etch(address(asset),code);
        gate.record(x,1,0);require(gate.spent()==10);
    }
    function testCastMajorityNotAbsoluteElectorateMajority() public {
        V4DaoAuthorizationLocal.Request memory x=request(1,10);bytes32 id=propose(x);
        cast(id,A,true);cast(id,B,false);
        ready();(bool passed,)=source.result(id);require(passed);
        gate.record(x,1,0);require(gate.spent()==10);
    }
    function testFuzz_VoteWeightAndBudget(uint256 raw,bool support) public {
        V4DaoAuthorizationLocal.Request memory x=request(1,1+raw%CAP);bytes32 id=propose(x);
        cast(id,A,true);cast(id,B,support);cast(id,C,support);ready();
        if(support){gate.record(x,1,0);require(gate.spent()==x.amount);}
        else{vm.expectRevert();gate.record(x,1,0);require(gate.spent()==0);}
        require(gate.spent()<=gate.ALLOCATION());
    }
}
