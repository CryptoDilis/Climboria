// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4StakingSafeLocal} from "../src/V4StakingSafeLocal.sol";
import {V4StakingPrincipalLocal,V4StakingRewardsLocal} from "../src/V4StakingLocal.sol";
import {StakingAssetFixture} from "./V4StakingLocal.t.sol";
interface VmStakeSafe {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4StakingSafeLocalTest {
    VmStakeSafe constant vm=VmStakeSafe(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant ALLOCATION=106666666560000;
    address constant A=address(0x100011);
    address constant B=address(0x100012);
    address constant REVIEWER=address(0x100013);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4StakingSafeLocal guard;StakingAssetFixture token;
    V4StakingPrincipalLocal principal;V4StakingRewardsLocal rewards;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        token=new StakingAssetFixture(A,B);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4StakingSafeLocal(wallet,address(singleton),token,REVIEWER);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        bytes memory data=abi.encodeCall(guard.initialize,(1,START,START+1 hours));
        reject(data,2);quorum(data);
        principal=guard.principal();rewards=guard.rewards();require(token.transfer(address(rewards),ALLOCATION));
        vm.prank(A);token.approve(address(principal),100);
        vm.prank(A);principal.stake(0,100);
        vm.prank(B);token.approve(address(principal),300);
        vm.prank(B);principal.stake(0,300);
        vm.warp(START+30 days);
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
    function approval(uint256 budget) private {vm.prank(REVIEWER);rewards.approve(0,budget,400);}
    function sched(uint256 budget) private view returns(bytes memory){
        return abi.encodeCall(guard.schedule,(0,budget,400,guard.epoch(),block.timestamp,block.timestamp+1 hours));
    }
    function auth(uint256 budget) private view returns(bytes memory){
        return abi.encodeCall(guard.authorize,(0,budget,400,guard.epoch(),block.timestamp,block.timestamp+1 hours));
    }
    function testReviewerAndTwoActualQuorums() public {
        reject(sched(1000),3);approval(1000);reject(sched(1000),2);quorum(sched(1000));
        reject(auth(1000),3);vm.warp(START+32 days-1);reject(auth(1000),3);
        vm.warp(START+32 days);reject(auth(1000),2);quorum(auth(1000));reject(auth(1000),3);
        vm.prank(A);principal.withdraw(0);vm.prank(A);rewards.claim(0);
        vm.prank(B);principal.withdraw(0);vm.prank(B);rewards.claim(0);
        require(rewards.paid()==1000&&principal.totalLiability()==0);
    }
    function testCancellationAndPrincipalIndependence() public {
        approval(1000);quorum(sched(1000));bytes32 action=rewards.digest(0,1000,400);
        bytes memory data=abi.encodeCall(guard.cancel,(action,1,block.timestamp,block.timestamp+1 hours));
        reject(data,2);quorum(data);reject(sched(1000),3);
        vm.warp(START+32 days);reject(auth(1000),3);
        vm.prank(A);principal.withdraw(0);vm.prank(B);principal.withdraw(0);
        require(guard.cancelled(action)&&rewards.committed()==0&&principal.totalLiability()==0);
    }
    function testRotationInvalidatesScheduleAndRequiresFreshQuorum() public {
        approval(1000);quorum(sched(1000));
        address[] memory owners=wallet.getOwners();address replacement=address(0x100014);
        quorum(abi.encodeCall(guard.scheduleRotation,(1,owners[3],owners[4],replacement,block.timestamp,block.timestamp+1 hours)));
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        bytes memory signatures=sigs(address(wallet),swap,3);vm.warp(START+32 days);
        require(exec(address(wallet),swap,signatures)&&guard.epoch()==2);
        reject(auth(1000),3);quorum(sched(1000));reject(auth(1000),3);
        vm.warp(START+34 days);quorum(auth(1000));require(rewards.committed()==1000);
    }
    function testFundingFailureAndMutatedRewardRollback() public {
        approval(1000);quorum(sched(1000));vm.warp(START+32 days);
        bytes32 id=guard.scheduleId(rewards.digest(0,1000,400),1);
        bytes memory original=address(rewards).code;
        vm.etch(address(rewards),hex"60006000f3");reject(auth(1000),3);vm.etch(address(rewards),original);
        vm.prank(address(rewards));require(token.transfer(address(this),ALLOCATION));
        reject(auth(1000),3);(,,uint8 state)=guard.schedules(id);
        require(state==1&&rewards.committed()==0);
        require(token.transfer(address(rewards),ALLOCATION));quorum(auth(1000));
    }
    function testWrongDomainWindowAndDirectCallsDenied() public {
        approval(1000);reject(abi.encodePacked(sched(1000),uint256(0)),3);
        reject(abi.encodeCall(guard.schedule,(0,1000,400,1,START,START+1 hours)),3);
        reject(sched(1001),3);quorum(sched(1000));
        vm.warp(START+32 days);reject(auth(1001),3);
        vm.expectRevert();rewards.authorize(0,1000,400);
        vm.expectRevert();guard.authorize(0,1000,400,1,block.timestamp,block.timestamp+1 hours);
        quorum(auth(1000));
    }
    function testReviewerCannotBecomeSafeOwnerAndLateBatchDenied() public {
        address[] memory owners=wallet.getOwners();
        reject(abi.encodeCall(guard.scheduleRotation,(1,owners[3],owners[4],REVIEWER,block.timestamp,block.timestamp+1 hours)),3);
        approval(1000);vm.warp(START+58 days);reject(sched(1000),3);
        vm.warp(START+60 days);vm.prank(A);principal.withdraw(0);require(principal.totalLiability()==300);
    }
}
