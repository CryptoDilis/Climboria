// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4LiquidityLifecycleLocal as Model} from "../src/V4LiquidityLifecycleLocal.sol";
interface VmLiquidityLifecycle {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4LiquidityLifecycleLocalTest {
    VmLiquidityLifecycle constant vm=VmLiquidityLifecycle(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant REVIEWER=address(0x100001);
    address constant OTHER=address(0x100002);
    Model m;
    function setUp() public {vm.chainId(31337);vm.warp(START);m=new Model(address(this),REVIEWER);}
    function initial() private pure returns(Model.Initial memory){
        return Model.Initial(bytes32(uint256(1)),bytes32(uint256(2)),bytes32(uint256(3)),100,200,START+1080 days);
    }
    function review(bytes32 d) private {vm.prank(REVIEWER);m.review(d);}
    function lock() private {Model.Initial memory x=initial();review(m.initialDigest(x));m.recordInitial(x);}
    function migration() private view returns(Model.Migration memory){
        return Model.Migration(m.position(),bytes32(uint256(4)),bytes32(uint256(5)),100,90,m.lockUntil(),m.epoch(),m.nextNonce(),block.timestamp+15 days);
    }
    function receipt() private view returns(Model.Receipt memory){return Model.Receipt(bytes32(uint256(4)),bytes32(uint256(6)),95,m.lockUntil()+1 days);}
    function schedule(Model.Migration memory x) private returns(bytes32 id){id=m.migrationDigest(x);review(id);m.schedule(x);}
    function testInitialAllocationAndExactHorizon() public {
        require(m.ALLOCATION()==177777777600000&&m.remainingAllocation()==m.ALLOCATION());
        lock();require(m.committedClimb()==100&&m.remainingAllocation()==m.ALLOCATION()-100&&m.lockUntil()==START+1080 days);
        require(m.usedPosition(bytes32(uint256(1)))&&m.usedEvidence(bytes32(uint256(2))));
        vm.expectRevert();m.recordInitial(initial());
    }
    function testInitialRejectsInvalidFundingEvidenceAndHorizon() public {
        Model.Initial memory x=initial();
        x.quoteRaw=0;review(m.initialDigest(x));vm.expectRevert();m.recordInitial(x);
        x=initial();x.climbRaw=m.ALLOCATION()+1;review(m.initialDigest(x));vm.expectRevert();m.recordInitial(x);
        x=initial();x.lockEvidence=x.fundingEvidence;review(m.initialDigest(x));vm.expectRevert();m.recordInitial(x);
        x=initial();x.until--;review(m.initialDigest(x));vm.expectRevert();m.recordInitial(x);
        require(m.position()==0&&m.committedClimb()==0);
    }
    function testSeparateReviewAndControllerRequired() public {
        Model.Initial memory x=initial();bytes32 d=m.initialDigest(x);
        vm.expectRevert();m.recordInitial(x);
        vm.prank(OTHER);vm.expectRevert();m.review(d);
        review(d);vm.prank(REVIEWER);vm.expectRevert();m.recordInitial(x);
        m.recordInitial(x);
        Model.Migration memory p=migration();bytes32 id=m.migrationDigest(p);
        vm.expectRevert();m.schedule(p);review(id);
        vm.prank(OTHER);vm.expectRevert();m.schedule(p);
        m.schedule(p);
        vm.prank(REVIEWER);vm.expectRevert();m.cancel(id);
    }
    function testExactDelayAndRelockConservation() public {
        lock();Model.Migration memory x=migration();bytes32 id=schedule(x);Model.Receipt memory y=receipt();
        review(m.receiptDigest(id,y));
        vm.warp(START+14 days-1);vm.expectRevert();m.execute(x,y);
        vm.warp(START+14 days);m.execute(x,y);
        require(m.position()==y.positionId&&m.lockUntil()==y.until&&m.status(id)==3&&m.pending()==0);
        require(m.committedClimb()==100&&m.remainingAllocation()==m.ALLOCATION()-100);
        vm.expectRevert();m.execute(x,y);vm.expectRevert();m.schedule(x);
    }
    function testInvalidMigrationAndReceiptFailClosed() public {
        lock();Model.Migration memory x=migration();
        x.toPosition=m.position();review(m.migrationDigest(x));vm.expectRevert();m.schedule(x);
        x=migration();x.preserveUntil--;review(m.migrationDigest(x));vm.expectRevert();m.schedule(x);
        x=migration();x.announcement=bytes32(uint256(2));review(m.migrationDigest(x));vm.expectRevert();m.schedule(x);
        x=migration();x.deadline=START+14 days;review(m.migrationDigest(x));vm.expectRevert();m.schedule(x);
        x=migration();bytes32 id=schedule(x);vm.warp(START+14 days);
        Model.Receipt memory y=receipt();vm.expectRevert();m.execute(x,y);
        y.output=89;review(m.receiptDigest(id,y));vm.expectRevert();m.execute(x,y);
        y=receipt();y.until=m.lockUntil()-1;review(m.receiptDigest(id,y));vm.expectRevert();m.execute(x,y);
        y=receipt();y.positionId=m.position();review(m.receiptDigest(id,y));vm.expectRevert();m.execute(x,y);
        y=receipt();y.lockEvidence=x.announcement;review(m.receiptDigest(id,y));vm.expectRevert();m.execute(x,y);
        require(m.status(id)==1&&m.position()==x.fromPosition&&m.pending()==id);
        y=receipt();review(m.receiptDigest(id,y));m.execute(x,y);
    }
    function testCancellationAndEpochInvalidation() public {
        lock();Model.Migration memory x=migration();bytes32 id=schedule(x);
        m.cancel(id);require(m.status(id)==2&&m.pending()==0&&m.nextNonce()==2);
        vm.expectRevert();m.schedule(x);
        x=migration();x.announcement=bytes32(uint256(7));id=schedule(x);m.advanceEpoch();
        require(m.epoch()==2&&m.status(id)==2&&m.pending()==0);
        vm.expectRevert();m.schedule(x);
    }
    function testExpiryNeverUnlocksAndOldPositionCannotBeReused() public {
        lock();Model.Migration memory x=migration();bytes32 id=schedule(x);Model.Receipt memory y=receipt();
        review(m.receiptDigest(id,y));vm.warp(x.deadline);vm.expectRevert();m.execute(x,y);
        m.cancel(id);x=migration();x.announcement=bytes32(uint256(7));id=schedule(x);y=receipt();
        review(m.receiptDigest(id,y));vm.warp(block.timestamp+14 days);m.execute(x,y);
        x=migration();x.toPosition=bytes32(uint256(1));x.announcement=bytes32(uint256(8));
        review(m.migrationDigest(x));vm.expectRevert();m.schedule(x);
        vm.warp(m.lockUntil());x=migration();x.toPosition=bytes32(uint256(9));x.announcement=bytes32(uint256(10));
        review(m.migrationDigest(x));vm.expectRevert();m.schedule(x);
        (bool ok,)=address(m).call(abi.encodeWithSignature("withdraw(uint256)",100));require(!ok&&m.committedClimb()==100);
    }
    function testPublicChainAndReviewerMutationDenied() public {
        Model.Initial memory x=initial();review(m.initialDigest(x));
        vm.chainId(84532);vm.expectRevert();m.recordInitial(x);
        vm.chainId(31337);vm.etch(REVIEWER,hex"60006000f3");vm.expectRevert();m.recordInitial(x);
        vm.etch(REVIEWER,hex"");m.recordInitial(x);
        vm.chainId(8453);vm.expectRevert();m.advanceEpoch();
    }
}
