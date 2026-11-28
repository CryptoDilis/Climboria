// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4DistributionGuardLocal,V4DistributionFactoryLocal} from "../src/V4DistributionGuardLocal.sol";
import {V4DistributionGenesisLocal,V4DistributionGenesisDeployer} from "../src/V4DistributionGenesisLocal.sol";
import {V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
interface VmDist {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function expectRevert() external;
    function prank(address) external;
}
contract V4DistributionLocalTest {
    VmDist constant vm=VmDist(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4DistributionGuardLocal guard;V4DistributionGenesisLocal token;V4SharedEvidenceLocal registry;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4DistributionFactoryLocal f=new V4DistributionFactoryLocal(new V4DistributionGenesisDeployer());
        (wallet,guard)=f.create(owners);
        quorum(abi.encodeCall(guard.issueLocal,(1,MARKETING,START,START+1 hours)));
        token=guard.token();registry=guard.registry();
    }
    function signatures(bytes memory data,uint256 count) private returns(bytes memory sigs){
        bytes32 h=wallet.getTransactionHash(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<count;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);sigs=abi.encodePacked(sigs,r,s,v);}
    }
    function exec(bytes memory data,bytes memory sigs) private returns(bool){
        return wallet.execTransaction(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
    }
    function quorum(bytes memory data) private {require(exec(data,signatures(data,3)));}
    function reject(bytes memory data,uint256 count) private {bytes memory sigs=signatures(data,count);vm.expectRevert();exec(data,sigs);}
    function proposal(uint256 pool,uint256 amount,bytes32 evidence,bytes32 salt,uint256 month) private view returns(bytes memory){
        return abi.encodeCall(guard.proposeDistribution,(1,pool,PAYEE,amount,evidence,month,salt,0,block.timestamp,block.timestamp+1 hours));
    }
    function propose(uint256 pool,uint256 amount,bytes32 evidence,bytes32 salt,uint256 month) private returns(bytes32){
        quorum(proposal(pool,amount,evidence,salt,month));
        return keccak256(abi.encode(block.chainid,address(guard.vaults(pool)),address(token),uint256(1),PAYEE,amount,evidence,month,salt,uint256(0)));
    }
    function testGenesisMembershipAndSealedPools() public view {
        require(token.totalSupply()==888888888000000&&registry.memberCount()==3&&registry.token()==address(token));
        for(uint256 i;i<11;++i){
            address r=token.reserves(i);require(token.balanceOf(r)==token.reserveAmount(i));
            if(i==1||i==2||i==8)require(registry.memberHash(r)==r.codehash&&address(guard.vaults(i))==r);
            else require(registry.memberHash(r)==0&&address(guard.vaults(i))==address(0));
        }
        require(token.balanceOf(MARKETING)==3111111108000);
    }
    function testSharedEvidenceAcrossMarketingAndCommunity() public {
        vm.warp(START+30 days);bytes32 e=bytes32(uint256(1));
        bytes32 m=propose(8,10,e,bytes32(uint256(2)),1);
        bytes32 t=propose(1,20,e,bytes32(uint256(3)),1);
        V4DistributionLocal mv=guard.vaults(8);V4DistributionLocal tv=guard.vaults(1);
        vm.warp(START+32 days);mv.execute(m);
        vm.expectRevert();tv.execute(t);
        (address v,bytes32 p)=registry.consumed(e);require(v==address(mv)&&p==m&&token.balanceOf(PAYEE)==10);
        (uint256 spent,)=tv.snapshot();require(spent==0);
    }
    function testActualIndependentCommunityPayments() public {
        V4DistributionLocal a=guard.vaults(1);V4DistributionLocal b=guard.vaults(2);
        (,uint256 capA)=a.snapshot();(,uint256 capB)=b.snapshot();
        bytes32 x=propose(1,capA,bytes32(uint256(1)),bytes32(uint256(2)),0);
        bytes32 y=propose(2,capB,bytes32(uint256(3)),bytes32(uint256(4)),0);
        vm.warp(START+2 days);a.execute(x);b.execute(y);
        (uint256 spentA,uint256 leftA)=a.snapshot();(uint256 spentB,uint256 leftB)=b.snapshot();
        require(spentA==capA&&spentB==capB&&leftA==0&&leftB==0&&token.balanceOf(PAYEE)==capA+capB);
        require(token.balanceOf(token.reserves(0))==token.reserveAmount(0)&&token.balanceOf(token.reserves(3))==token.reserveAmount(3));
    }
    function testQuorumSealedPoolAndFutureMonthRestrictions() public {
        bytes32 e=bytes32(uint256(1));bytes32 s=bytes32(uint256(2));
        reject(proposal(1,1,e,s,0),2);reject(proposal(0,1,e,s,0),3);reject(proposal(3,1,e,s,0),3);
        reject(proposal(1,1,e,s,2),3);
        V4DistributionLocal a=guard.vaults(1);
        vm.expectRevert();a.propose(PAYEE,1,e,0,s,0);
        require(wallet.nonce()==1);
    }
    function testCancellationAndTransferRollbackSharedRegistry() public {
        bytes32 e=bytes32(uint256(1));
        bytes32 x=propose(1,1,e,bytes32(uint256(2)),0);
        quorum(abi.encodeCall(guard.cancelDistribution,(1,1,x,START,START+1 hours)));
        bytes32 y=propose(2,1,e,bytes32(uint256(3)),0);
        V4DistributionLocal a=guard.vaults(1);V4DistributionLocal b=guard.vaults(2);
        uint256 balance=token.balanceOf(address(b));
        vm.prank(address(b));require(token.transfer(address(this),balance));
        vm.warp(START+2 days);vm.expectRevert();a.execute(x);
        vm.expectRevert();b.execute(y);
        (address v,)=registry.consumed(e);(uint256 spent,)=b.snapshot();require(v==address(0)&&spent==0);
        require(token.transfer(address(b),balance));b.execute(y);
        (v,)=registry.consumed(e);require(v==address(b)&&token.balanceOf(PAYEE)==1);
    }
    function testCommunityWindowEndsAt48Months() public {
        vm.warp(START+47*30 days);
        bytes32 id=propose(1,1,bytes32(uint256(1)),bytes32(uint256(2)),47);
        vm.warp(START+48*30 days);
        V4DistributionLocal a=guard.vaults(1);
        vm.expectRevert();a.execute(id);
        reject(proposal(1,1,bytes32(uint256(3)),bytes32(uint256(4)),48),3);
    }
}
