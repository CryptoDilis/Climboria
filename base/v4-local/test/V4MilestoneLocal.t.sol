// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
interface VmMilestone {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4MilestoneLocalTest {
    VmMilestone constant vm=VmMilestone(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant REVIEWER=address(0x100001);
    address constant PAYEE=address(0x100002);
    uint256 constant START=100 days;
    uint256 constant CAP=15999999984000; // synthetic 10% cap; not production policy
    V4MilestoneLocal gate;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);gate=new V4MilestoneLocal(address(this),REVIEWER,CAP);
    }
    function request(uint256 n,uint256 amount) private pure returns(V4MilestoneLocal.Request memory){
        return V4MilestoneLocal.Request(bytes32(n),bytes32(n+100),PAYEE,amount,1,0,START+10 days,bytes32(n+200));
    }
    function approve(V4MilestoneLocal.Request memory x) private {vm.prank(REVIEWER);gate.approve(x);}
    function testDualRolesDelayAndExactBoundary() public {
        V4MilestoneLocal.Request memory x=request(1,CAP);
        vm.expectRevert();gate.approve(x);approve(x);
        vm.warp(START+48 hours-1);vm.expectRevert();gate.record(x,1,0);
        vm.warp(START+48 hours);vm.prank(REVIEWER);vm.expectRevert();gate.record(x,1,0);
        gate.record(x,1,0);require(gate.spent()==CAP);
        vm.expectRevert();gate.record(x,1,0);
    }
    function testExactPayloadAndDomainBinding() public {
        V4MilestoneLocal.Request memory x=request(1,10);approve(x);
        V4MilestoneLocal other=new V4MilestoneLocal(address(this),REVIEWER,CAP);
        require(other.digest(x)!=gate.digest(x));
        vm.warp(START+48 hours);
        vm.expectRevert();other.record(x,1,0);
        x.recipient=address(0x100003);vm.expectRevert();gate.record(x,1,0);
        x=request(1,11);vm.expectRevert();gate.record(x,1,0);
        x=request(1,10);gate.record(x,1,0);require(gate.spent()==10);
    }
    function testEpochContextAndExactExpiry() public {
        V4MilestoneLocal.Request memory x=request(1,10);approve(x);
        vm.warp(START+48 hours);vm.expectRevert();gate.record(x,2,0);
        vm.expectRevert();gate.record(x,1,2);
        vm.warp(x.deadline);vm.expectRevert();gate.record(x,1,0);require(gate.spent()==0);
    }
    function testCancellationCannotReviveExactApproval() public {
        V4MilestoneLocal.Request memory x=request(1,10);approve(x);
        vm.prank(PAYEE);vm.expectRevert();gate.cancel(x);
        vm.prank(REVIEWER);gate.cancel(x);
        vm.prank(REVIEWER);vm.expectRevert();gate.approve(x);
        vm.warp(START+48 hours);vm.expectRevert();gate.record(x,1,0);
        x=request(2,10);approve(x);gate.cancel(x);
        vm.warp(START+96 hours);vm.expectRevert();gate.record(x,1,0);
        require(gate.spent()==0);
    }
    function testCompetingMilestoneAndEvidenceCannotReplay() public {
        V4MilestoneLocal.Request memory a=request(1,10);
        V4MilestoneLocal.Request memory b=request(2,20);b.milestone=a.milestone;
        V4MilestoneLocal.Request memory c=request(3,30);c.evidence=a.evidence;
        approve(a);approve(b);approve(c);vm.warp(START+48 hours);gate.record(a,1,0);
        vm.expectRevert();gate.record(b,1,0);vm.expectRevert();gate.record(c,1,0);
        require(gate.spent()==10&&!gate.usedEvidence(b.evidence)&&!gate.usedMilestone(c.milestone));
    }
    function testLifetimeAndIndividualCaps() public {
        V4MilestoneLocal.Request memory x=request(1,CAP+1);
        vm.prank(REVIEWER);vm.expectRevert();gate.approve(x);
        for(uint256 i=1;i<=11;++i)approve(request(i,CAP));
        vm.warp(START+48 hours);
        for(uint256 i=1;i<=10;++i)gate.record(request(i,CAP),1,0);
        require(gate.spent()==gate.ALLOCATION());
        vm.expectRevert();gate.record(request(11,CAP),1,0);
        require(!gate.usedMilestone(bytes32(uint256(11))));
    }
    function testInvalidRecipientAndShortWindow() public {
        V4MilestoneLocal.Request memory x=request(1,1);x.recipient=REVIEWER;
        vm.prank(REVIEWER);vm.expectRevert();gate.approve(x);
        x=request(1,1);x.context=1;vm.prank(REVIEWER);vm.expectRevert();gate.approve(x);
        x=request(1,1);x.deadline=START+48 hours;vm.prank(REVIEWER);vm.expectRevert();gate.approve(x);
    }
    function testWrongChainAndChangedReviewerCode() public {
        V4MilestoneLocal.Request memory x=request(1,10);approve(x);vm.warp(START+48 hours);
        vm.chainId(84532);vm.expectRevert();gate.record(x,1,0);
        vm.expectRevert();new V4MilestoneLocal(address(this),REVIEWER,CAP);
        vm.chainId(8453);vm.expectRevert();gate.record(x,1,0);
        vm.chainId(31337);vm.etch(REVIEWER,hex"60006000f3");vm.expectRevert();gate.record(x,1,0);
        require(gate.spent()==0);
    }
    function testFuzz_MilestoneAccounting(uint256 raw,uint256 second) public {
        uint256 a=1+raw%CAP;uint256 b=1+second%CAP;
        V4MilestoneLocal.Request memory x=request(1,a);V4MilestoneLocal.Request memory y=request(2,b);
        approve(x);approve(y);vm.warp(START+48 hours);gate.record(x,1,0);gate.record(y,1,0);
        require(gate.spent()==a+b&&gate.spent()<=gate.ALLOCATION());
    }
}
