// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4AtomicLiquiditySafeLocal,V4MockPairLocal,V4AtomicReceiptLockLocal} from "../src/V4AtomicLiquidityLocal.sol";
interface VmAtomicLp {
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
contract AtomicAssetFixture is ERC20 {
    constructor(address who,uint256 amount) ERC20("Synthetic only","LOCAL"){
        require(block.chainid==31337);_mint(who,amount);
    }
}
contract V4AtomicLiquidityLocalTest {
    VmAtomicLp constant vm=VmAtomicLp(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant ALLOCATION=177777777600000;
    address constant FUNDER=address(0x100021);
    uint256[3] keys=[uint256(0x12345),0x23456,0x34567];
    Safe wallet;V4AtomicLiquiditySafeLocal guard;V4MockPairLocal pair;V4AtomicReceiptLockLocal locker;
    AtomicAssetFixture climb;AtomicAssetFixture quote;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        climb=new AtomicAssetFixture(address(this),ALLOCATION);quote=new AtomicAssetFixture(FUNDER,1000000);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4AtomicLiquiditySafeLocal(wallet,address(singleton),climb,quote,FUNDER);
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
    function req(uint256 amount) private view returns(V4AtomicLiquiditySafeLocal.Request memory){
        return V4AtomicLiquiditySafeLocal.Request(amount,amount,amount,locker.revision(),guard.epoch(),block.timestamp+10 days,bytes32(uint256(1)));
    }
    function schedule(V4AtomicLiquiditySafeLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.schedule,(x,block.timestamp,block.timestamp+1 hours));
    }
    function fund(V4AtomicLiquiditySafeLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.fund,(x,block.timestamp,block.timestamp+1 hours));
    }
    function approveQuote(uint256 amount) private {vm.prank(FUNDER);quote.approve(address(guard),amount);}
    function testAtomicFundingAndTwoQuorums() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(100);approveQuote(100);
        reject(schedule(x),2);quorum(schedule(x));reject(fund(x),3);
        vm.warp(START+2 days);reject(fund(x),2);quorum(fund(x));reject(fund(x),3);
        require(climb.balanceOf(address(guard))==ALLOCATION-100&&quote.balanceOf(FUNDER)==999900);
        require(climb.balanceOf(address(pair))==100&&quote.balanceOf(address(pair))==100);
        require(pair.totalSupply()==100&&pair.balanceOf(address(locker))==100&&locker.locked()==100&&locker.unlockAt()==START+1082 days);
    }
    function testQuoteFailureRollsBackAllStateAndCanRetry() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(100);quorum(schedule(x));vm.warp(START+2 days);
        reject(fund(x),3);bytes32 id=guard.digest(x);(,uint8 state)=guard.schedules(id);
        require(state==1&&guard.funded()==0&&climb.balanceOf(address(guard))==ALLOCATION);
        require(climb.balanceOf(address(pair))==0&&pair.totalSupply()==0&&locker.locked()==0);
        approveQuote(100);quorum(fund(x));require(guard.funded()==100);
    }
    function testMinimumOutputAndExactPairTerms() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(100);x.quoteAmount=99;reject(schedule(x),3);
        x=req(100);x.minimumLp=101;approveQuote(100);quorum(schedule(x));
        vm.warp(START+2 days);reject(fund(x),3);
        require(guard.funded()==0&&quote.balanceOf(FUNDER)==1000000);
    }
    function testCancellationAndExpiry() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(100);quorum(schedule(x));
        bytes32 id=guard.digest(x);quorum(abi.encodeCall(guard.cancel,(id,1,START,START+1 hours)));
        reject(schedule(x),3);vm.warp(START+2 days);reject(fund(x),3);
        x=req(100);quorum(schedule(x));vm.warp(x.deadline);reject(fund(x),3);
    }
    function testLaterTrancheInvalidatesOldRevisionAndExtendsLock() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(100);V4AtomicLiquiditySafeLocal.Request memory y=req(200);
        approveQuote(500);quorum(schedule(x));quorum(schedule(y));vm.warp(START+2 days);quorum(fund(x));reject(fund(y),3);
        uint256 old=locker.unlockAt();y=req(200);quorum(schedule(y));vm.warp(START+4 days);quorum(fund(y));
        require(locker.locked()==300&&locker.unlockAt()>old&&pair.balanceOf(address(locker))==300);
    }
    function testRuntimeMutationAndNoDirectExit() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(100);approveQuote(100);quorum(schedule(x));vm.warp(START+2 days);
        bytes memory original=address(locker).code;vm.etch(address(locker),hex"60006000f3");reject(fund(x),3);vm.etch(address(locker),original);
        vm.expectRevert();pair.mintReceipt(address(this),100);
        vm.expectRevert();locker.record(100);
        quorum(fund(x));vm.warp(START+2000 days);
        (bool ok,)=address(locker).call(abi.encodeWithSignature("withdraw(uint256)",100));require(!ok);
        require(pair.balanceOf(address(locker))==100&&pair.balanceOf(FUNDER)==0);
    }
    function testCapAndPublicChainDenial() public {
        V4AtomicLiquiditySafeLocal.Request memory x=req(ALLOCATION+1);reject(schedule(x),3);
        x=req(100);approveQuote(100);quorum(schedule(x));vm.warp(START+2 days);
        vm.chainId(8453);reject(fund(x),3);vm.chainId(31337);quorum(fund(x));
    }
    function testFuzz_AtomicFundingConservation(uint256 raw) public {
        uint256 a=1+raw%1000000;V4AtomicLiquiditySafeLocal.Request memory x=req(a);
        approveQuote(a);quorum(schedule(x));vm.warp(START+2 days);quorum(fund(x));
        require(climb.balanceOf(address(guard))+climb.balanceOf(address(pair))==ALLOCATION);
        require(quote.balanceOf(FUNDER)+quote.balanceOf(address(pair))==1000000);
        require(pair.totalSupply()==a&&pair.balanceOf(address(locker))==a&&guard.funded()==a&&locker.locked()==a);
    }

    function fundedFixture(uint256 a) private {
        V4AtomicLiquiditySafeLocal.Request memory x=req(a);approveQuote(a);quorum(schedule(x));
        vm.warp(START+2 days);quorum(fund(x));
    }
    function migrationReq() private view returns(V4AtomicLiquiditySafeLocal.Migration memory){
        uint256 amount=guard.funded();
        return V4AtomicLiquiditySafeLocal.Migration(amount,amount,locker.unlockAt(),locker.revision(),
            guard.epoch(),block.timestamp+30 days,bytes32(uint256(77)),bytes32(uint256(88)));
    }
    function notice(V4AtomicLiquiditySafeLocal.Migration memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.announceMigration,(x,block.timestamp,block.timestamp+1 hours));
    }
    function migration(V4AtomicLiquiditySafeLocal.Migration memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.migrate,(x,block.timestamp,block.timestamp+1 hours));
    }
    function assertMigrated(uint256 amount,uint256 oldEnd) private view {
        V4MockPairLocal np=guard.nextPair();V4AtomicReceiptLockLocal nl=guard.nextLocker();
        require(guard.migrated()&&pair.retired()&&locker.retired()&&pair.totalSupply()==0&&locker.locked()==0);
        require(climb.balanceOf(address(pair))==0&&quote.balanceOf(address(pair))==0);
        require(np.totalSupply()==amount&&np.balanceOf(address(nl))==amount&&nl.locked()==amount&&nl.unlockAt()>=oldEnd);
        require(climb.balanceOf(address(np))==amount&&quote.balanceOf(address(np))==amount);
    }
    function testMigrationTwoQuorumsNoticeAndAtomicRelock() public {
        fundedFixture(100);V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        reject(notice(x),2);quorum(notice(x));reject(migration(x),3);
        vm.warp(START+16 days-1);reject(migration(x),3);
        vm.warp(START+16 days);reject(migration(x),2);quorum(migration(x));
        assertMigrated(100,x.preserveUntil);reject(migration(x),3);
        require(guard.nextLocker().unlockAt()>=block.timestamp+1080 days);
        reject(schedule(req(1)),3);
    }
    function testMigrationNoticeCancellationAndNoShortenedTerm() public {
        fundedFixture(100);V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        x.preserveUntil-=1;reject(notice(x),3);x=migrationReq();
        x.announcement=0;reject(notice(x),3);x=migrationReq();
        quorum(notice(x));bytes32 id=guard.migrationDigest(x);
        quorum(abi.encodeCall(guard.cancelMigration,(id,1,block.timestamp,block.timestamp+1 hours)));
        vm.warp(START+16 days);reject(migration(x),3);reject(notice(x),3);
        require(!guard.migrated()&&locker.locked()==100);
    }
    function testMigrationMutationAndBackingFailureRollback() public {
        fundedFixture(100);V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        quorum(notice(x));vm.warp(START+16 days);
        address dst=address(guard.nextLocker());bytes memory original=dst.code;
        vm.etch(dst,hex"60006000f3");reject(migration(x),3);vm.etch(dst,original);
        vm.prank(address(pair));require(quote.transfer(FUNDER,1));
        reject(migration(x),3);require(!guard.migrated()&&pair.totalSupply()==100&&locker.locked()==100);
        vm.prank(FUNDER);require(quote.transfer(address(pair),1));
        quorum(migration(x));assertMigrated(100,x.preserveUntil);
    }
    function testMigrationLateAndStaleRevisionDenied() public {
        fundedFixture(100);V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        quorum(notice(x));V4AtomicLiquiditySafeLocal.Request memory y=req(10);approveQuote(10);quorum(schedule(y));
        vm.warp(START+4 days);quorum(fund(y));vm.warp(START+16 days);reject(migration(x),3);
        x=migrationReq();quorum(notice(x));vm.warp(x.deadline);reject(migration(x),3);
        require(locker.locked()==110&&!guard.migrated());
    }
    function testMigrationDirectCallsAndImpossibleOutputDenied() public {
        fundedFixture(100);V4MockPairLocal np=guard.nextPair();
        vm.expectRevert();pair.migrateBacking(address(locker),np,100);
        vm.expectRevert();locker.retire(100);
        V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();x.minimumLp=101;
        quorum(notice(x));vm.warp(START+16 days);reject(migration(x),3);
        require(pair.balanceOf(address(locker))==100&&np.totalSupply()==0);
    }
    function testFuzz_MigrationConservesBothAssetsAndLock(uint256 raw,uint256 extra) public {
        uint256 a=1+raw%1000000;fundedFixture(a);
        V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();x.preserveUntil+=extra%1000 days;
        quorum(notice(x));vm.warp(START+16 days);quorum(migration(x));
        assertMigrated(a,x.preserveUntil);
        require(climb.balanceOf(address(guard))+climb.balanceOf(address(guard.nextPair()))==ALLOCATION);
        require(quote.balanceOf(FUNDER)+quote.balanceOf(address(guard.nextPair()))==1000000);
    }

    function rotateNonSigningOwner() private {
        address[] memory owners=wallet.getOwners();
        address replacement=address(0x106);
        quorum(abi.encodeCall(guard.scheduleRotation,(guard.epoch(),owners[3],owners[4],replacement,block.timestamp,block.timestamp+1 hours)));
        vm.warp(block.timestamp+2 days);
        bytes memory data=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),guard.rotationSerial());
        bytes memory signatures=sigsTo(address(wallet),data,3);
        require(wallet.execTransaction(address(wallet),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures));
        require(guard.epoch()==2&&wallet.isOwner(replacement)&&!wallet.isOwner(owners[4]));
    }
    function testMigrationRotationInvalidatesNoticeAndRequiresFreshDelay() public {
        fundedFixture(100);
        V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        quorum(notice(x));bytes32 oldId=guard.migrationDigest(x);
        rotateNonSigningOwner();
        vm.warp(START+16 days);
        reject(migration(x),3);
        x.epoch=guard.epoch();x.deadline=block.timestamp+30 days;
        reject(migration(x),3);quorum(notice(x));
        reject(migration(x),3);
        (,uint8 oldState)=guard.migrationNotices(oldId);
        require(oldState==1&&!guard.migrated()&&locker.locked()==100);
        vm.warp(START+30 days);quorum(migration(x));
        assertMigrated(100,x.preserveUntil);
    }
    function assertUnmigrated(bytes32 id,uint256 nonce,uint256 oldEnd,uint256 oldRevision) private view {
        (,uint8 state)=guard.migrationNotices(id);
        require(state==1&&!guard.migrated()&&!guard.transactionActive()&&wallet.nonce()==nonce&&guard.funded()==100);
        require(!pair.retired()&&!locker.retired()&&pair.paired()==100&&pair.totalSupply()==100);
        require(pair.balanceOf(address(locker))==100&&locker.locked()==100&&locker.unlockAt()==oldEnd&&locker.revision()==oldRevision);
        require(climb.balanceOf(address(pair))==100&&quote.balanceOf(address(pair))==100);
        require(guard.nextPair().paired()==0&&guard.nextPair().totalSupply()==0&&guard.nextLocker().locked()==0);
        require(climb.balanceOf(address(guard.nextPair()))==0&&quote.balanceOf(address(guard.nextPair()))==0);
        require(guard.nextLocker().unlockAt()==0&&guard.nextLocker().revision()==0);
    }
    function testMigrationSecondTransferRevertRollsBackBurnAndFirstTransfer() public {
        fundedFixture(100);
        V4AtomicLiquiditySafeLocal.Migration memory x=migrationReq();
        quorum(notice(x));vm.warp(START+16 days);
        bytes32 id=guard.migrationDigest(x);
        uint256 nonce=wallet.nonce();
        uint256 oldEnd=locker.unlockAt();uint256 oldRevision=locker.revision();
        // Only the exact second backing transfer reverts; all preflight balance and codehash checks remain real.
        vm.mockCallRevert(address(quote),abi.encodeWithSignature("transfer(address,uint256)",address(guard.nextPair()),100),abi.encodeWithSignature("Error(string)","synthetic second transfer failure"));
        reject(migration(x),3);
        vm.clearMockedCalls();
        assertUnmigrated(id,nonce,oldEnd,oldRevision);
        quorum(migration(x));assertMigrated(100,oldEnd);
    }
}
