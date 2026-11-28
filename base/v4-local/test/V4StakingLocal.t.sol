// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {V4StakingPrincipalLocal,V4StakingRewardsLocal} from "../src/V4StakingLocal.sol";
interface VmStaking {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract StakingAssetFixture is ERC20 {
    constructor(address a,address b) ERC20("Staking local only","STAKELOCAL"){
        require(block.chainid==31337);_mint(a,391111110720000);_mint(b,391111110720000);_mint(msg.sender,106666666560000);
    }
    function decimals() public pure override returns(uint8){return 6;}
}
contract V4StakingLocalTest {
    VmStaking constant vm=VmStaking(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant ALLOCATION=106666666560000;
    address constant A=address(0x100011);
    address constant B=address(0x100012);
    address constant REVIEWER=address(0x100013);
    StakingAssetFixture token;V4StakingPrincipalLocal principal;V4StakingRewardsLocal rewards;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        token=new StakingAssetFixture(A,B);
        principal=new V4StakingPrincipalLocal(token,START);
        rewards=new V4StakingRewardsLocal(principal,address(this),REVIEWER);
        require(token.transfer(address(rewards),ALLOCATION));
    }
    function stake(address who,uint256 m,uint256 amount) private {
        vm.prank(who);token.approve(address(principal),amount);
        vm.prank(who);principal.stake(m,amount);
    }
    function approve(uint256 m,uint256 amount,uint256 total) private {
        vm.prank(REVIEWER);rewards.approve(m,amount,total);
    }
    function testExactFiniteBudgetAndSeparateCustody() public {
        uint256 sum;
        for(uint256 i;i<48;++i)sum+=rewards.cap(i);
        require(sum==ALLOCATION&&rewards.cap(48)==0&&token.totalSupply()==888888888000000);
        stake(A,0,100);require(token.balanceOf(address(principal))==100&&token.balanceOf(address(rewards))==ALLOCATION);
    }
    function testEnrollmentAndPrincipalWithdrawalBoundaries() public {
        stake(A,0,100);vm.prank(A);vm.expectRevert();principal.stake(0,1);
        vm.warp(START+1 days);vm.prank(B);vm.expectRevert();principal.stake(0,100);
        vm.warp(START+30 days-1);vm.prank(A);vm.expectRevert();principal.withdraw(0);
        vm.warp(START+30 days);vm.prank(A);principal.withdraw(0);
        require(principal.totalLiability()==0&&principal.stakeOf(0,A)==100&&principal.totalStaked(0)==100);
        vm.prank(A);vm.expectRevert();principal.withdraw(0);
        stake(A,1,100);require(principal.totalLiability()==100);
    }
    function testIndependentApprovalAndExactClosedCohort() public {
        stake(A,0,100);stake(B,0,300);
        vm.prank(REVIEWER);vm.expectRevert();rewards.approve(0,1000,400);
        vm.warp(START+30 days);
        vm.expectRevert();rewards.authorize(0,1000,400);
        vm.expectRevert();rewards.approve(0,1000,400);
        vm.prank(REVIEWER);vm.expectRevert();rewards.approve(0,1000,399);
        approve(0,1000,400);
        vm.prank(A);vm.expectRevert();rewards.authorize(0,1000,400);
        vm.expectRevert();rewards.authorize(0,1001,400);
        rewards.authorize(0,1000,400);
        vm.expectRevert();rewards.authorize(0,1000,400);
        require(rewards.committed()==1000);
    }
    function testProRataClaimsAfterPrincipalWithdrawal() public {
        stake(A,0,100);stake(B,0,300);vm.warp(START+30 days);
        vm.prank(A);principal.withdraw(0);vm.prank(B);principal.withdraw(0);
        approve(0,1001,400);rewards.authorize(0,1001,400);
        uint256 a=token.balanceOf(A);uint256 b=token.balanceOf(B);
        vm.prank(A);rewards.claim(0);vm.prank(B);rewards.claim(0);
        require(token.balanceOf(A)==a+250&&token.balanceOf(B)==b+750&&rewards.paid()==1000);
        require(token.balanceOf(address(rewards))==ALLOCATION-1000&&principal.totalLiability()==0);
        vm.prank(A);vm.expectRevert();rewards.claim(0);
    }
    function testCapsExpiryAndNoRollover() public {
        stake(A,0,100);vm.warp(START+30 days);
        uint256 excessive=rewards.cap(0)+1;
        vm.prank(REVIEWER);vm.expectRevert();rewards.approve(0,excessive,100);
        approve(0,1000,100);rewards.authorize(0,1000,100);
        stake(B,1,100);vm.warp(START+60 days);
        vm.prank(A);vm.expectRevert();rewards.claim(0);
        excessive=rewards.cap(1)+1;
        vm.prank(REVIEWER);vm.expectRevert();rewards.approve(1,excessive,100);
        approve(1,1000,100);rewards.authorize(1,1000,100);
        vm.prank(B);rewards.claim(1);require(rewards.paid()==1000&&rewards.committed()==2000);
    }
    function testNoRewardsForEmptyOrExpiredCohort() public {
        vm.warp(START+30 days);
        vm.prank(REVIEWER);vm.expectRevert();rewards.approve(0,1,0);
        stake(A,1,100);vm.warp(START+90 days);
        vm.prank(REVIEWER);vm.expectRevert();rewards.approve(1,1,100);
        vm.prank(A);principal.withdraw(1);require(principal.totalLiability()==0);
    }
    function testRewardFailureRollbackAndPrincipalIndependence() public {
        stake(A,0,100);vm.warp(START+30 days);approve(0,1000,100);rewards.authorize(0,1000,100);
        vm.prank(address(rewards));require(token.transfer(address(this),ALLOCATION));
        vm.prank(A);vm.expectRevert();rewards.claim(0);
        require(!rewards.claimed(0,A)&&rewards.paid()==0);
        vm.prank(A);principal.withdraw(0);require(principal.totalLiability()==0);
        require(token.transfer(address(rewards),ALLOCATION));vm.prank(A);rewards.claim(0);require(rewards.paid()==1000);
    }
    function testRuntimeFaultAndPublicChainDenied() public {
        stake(A,0,100);vm.warp(START+30 days);approve(0,1000,100);rewards.authorize(0,1000,100);
        bytes memory original=address(principal).code;vm.etch(address(principal),hex"60006000f3");
        vm.prank(A);vm.expectRevert();rewards.claim(0);vm.etch(address(principal),original);
        vm.chainId(8453);vm.prank(A);vm.expectRevert();principal.withdraw(0);
        vm.prank(A);vm.expectRevert();rewards.claim(0);
        vm.chainId(31337);vm.prank(A);principal.withdraw(0);vm.prank(A);rewards.claim(0);
    }
    function testNoAdminExitOrThirdPartyClaim() public {
        stake(A,0,100);vm.warp(START+30 days);approve(0,1000,100);rewards.authorize(0,1000,100);
        vm.prank(B);vm.expectRevert();rewards.claim(0);
        vm.prank(B);vm.expectRevert();principal.withdraw(0);
        (bool ok,)=address(principal).call(abi.encodeWithSignature("withdraw(address,uint256)",B,100));require(!ok);
        (ok,)=address(rewards).call(abi.encodeWithSignature("recover(address,uint256)",B,100));require(!ok);
        vm.prank(A);principal.withdraw(0);vm.prank(A);rewards.claim(0);
    }
    function testFuzz_ProRataAndPrincipalConservation(uint256 x,uint256 y,uint256 z) public {
        uint256 a=1+x%1000000;uint256 b=1+y%1000000;uint256 budget=10000000+z%10000000;
        stake(A,0,a);stake(B,0,b);vm.warp(START+30 days);
        approve(0,budget,a+b);rewards.authorize(0,budget,a+b);
        vm.prank(A);rewards.claim(0);vm.prank(B);rewards.claim(0);
        require(rewards.paid()<=budget&&budget-rewards.paid()<=1);
        vm.prank(A);principal.withdraw(0);vm.prank(B);principal.withdraw(0);
        require(principal.totalLiability()==0&&token.balanceOf(address(principal))==0);
        require(token.balanceOf(address(rewards))+rewards.paid()==ALLOCATION&&token.totalSupply()==888888888000000);
    }
}
