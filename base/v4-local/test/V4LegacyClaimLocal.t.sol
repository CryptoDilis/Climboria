// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {MerkleProof} from "openzeppelin-contracts/contracts/utils/cryptography/MerkleProof.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
interface VmLegacyLocal {
    function chainId(uint256) external;
    function warp(uint256) external;
    function expectRevert() external;
    function prank(address) external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
}
contract LegacyAssetFixture is ERC20 {
    constructor(uint256 n) ERC20("Synthetic legacy reserve","LOCAL"){require(block.chainid==31337);_mint(msg.sender,n);}
}
contract V4LegacyClaimLocalTest {
    VmLegacyLocal constant vm=VmLegacyLocal(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant MAX=8888888880000;
    uint256 constant START=100 days;
    bytes32 constant MANIFEST=bytes32(uint256(99));
    address constant A=address(0x10001);
    address constant B=address(0x10002);
    LegacyAssetFixture token;
    function setUp() public {vm.chainId(31337);vm.warp(START);token=new LegacyAssetFixture(MAX*2);}
    function record(uint256 id,uint64 slot,address to,uint256 amount) private pure returns(V4LegacyClaimLocal.Claim memory){
        return V4LegacyClaimLocal.Claim(bytes32(id),slot,to,amount);
    }
    function leaf(address target,V4LegacyClaimLocal.Claim memory x) private view returns(bytes32){
        return keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),target,address(token),MANIFEST,uint64(100),x))));
    }
    function pair(bytes32 a,bytes32 b) private pure returns(bytes32){
        return a<b?keccak256(abi.encodePacked(a,b)):keccak256(abi.encodePacked(b,a));
    }
    function make(V4LegacyClaimLocal.Claim memory a,V4LegacyClaimLocal.Claim memory b,uint256 cap,uint256 funding)
        private returns(V4LegacyClaimLocal c,bytes32[] memory pa,bytes32[] memory pb){
        address target=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        bytes32 la=leaf(target,a);bytes32 lb=leaf(target,b);
        c=new V4LegacyClaimLocal(token,pair(la,lb),MANIFEST,100,START+1 days,START+10 days,cap);
        require(address(c)==target);
        if(funding!=0)require(token.transfer(address(c),funding));
        pa=new bytes32[](1);pb=new bytes32[](1);pa[0]=lb;pb[0]=la;
    }
    function testLegacyFixedDestinationPermissionlessRelayAndReplay() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,)=make(record(1,100,A,60),record(2,99,B,40),100,100);
        vm.warp(START+1 days);vm.prank(B);c.claim(record(1,100,A,60),pa);
        require(token.balanceOf(A)==60&&token.balanceOf(B)==0&&c.paid()==60&&c.consumed(bytes32(uint256(1))));
        vm.expectRevert();c.claim(record(1,100,A,60),pa);
    }
    function testLegacyTamperedDestinationAmountAndSourceDenied() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,)=make(record(1,99,A,60),record(2,99,B,40),100,100);
        vm.warp(START+1 days);
        vm.expectRevert();c.claim(record(1,99,B,60),pa);
        vm.expectRevert();c.claim(record(1,99,A,61),pa);
        vm.expectRevert();c.claim(record(3,99,A,60),pa);
        vm.expectRevert();c.claim(record(1,98,A,60),pa);
        require(c.paid()==0);
    }
    function testLegacyDuplicateSourceAcrossDifferentLeavesDenied() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,bytes32[] memory pb)=make(record(1,99,A,60),record(1,98,B,40),100,100);
        vm.warp(START+1 days);c.claim(record(1,99,A,60),pa);
        vm.expectRevert();c.claim(record(1,98,B,40),pb);
        require(c.paid()==60&&token.balanceOf(B)==0);
    }
    function testLegacyEvenProvenPostCutoffLeafRejected() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,bytes32[] memory pb)=make(record(1,101,A,60),record(2,100,B,40),100,100);
        vm.warp(START+1 days);vm.expectRevert();c.claim(record(1,101,A,60),pa);
        c.claim(record(2,100,B,40),pb);require(c.paid()==40);
    }
    function testLegacyWindowBoundariesAndNoExit() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,bytes32[] memory pb)=make(record(1,99,A,60),record(2,99,B,40),100,100);
        vm.warp(START+1 days-1);vm.expectRevert();c.claim(record(1,99,A,60),pa);
        vm.warp(START+1 days);c.claim(record(1,99,A,60),pa);
        vm.warp(START+10 days);vm.expectRevert();c.claim(record(2,99,B,40),pb);
        (bool ok,)=address(c).call(abi.encodeWithSignature("withdraw(address,uint256)",A,40));
        require(!ok&&token.balanceOf(address(c))==40);
    }
    function testLegacyUnderfundingFailsWithoutConsumptionThenRetry() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,)=make(record(1,99,A,60),record(2,99,B,40),100,99);
        vm.warp(START+1 days);vm.expectRevert();c.claim(record(1,99,A,60),pa);
        require(c.paid()==0&&!c.consumed(bytes32(uint256(1)))&&token.balanceOf(A)==0);
        require(token.transfer(address(c),1));c.claim(record(1,99,A,60),pa);require(c.paid()==60);
    }
    function testLegacyOvercommittedRootCannotExceedBudgetEvenWithDonation() public {
        (V4LegacyClaimLocal c,bytes32[] memory pa,bytes32[] memory pb)=make(record(1,99,A,60),record(2,99,B,60),100,120);
        vm.warp(START+1 days);c.claim(record(1,99,A,60),pa);
        vm.expectRevert();c.claim(record(2,99,B,60),pb);require(c.paid()==60&&token.balanceOf(address(c))==60);
    }
    function testLegacyPublicChainCapAndCrossDeploymentReplay() public {
        vm.expectRevert();new V4LegacyClaimLocal(token,bytes32(uint256(1)),MANIFEST,100,START+1 days,START+10 days,MAX+1);
        (V4LegacyClaimLocal c,bytes32[] memory pa,)=make(record(1,99,A,60),record(2,99,B,40),100,100);
        V4LegacyClaimLocal other=new V4LegacyClaimLocal(token,c.root(),MANIFEST,100,START+1 days,START+10 days,100);
        require(token.transfer(address(other),100));
        vm.warp(START+1 days);vm.expectRevert();other.claim(record(1,99,A,60),pa);
        vm.chainId(8453);vm.expectRevert();c.claim(record(1,99,A,60),pa);
        bytes32 root=c.root();
        vm.expectRevert();new V4LegacyClaimLocal(token,root,MANIFEST,100,START+2 days,START+10 days,100);
        vm.chainId(31337);c.claim(record(1,99,A,60),pa);
    }
    function testFuzz_LegacyFiniteReserveConservation(uint256 raw) public {
        uint256 a=1+raw%(MAX-1);uint256 b=MAX-a;
        (V4LegacyClaimLocal c,bytes32[] memory pa,bytes32[] memory pb)=make(record(1,99,A,a),record(2,100,B,b),MAX,MAX);
        uint256 supply=token.totalSupply();vm.warp(START+1 days);
        c.claim(record(2,100,B,b),pb);c.claim(record(1,99,A,a),pa);
        require(c.paid()==MAX&&token.balanceOf(address(c))==0&&token.balanceOf(A)==a&&token.balanceOf(B)==b);
        require(token.totalSupply()==supply);
    }

    function testLegacyIndependentOfflineMerkleVector() public {
        (V4LegacyClaimLocal c,,)=make(record(1,99,A,60),record(2,99,B,40),100,100);
        bytes32 m=0x1adfebe2dfc82d43916acc8a7e612fb1af956953856e669b5035fd805b7f8c15;
        bytes32 l1=c.leafFor(address(0x10001),address(0x10002),m,100,
            V4LegacyClaimLocal.Claim(0x0724c98c92cfeba98ad73287663712985f1a1dd78f0d6f746aa5d2a5ab50cf88,100,address(2),40));
        bytes32 l2=c.leafFor(address(0x10001),address(0x10002),m,100,
            V4LegacyClaimLocal.Claim(0xa9eceabc26774a0fe1a1cc75ec0717f3125a3bc75810cadb1350dd25853c6660,100,address(1),60));
        require(l1==0x58940c22f259eff7865583c7f073d3776b8664b0c7065626b7b83e558959a1d7);
        require(l2==0x3af1d1d48b17418b35d531f137dad3acb3ea88d0c15cc43280c29f32567d66cf);
        bytes32 r=0x19fed27bd1bfdc4ac232ebfa4a3b60cdbcdf96fc0536377b3bc24002c5731822;
        bytes32[] memory p=new bytes32[](1);p[0]=l2;
        require(MerkleProof.verify(p,r,l1));
        p[0]=l1;require(MerkleProof.verify(p,r,l2));
        require(!MerkleProof.verify(p,r,l1));
    }
}
