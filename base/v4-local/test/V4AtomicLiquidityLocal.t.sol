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
        bytes32 h=wallet.getTransactionHash(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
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
}
