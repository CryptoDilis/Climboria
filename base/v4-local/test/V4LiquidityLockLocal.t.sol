// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4LpLockLocal,V4LpNoticeSafeLocal} from "../src/V4LiquidityLockLocal.sol";
interface VmLp {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract LocalLpAsset is ERC20 {
    constructor(address f) ERC20("Mock LP only","LPLOCAL"){require(block.chainid==31337);_mint(f,1000000);}
}
contract LocalMigrationIdentity {}
contract V4LiquidityLockLocalTest {
    VmLp constant vm=VmLp(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant FUNDER=address(0x100021);
    address constant OTHER=address(0x100022);
    uint256[3] keys=[uint256(0x12345),0x23456,0x34567];
    Safe wallet;V4LpNoticeSafeLocal guard;V4LpLockLocal locker;LocalLpAsset lp;
    address adapter;address destination;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        lp=new LocalLpAsset(FUNDER);adapter=address(new LocalMigrationIdentity());destination=address(new LocalMigrationIdentity());
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4LpNoticeSafeLocal(wallet,address(singleton),lp,FUNDER);locker=guard.locker();
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
    }
    function deposit(uint256 amount) private {
        vm.prank(FUNDER);lp.approve(address(locker),amount);
        vm.prank(FUNDER);locker.deposit(amount);
    }
    function sigs(address target,bytes memory data,uint256 n) private returns(bytes memory out){
        bytes32 h=wallet.getTransactionHash(target,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<n;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);out=abi.encodePacked(out,r,s,v);}
    }
    function exec(address target,bytes memory data,bytes memory signatures) private returns(bool){
        return wallet.execTransaction(target,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function quorum(bytes memory data) private {require(exec(address(guard),data,sigs(address(guard),data,3)));}
    function reject(bytes memory data,uint256 n) private {bytes memory signatures=sigs(address(guard),data,n);vm.expectRevert();exec(address(guard),data,signatures);}
    function req() private view returns(V4LpNoticeSafeLocal.Request memory){
        return V4LpNoticeSafeLocal.Request(adapter,destination,bytes32(uint256(1)),locker.locked(),1,locker.unlockAt(),locker.revision(),guard.epoch(),block.timestamp+30 days,bytes32(uint256(2)));
    }
    function announce(V4LpNoticeSafeLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.announce,(x,block.timestamp,block.timestamp+1 hours));
    }
    function testLockExactBalanceAndLaterTrancheExtends() public {
        deposit(100);require(locker.locked()==100&&locker.unlockAt()==START+1080 days);
        vm.warp(START+10 days);deposit(50);
        require(locker.locked()==150&&locker.revision()==2&&locker.unlockAt()==START+1090 days);
        require(lp.balanceOf(address(locker))==150&&lp.balanceOf(FUNDER)==999850);
    }
    function testNoGenericExitEvenAfterTerm() public {
        deposit(100);vm.warp(START+1080 days);
        (bool ok,)=address(locker).call(abi.encodeWithSignature("withdraw(uint256)",100));require(!ok);
        (ok,)=address(locker).call(abi.encodeWithSignature("approve(address,uint256)",OTHER,100));require(!ok);
        bytes memory data=abi.encodeCall(lp.transfer,(OTHER,100));
        bytes memory signatures=sigs(address(lp),data,3);vm.expectRevert();exec(address(lp),data,signatures);
        require(lp.balanceOf(address(locker))==100&&lp.allowance(address(locker),OTHER)==0);
    }
    function testRenewalOnlyExtendsWithActualQuorum() public {
        deposit(100);uint256 end=locker.unlockAt();
        reject(abi.encodeCall(guard.renew,(end-1,1,START,START+1 hours)),3);
        bytes memory data=abi.encodeCall(guard.renew,(end+1 days,1,START,START+1 hours));
        reject(data,2);quorum(data);
        require(locker.unlockAt()==end+1 days&&locker.revision()==2);
    }
    function testNoticeRequiresQuorumAndFourteenDays() public {
        deposit(100);V4LpNoticeSafeLocal.Request memory x=req();
        reject(announce(x),2);quorum(announce(x));
        require(!guard.noticeReady(x));vm.warp(START+14 days-1);require(!guard.noticeReady(x));
        vm.warp(START+14 days);require(guard.noticeReady(x));
        require(lp.balanceOf(address(locker))==100);
        vm.warp(START+30 days);require(!guard.noticeReady(x));
    }
    function testNoticeCancellationAndExactTerms() public {
        deposit(100);V4LpNoticeSafeLocal.Request memory x=req();
        x.preserveUntil-=1;reject(announce(x),3);x=req();
        x.minimumOut=0;reject(announce(x),3);x=req();
        x.announcement=0;reject(announce(x),3);x=req();
        quorum(announce(x));bytes32 id=guard.digest(x);
        quorum(abi.encodeCall(guard.cancelNotice,(id,1,START,START+1 hours)));
        reject(announce(x),3);vm.warp(START+14 days);require(!guard.noticeReady(x));
    }
    function testNoticeInvalidatedByLaterDepositAndCodeMutation() public {
        deposit(100);V4LpNoticeSafeLocal.Request memory x=req();quorum(announce(x));
        vm.warp(START+14 days);require(guard.noticeReady(x));
        bytes memory original=adapter.code;vm.etch(adapter,hex"60006000f3");require(!guard.noticeReady(x));vm.etch(adapter,original);
        require(guard.noticeReady(x));deposit(10);require(!guard.noticeReady(x));
    }
    function testRotationInvalidatesNotice() public {
        deposit(100);V4LpNoticeSafeLocal.Request memory x=req();quorum(announce(x));
        address[] memory owners=wallet.getOwners();address replacement=address(0x100023);
        quorum(abi.encodeCall(guard.scheduleRotation,(1,owners[3],owners[4],replacement,START,START+1 hours)));
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        bytes memory signatures=sigs(address(wallet),swap,3);vm.warp(START+2 days);
        require(exec(address(wallet),swap,signatures)&&guard.epoch()==2);
        vm.warp(START+14 days);require(!guard.noticeReady(x));
    }
    function testDepositFailureAndPublicChainDenied() public {
        vm.prank(OTHER);vm.expectRevert();locker.deposit(1);
        vm.prank(FUNDER);vm.expectRevert();locker.deposit(100);
        require(locker.locked()==0&&locker.revision()==0&&locker.unlockAt()==0);
        vm.chainId(8453);vm.prank(FUNDER);vm.expectRevert();locker.deposit(1);
        vm.chainId(31337);deposit(100);
    }
    function testFuzz_LockNeverShortensOrLosesPrincipal(uint256 a,uint256 b,uint256 dt) public {
        uint256 first=1+a%400000;uint256 second=1+b%400000;
        deposit(first);uint256 old=locker.unlockAt();vm.warp(START+dt%2000 days);deposit(second);
        require(locker.unlockAt()>=old&&locker.unlockAt()>=block.timestamp+1080 days);
        require(lp.balanceOf(address(locker))==first+second&&locker.locked()==first+second);
    }
}
