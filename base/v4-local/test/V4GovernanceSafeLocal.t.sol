// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4GovernanceSafeLocal} from "../src/V4GovernanceSafeLocal.sol";
interface VmGov {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract GovernanceAssetIdentity {}
contract V4GovernanceSafeLocalTest {
    VmGov constant vm=VmGov(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant REVIEWER=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant A=address(0x100003);
    address constant B=address(0x100004);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4GovernanceSafeLocal guard;V4VoteSourceLocal source;
    V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4GovernanceSafeLocal(wallet,address(singleton),REVIEWER,address(new GovernanceAssetIdentity()),source);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        quorum(abi.encodeCall(guard.initialize,(1,1000,1000,START,START+1 hours)));
        milestone=guard.milestone();dao=guard.dao();
    }
    function sigs(bytes memory data,uint256 n) private returns(bytes memory out){return sigsTo(address(guard),data,n);}
    function sigsTo(address to,bytes memory data,uint256 n) private returns(bytes memory out){
        bytes32 h=wallet.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<n;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);out=abi.encodePacked(out,r,s,v);}
    }
    function exec(bytes memory data,bytes memory signatures) private returns(bool){
        return wallet.execTransaction(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function quorum(bytes memory data) private {require(exec(data,sigs(data,3)));}
    function reject(bytes memory data,uint256 n) private {bytes memory signatures=sigs(data,n);vm.expectRevert();exec(data,signatures);}
    function mreq(uint256 n) private pure returns(V4MilestoneLocal.Request memory){
        return V4MilestoneLocal.Request(bytes32(n+100),bytes32(n),PAYEE,10,1,0,START+10 days,bytes32(n+200));
    }
    function dreq(uint256 n) private pure returns(V4DaoAuthorizationLocal.Request memory){
        return V4DaoAuthorizationLocal.Request(PAYEE,20,bytes32(n),1,0,START+10 days,bytes32(n+300));
    }
    function approve(V4MilestoneLocal.Request memory x) private {vm.prank(REVIEWER);milestone.approve(x);}
    function vote(V4DaoAuthorizationLocal.Request memory x) private returns(bytes32 id){
        id=dao.digest(x);vm.prank(A);source.propose(id);
        vm.prank(A);source.vote(id,true);vm.prank(B);source.vote(id,true);
    }
    function mdata(V4MilestoneLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.recordMilestone,(x,block.timestamp,block.timestamp+1 hours));
    }
    function ddata(V4DaoAuthorizationLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.recordDao,(x,block.timestamp,block.timestamp+1 hours));
    }
    function testActualQuorumAndIndependentMilestoneApproval() public {
        V4MilestoneLocal.Request memory x=mreq(1);
        reject(mdata(x),3);approve(x);reject(mdata(x),3);
        vm.warp(START+2 days);reject(mdata(x),2);
        vm.expectRevert();guard.recordMilestone(x,block.timestamp,block.timestamp+1 hours);
        vm.expectRevert();milestone.record(x,1,0);
        quorum(mdata(x));require(milestone.spent()==10&&guard.evidenceUsed(x.evidence));
        reject(mdata(x),3);
    }
    function testActualDaoVoteAndQuorum() public {
        V4DaoAuthorizationLocal.Request memory x=dreq(2);
        reject(ddata(x),3);vote(x);
        vm.warp(START+3 days-1);reject(ddata(x),3);
        vm.warp(START+3 days);reject(ddata(x),2);
        quorum(ddata(x));require(dao.spent()==20&&guard.evidenceUsed(x.evidence));
    }
    function testCrossPolicyEvidenceAndRollback() public {
        V4MilestoneLocal.Request memory x=mreq(1);V4DaoAuthorizationLocal.Request memory y=dreq(1);
        approve(x);vote(y);vm.warp(START+3 days);
        quorum(mdata(x));reject(ddata(y),3);
        require(dao.spent()==0&&!dao.consumed(dao.digest(y)));
        y=dreq(2);reject(ddata(y),3);require(!guard.evidenceUsed(y.evidence));
    }
    function testNominationPermanentlyInvalidatesRecipientContext() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(2);vote(y);
        address[] memory owners=wallet.getOwners();
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],PAYEE,START,START+1 hours));
        quorum(abi.encodeWithSignature("cancelRotation(uint256,uint256)",1,1));
        vm.warp(START+3 days);reject(mdata(x),3);reject(ddata(y),3);
        require(guard.context(PAYEE)==1&&milestone.spent()==0&&dao.spent()==0);
    }
    function testIndependentRolesCannotBecomeOwners() public {
        address[] memory owners=wallet.getOwners();
        reject(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],REVIEWER,START,START+1 hours),3);
        reject(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],A,START,START+1 hours),3);
    }
    function testQuorumCancellationAndOneTimeInitialization() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(2);bytes32 id=vote(y);
        quorum(abi.encodeCall(guard.cancelMilestone,(x,1,START,START+1 hours)));
        quorum(abi.encodeCall(guard.cancelDao,(id,1,START,START+1 hours)));
        reject(abi.encodeCall(guard.initialize,(1,1000,1000,START,START+1 hours)),3);
        vm.warp(START+3 days);reject(mdata(x),3);reject(ddata(y),3);
        require(!guard.evidenceUsed(x.evidence)&&!guard.evidenceUsed(y.evidence)&&guard.daoCancelled(id));
    }

    function testRotationInvalidatesBothApprovedPolicies() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(2);vote(y);
        address[] memory owners=wallet.getOwners();
        address replacement=address(0x100005);
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],replacement,START,START+1 hours));
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        bytes memory signatures=sigsTo(address(wallet),swap,3);
        vm.warp(START+3 days);
        require(wallet.execTransaction(address(wallet),0,swap,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures));
        require(guard.epoch()==2&&wallet.isOwner(replacement));
        reject(mdata(x),3);reject(ddata(y),3);
        require(!guard.evidenceUsed(x.evidence)&&!guard.evidenceUsed(y.evidence));
        x.epoch=2;y.epoch=2;approve(x);vote(y);
        vm.warp(START+6 days);quorum(mdata(x));quorum(ddata(y));
        require(milestone.spent()==10&&dao.spent()==20);
    }
    function testSignedWindowAndExactCalldataLength() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(2);vote(y);
        vm.warp(START+3 days);
        reject(abi.encodeCall(guard.recordMilestone,(x,START,START+1 hours)),3);
        reject(abi.encodeCall(guard.recordDao,(y,block.timestamp+1,block.timestamp+1 hours)),3);
        reject(abi.encodeCall(guard.recordDao,(y,block.timestamp,block.timestamp+1 days+1)),3);
        reject(abi.encodePacked(mdata(x),uint256(0)),3);
        reject(abi.encodePacked(ddata(y),uint256(0)),3);
        require(!guard.evidenceUsed(x.evidence)&&!guard.evidenceUsed(y.evidence));
        quorum(mdata(x));quorum(ddata(y));
    }
    function testChildRuntimeMutationFailsClosedAcrossBothPolicies() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(2);vote(y);
        vm.warp(START+3 days);
        require(guard.milestoneHash()==address(milestone).codehash&&guard.daoHash()==address(dao).codehash);
        bytes memory original=address(milestone).code;
        vm.etch(address(milestone),hex"60006000f3");
        reject(mdata(x),3);reject(ddata(y),3);
        vm.etch(address(milestone),original);
        original=address(dao).code;
        vm.etch(address(dao),hex"60006000f3");
        reject(mdata(x),3);reject(ddata(y),3);
        vm.etch(address(dao),original);
        require(!guard.evidenceUsed(x.evidence)&&!guard.evidenceUsed(y.evidence));
        quorum(mdata(x));quorum(ddata(y));
        require(milestone.spent()==10&&dao.spent()==20);
    }
    function testSourceAndAssetMutationRejectsBothPolicies() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(2);vote(y);
        vm.warp(START+3 days);
        address a=guard.asset();bytes memory original=a.code;
        vm.etch(a,hex"60006000f3");reject(mdata(x),3);reject(ddata(y),3);vm.etch(a,original);
        original=address(source).code;
        vm.etch(address(source),hex"60006000f3");reject(mdata(x),3);reject(ddata(y),3);vm.etch(address(source),original);
        require(!guard.evidenceUsed(x.evidence)&&!guard.evidenceUsed(y.evidence));
        quorum(mdata(x));quorum(ddata(y));
    }
    function testDaoFirstConsumesSharedEvidenceWithoutMilestoneDebit() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(1);vote(y);
        vm.warp(START+3 days);quorum(ddata(y));reject(mdata(x),3);
        require(dao.spent()==20&&milestone.spent()==0&&!milestone.usedMilestone(x.milestone));
    }
    function testFuzz_CompetingGovernanceEvidence(uint256 raw,bool daoFirst) public {
        V4MilestoneLocal.Request memory x=mreq(1);x.amount=1+raw%1000;approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(1);y.amount=x.amount;vote(y);
        vm.warp(START+3 days);
        if(daoFirst){quorum(ddata(y));reject(mdata(x),3);}
        else{quorum(mdata(x));reject(ddata(y),3);}
        require(milestone.spent()+dao.spent()==x.amount&&guard.evidenceUsed(x.evidence));
    }
}
