// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4CommunityBudget,V4CommunityBudgetLocalFixture} from "../src/V4CommunityBudgetLocalFixture.sol";
interface VmCommunityBudget {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
}
contract V4CommunityBudgetLocalTest {
    VmCommunityBudget constant vm=VmCommunityBudget(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    V4CommunityBudgetLocalFixture budget;
    function setUp() public {vm.chainId(31337);vm.warp(START);budget=new V4CommunityBudgetLocalFixture(START);}
    function at(uint256 m) private {vm.warp(START+m*30 days);}
    function cap(uint256 p) private view returns(uint256 c){(,,,c)=budget.snapshot(p);}
    function testExactFourPoolsAndScheduleNoDust() public view {
        uint256[4] memory amounts=[uint256(106666666560000),71111111040000,53333333280000,35555555520000];
        uint256 total;
        for(uint256 p;p<4;++p){
            require(budget.allocation(p)==amounts[p]);uint256 scheduled;
            for(uint256 m;m<48;++m)scheduled+=budget.scheduledCap(p,m);
            require(scheduled==amounts[p]&&budget.scheduledCap(p,48)==0);
            total+=amounts[p];
        }
        require(total==266666666400000);
    }
    function testPoolsCannotBorrowCapacity() public {
        uint256 c=cap(0);uint256 t=cap(1);uint256 i=cap(2);
        budget.recordSpend(0,c);
        require(cap(0)==0&&cap(1)==t&&cap(2)==i);
        vm.expectRevert();budget.recordSpend(0,1);
        budget.recordSpend(1,t);require(cap(1)==0&&cap(2)==i);
    }
    function testFutureReserveSealedEveryMonth() public {
        for(uint256 m;m<49;++m){
            at(m);require(cap(3)==0);
            vm.expectRevert();budget.recordSpend(3,1);
        }
        (,uint256 spent,,)=budget.snapshot(3);require(spent==0);
    }
    function testExactMonthBoundaryAndExpiredUnusedCapacity() public {
        uint256 c=cap(1);
        vm.warp(START+30 days-1);require(cap(1)==c);
        at(1);require(cap(1)==budget.scheduledCap(1,1));
        at(47);require(cap(1)==budget.scheduledCap(1,47));
        at(48);require(cap(1)==0);
        vm.expectRevert();budget.recordSpend(1,1);
    }
    function testFull48MonthScheduleAndLifetimeCaps() public {
        for(uint256 m;m<48;++m){
            at(m);
            for(uint256 p;p<3;++p){uint256 c=cap(p);budget.recordSpend(p,c);require(cap(p)==0);}
        }
        at(48);
        for(uint256 p;p<3;++p){(,uint256 spent,,uint256 c)=budget.snapshot(p);require(spent==budget.allocation(p)&&c==0);}
        require(cap(3)==0);
    }
    function testUnauthorizedInvalidPoolAndZeroRejected() public {
        vm.prank(address(0x100001));vm.expectRevert();budget.recordSpend(1,1);
        vm.expectRevert();budget.recordSpend(4,1);
        vm.expectRevert();budget.recordSpend(1,0);
        vm.expectRevert();budget.snapshot(4);
        require(cap(1)==budget.scheduledCap(1,0));
    }
    function testClockRollbackAndPublicChainRejected() public {
        at(3);budget.recordSpend(1,1);at(2);
        vm.expectRevert();budget.recordSpend(1,1);
        at(3);require(cap(1)==budget.scheduledCap(1,3)-1);
        vm.chainId(84532);vm.expectRevert();budget.recordSpend(1,1);
        vm.expectRevert();new V4CommunityBudgetLocalFixture(block.timestamp);
        vm.chainId(8453);vm.expectRevert();new V4CommunityBudgetLocalFixture(block.timestamp);
    }
    function testNoClaimMintOrPoolTransferPath() public {
        (bool ok,)=address(budget).call(abi.encodeWithSignature("claim(address,uint256)",address(this),1));require(!ok);
        (ok,)=address(budget).call(abi.encodeWithSignature("mint(address,uint256)",address(this),1));require(!ok);
        (ok,)=address(budget).call(abi.encodeWithSignature("movePool(uint256,uint256,uint256)",0,1,1));require(!ok);
        (ok,)=address(budget).call(abi.encodeWithSignature("setRewardRate(uint256)",1));require(!ok);
        (ok,)=address(budget).call(abi.encodeWithSignature("reset()"));require(!ok);
    }
    function testFuzz_IndependentBoundedSpending(uint256 seed) public {
        uint256[4] memory spent;uint256 m;
        for(uint256 n;n<32;++n){
            seed=uint256(keccak256(abi.encode(seed,n)));
            m+=seed%4;at(m);
            uint256 p=(seed>>8)%4;uint256 c=cap(p);
            if(c>0){uint256 amount=1+(seed%c);budget.recordSpend(p,amount);spent[p]+=amount;}
            for(uint256 q;q<4;++q){
                (,uint256 actual,uint256 used,uint256 remaining)=budget.snapshot(q);
                require(actual==spent[q]&&actual<=budget.allocation(q));
                require(used+remaining<=budget.scheduledCap(q,m));
            }
        }
        require(spent[3]==0);
    }
}
