// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4MockPairLocal,V4AtomicReceiptLockLocal} from "../src/V4AtomicLiquidityLocal.sol";
import {V4ReviewedAtomicLiquiditySafeLocal} from "../src/V4ReviewedAtomicLiquiditySafeLocal.sol";
interface VmReviewedAtomicLp {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
    function mockCallRevert(address,bytes calldata,bytes calldata) external;
    function clearMockedCalls() external;
}
contract ReviewedAtomicAssetFixture is ERC20 {
    constructor(address who,uint256 amount) ERC20("Synthetic only","LOCAL"){
        require(block.chainid==31337);_mint(who,amount);
    }
}
contract V4ReviewedAtomicLiquidityLocalTest {
    VmReviewedAtomicLp constant vm=VmReviewedAtomicLp(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant ALLOCATION=177777777600000;
    address constant FUNDER=address(0x100021);
    address constant REVIEWER=address(0x100022);
    uint256[3] keys=[uint256(0x12345),0x23456,0x34567];
    Safe wallet;V4ReviewedAtomicLiquiditySafeLocal guard;V4MockPairLocal pair;V4AtomicReceiptLockLocal locker;
    ReviewedAtomicAssetFixture climb;ReviewedAtomicAssetFixture quote;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        climb=new ReviewedAtomicAssetFixture(address(this),ALLOCATION);quote=new ReviewedAtomicAssetFixture(FUNDER,1000000);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4ReviewedAtomicLiquiditySafeLocal(wallet,address(singleton),climb,quote,FUNDER,REVIEWER);
        pair=guard.pair();locker=guard.locker();require(climb.transfer(address(guard),ALLOCATION));
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
    }
    function sigs(bytes memory data,uint256 n) private returns(bytes memory out){
        return sigsTo(address(guard),data,n);
    }
    function sigsTo(address to,bytes memory data,uint256 n) private returns(bytes memory out){
        bytes32 h=wallet.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<n;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);out=abi.encodePacked(out,r,s,v);}
    }
    function exec(bytes memory data,bytes memory signatures) private returns(bool){
        return wallet.execTransaction(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function quorum(bytes memory data) private {require(exec(data,sigs(data,3)));}
    function reject(bytes memory data,uint256 n) private {bytes memory signatures=sigs(data,n);vm.expectRevert();exec(data,signatures);}
    function req(uint256 amount) private view returns(V4ReviewedAtomicLiquiditySafeLocal.Request memory){
        return V4ReviewedAtomicLiquiditySafeLocal.Request(amount,amount,amount,locker.revision(),guard.epoch(),block.timestamp+10 days,bytes32(uint256(1)),bytes32(uint256(2)));
    }
    function schedule(V4ReviewedAtomicLiquiditySafeLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.schedule,(x,block.timestamp,block.timestamp+1 hours));
    }
    function fund(V4ReviewedAtomicLiquiditySafeLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.fund,(x,block.timestamp,block.timestamp+1 hours));
    }
    function approveQuote(uint256 amount) private {vm.prank(FUNDER);quote.approve(address(guard),amount);}

    function review(bytes32 id) private {vm.prank(REVIEWER);guard.review(id);}
    function fundedFixture(uint256 amount) private {
        V4ReviewedAtomicLiquiditySafeLocal.Request memory x=req(amount);
        review(guard.digest(x));approveQuote(amount);quorum(schedule(x));vm.warp(START+2 days);quorum(fund(x));
    }
    function migrationReq() private view returns(V4ReviewedAtomicLiquiditySafeLocal.Migration memory){
        return V4ReviewedAtomicLiquiditySafeLocal.Migration(guard.funded(),guard.funded(),locker.unlockAt(),locker.revision(),
            guard.epoch(),block.timestamp+15 days,bytes32(uint256(77)),bytes32(uint256(88)),guard.nextMigrationNonce(),bytes32(uint256(99)));
    }
    function notice(V4ReviewedAtomicLiquiditySafeLocal.Migration memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.announceMigration,(x,block.timestamp,block.timestamp+1 hours));
    }
    function migration(V4ReviewedAtomicLiquiditySafeLocal.Migration memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.migrate,(x,block.timestamp,block.timestamp+1 hours));
    }
    function assertMigrated(uint256 amount,uint256 oldEnd) private view {
        V4MockPairLocal np=guard.nextPair();V4AtomicReceiptLockLocal nl=guard.nextLocker();
        require(guard.migrated()&&pair.retired()&&locker.retired()&&pair.totalSupply()==0&&locker.locked()==0);
        require(climb.balanceOf(address(pair))==0&&quote.balanceOf(address(pair))==0);
        require(np.totalSupply()==amount&&np.balanceOf(address(nl))==amount&&nl.locked()==amount&&nl.unlockAt()>=oldEnd);
        require(climb.balanceOf(address(np))==amount&&quote.balanceOf(address(np))==amount);
        require(climb.balanceOf(address(guard))+climb.balanceOf(address(np))==ALLOCATION);
        require(quote.balanceOf(FUNDER)+quote.balanceOf(address(np))==1000000);
    }
    function testReviewedFundingRequiresReviewerAndTwoQuorums() public {
        V4ReviewedAtomicLiquiditySafeLocal.Request memory x=req(100);
        bytes32 id=guard.digest(x);
        reject(schedule(x),3);vm.prank(FUNDER);vm.expectRevert();guard.review(id);
        review(id);reject(schedule(x),2);quorum(schedule(x));approveQuote(100);
        reject(fund(x),3);vm.warp(START+2 days);reject(fund(x),2);quorum(fund(x));reject(fund(x),3);
        require(guard.funded()==100&&guard.usedEvidence(x.fundingEvidence)&&locker.unlockAt()==START+1082 days);
        require(pair.balanceOf(address(locker))==100&&climb.balanceOf(address(pair))==100&&quote.balanceOf(address(pair))==100);
        x=req(10);x.fundingEvidence=bytes32(uint256(3));review(guard.digest(x));reject(schedule(x),3);
    }
    function testReviewedFundingFailureRollsBackEvidenceAndBalances() public {
        V4ReviewedAtomicLiquiditySafeLocal.Request memory x=req(100);bytes32 id=guard.digest(x);
        review(id);quorum(schedule(x));vm.warp(START+2 days);reject(fund(x),3);
        (,uint8 state)=guard.schedules(id);
        require(state==1&&!guard.usedEvidence(x.fundingEvidence)&&guard.funded()==0&&climb.balanceOf(address(guard))==ALLOCATION);
        approveQuote(100);quorum(fund(x));require(guard.usedEvidence(x.fundingEvidence)&&guard.funded()==100);
    }
    function testReviewedMigrationRequiresSeparatePlanReviewAndExactDelay() public {
        fundedFixture(100);V4ReviewedAtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        bytes32 id=guard.migrationDigest(x);reject(notice(x),3);review(id);
        reject(notice(x),2);quorum(notice(x));require(guard.activeMigration()==id&&guard.nextMigrationNonce()==2);
        vm.warp(START+16 days-1);review(guard.relockPlanDigest(x));reject(migration(x),3);
        vm.warp(START+16 days);reject(migration(x),2);quorum(migration(x));assertMigrated(100,x.preserveUntil);
        require(guard.activeMigration()==0&&guard.usedEvidence(x.announcement)&&guard.usedEvidence(x.lockEvidence));
        reject(migration(x),3);
    }
    function testMissingRelockReviewAndAtomicRollback() public {
        fundedFixture(100);V4ReviewedAtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        bytes32 id=guard.migrationDigest(x);review(id);quorum(notice(x));vm.warp(START+16 days);
        reject(migration(x),3);review(guard.relockPlanDigest(x));
        uint256 nonce=wallet.nonce();
        vm.mockCallRevert(address(quote),abi.encodeWithSignature("transfer(address,uint256)",address(guard.nextPair()),100),abi.encodeWithSignature("Error(string)","synthetic second transfer failure"));
        reject(migration(x),3);vm.clearMockedCalls();
        (,uint8 state)=guard.migrationNotices(id);
        require(state==1&&guard.activeMigration()==id&&!guard.usedEvidence(x.lockEvidence)&&wallet.nonce()==nonce);
        require(!guard.migrated()&&!pair.retired()&&!locker.retired()&&pair.totalSupply()==100&&locker.locked()==100);
        require(climb.balanceOf(address(pair))==100&&quote.balanceOf(address(pair))==100&&guard.nextPair().totalSupply()==0);
        quorum(migration(x));assertMigrated(100,x.preserveUntil);
    }
    function testMigrationRejectsReusedEvidenceShorterLockAndExpiry() public {
        fundedFixture(100);V4ReviewedAtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        x.announcement=bytes32(uint256(2));review(guard.migrationDigest(x));reject(notice(x),3);
        x=migrationReq();x.preserveUntil--;review(guard.migrationDigest(x));reject(notice(x),3);
        x=migrationReq();x.deadline=block.timestamp+22 days;review(guard.migrationDigest(x));reject(notice(x),3);
        x=migrationReq();bytes32 id=guard.migrationDigest(x);review(id);quorum(notice(x));review(guard.relockPlanDigest(x));
        vm.warp(x.deadline);reject(migration(x),3);
        quorum(abi.encodeCall(guard.cancelMigration,(id,guard.epoch(),block.timestamp,block.timestamp+1 hours)));
        require(guard.activeMigration()==0&&guard.nextMigrationNonce()==2);
        x=migrationReq();review(guard.migrationDigest(x));reject(notice(x),3);
        x.announcement=bytes32(uint256(100));review(guard.migrationDigest(x));quorum(notice(x));
        require(!guard.migrated()&&locker.locked()==100);
    }
    function rotateNonSigningOwner() private {
        address[] memory owners=wallet.getOwners();address replacement=address(0x106);
        quorum(abi.encodeCall(guard.scheduleRotation,(guard.epoch(),owners[3],owners[4],replacement,block.timestamp,block.timestamp+1 hours)));
        vm.warp(block.timestamp+2 days);
        bytes memory data=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),guard.rotationSerial());
        require(wallet.execTransaction(address(wallet),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigsTo(address(wallet),data,3)));
        require(guard.epoch()==2&&wallet.isOwner(replacement));
    }
    function testRotationRequiresFreshReviewedMigrationAndDelay() public {
        fundedFixture(100);V4ReviewedAtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        bytes32 id=guard.migrationDigest(x);review(id);quorum(notice(x));review(guard.relockPlanDigest(x));
        rotateNonSigningOwner();vm.warp(START+16 days);reject(migration(x),3);
        quorum(abi.encodeCall(guard.cancelMigration,(id,guard.epoch(),block.timestamp,block.timestamp+1 hours)));
        x=migrationReq();x.announcement=bytes32(uint256(100));reject(notice(x),3);
        review(guard.migrationDigest(x));quorum(notice(x));review(guard.relockPlanDigest(x));reject(migration(x),3);
        vm.warp(block.timestamp+14 days);quorum(migration(x));assertMigrated(100,x.preserveUntil);
    }
    function testReviewerMutationAndNoPublicChainOrExpiryExit() public {
        fundedFixture(100);V4ReviewedAtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        bytes32 id=guard.migrationDigest(x);review(id);
        vm.etch(REVIEWER,hex"60006000f3");reject(notice(x),3);vm.etch(REVIEWER,hex"");
        quorum(notice(x));review(guard.relockPlanDigest(x));vm.warp(START+16 days);
        vm.chainId(8453);reject(migration(x),3);vm.chainId(31337);quorum(migration(x));
        vm.warp(guard.nextLocker().unlockAt());
        (bool ok,)=address(guard.nextLocker()).call(abi.encodeWithSignature("withdraw(uint256)",100));require(!ok);
        assertMigrated(100,x.preserveUntil);
    }
    function testBaselineDonationBlocksMigration() public {
        fundedFixture(100);V4ReviewedAtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        bytes32 id=guard.migrationDigest(x);review(id);quorum(notice(x));review(guard.relockPlanDigest(x));
        vm.prank(FUNDER);quote.transfer(address(pair),1);
        vm.warp(START+16 days);reject(migration(x),3);
        require(!guard.migrated()&&guard.activeMigration()==id&&locker.locked()==100&&quote.balanceOf(address(pair))==101);
    }
}
