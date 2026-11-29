// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4LegacyDirectReserveLocal,V4LegacyGenesisCandidateLocal} from "../src/V4LegacyDirectReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
import {V4GenesisLocalFixture} from "../src/V4GenesisLocalFixture.sol";
interface VmDirectLegacy {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
    function etch(address,bytes calldata) external;
}
contract V4LegacyDirectReserveLocalTest {
    VmDirectLegacy constant vm=VmDirectLegacy(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant ALLOCATION=8888888880000;
    address constant MARKETING=address(0x20001);
    address constant A=address(0x20002);
    address constant B=address(0x20003);
    address constant S1=address(0x20004);
    address constant S2=address(0x20005);
    address constant S3=address(0x20006);
    V4LegacyGenesisCandidateLocal token;
    V4LegacyDirectReserveLocal reserve;
    V4LegacyDirectReserveLocal.Terms terms;
    V4LegacyClaimLocal.Claim a;
    V4LegacyClaimLocal.Claim b;
    bytes32[] pa;
    bytes32[] pb;
    function leaf(address r,address t,V4LegacyClaimLocal.Claim memory x) private pure returns(bytes32){
        return keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,t,bytes32(uint256(7)),uint64(100),x))));
    }
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        address t=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address r=vm.computeCreateAddress(t,11);
        a=V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,A,60);
        b=V4LegacyClaimLocal.Claim(bytes32(uint256(2)),100,B,40);
        bytes32 la=leaf(r,t,a);bytes32 lb=leaf(r,t,b);
        bytes32 root=la<lb?keccak256(abi.encodePacked(la,lb)):keccak256(abi.encodePacked(lb,la));
        terms=V4LegacyDirectReserveLocal.Terms(root,bytes32(uint256(7)),bytes32(uint256(8)),100,START+1 days,START+10 days,100);
        bytes32 commitment=keccak256(abi.encode("CLIMB_V4_SYNTHETIC_DIRECT_RESERVE_V1",uint256(31337),r,t,terms));
        address[3] memory signers=[S1,S2,S3];
        token=new V4LegacyGenesisCandidateLocal(MARKETING,signers,commitment);
        reserve=V4LegacyDirectReserveLocal(token.reserves(10));
        require(address(token)==t&&address(reserve)==r);
        pa.push(lb);pb.push(la);
    }
    function approve(address signer) private {vm.prank(signer);reserve.approve(terms);}
    function activate() private {approve(S1);approve(S2);approve(S3);reserve.activate(terms);}
    function testDirectReserveCanonicalAllocationAndOriginalSealed() public {
        require(token.balanceOf(address(reserve))==ALLOCATION&&reserve.reserveId()==10);
        require(token.totalSupply()==888888888000000&&token.decimals()==6);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        V4GenesisLocalFixture old=new V4GenesisLocalFixture(MARKETING);
        address sealedReserve=old.reserves(10);
        (bool ok,)=sealedReserve.call(abi.encodeWithSignature("withdraw(address,uint256)",A,1));
        require(!ok&&old.balanceOf(sealedReserve)==ALLOCATION);
    }
    function testDirectReserveRequiresAllApprovalsAndNoRepeat() public {
        vm.expectRevert();reserve.approve(terms);
        approve(S1);
        vm.expectRevert();reserve.activate(terms);
        vm.prank(S1);vm.expectRevert();reserve.approve(terms);
        approve(S2);vm.expectRevert();reserve.activate(terms);
        approve(S3);reserve.activate(terms);
        vm.expectRevert();reserve.activate(terms);
        require(reserve.active()&&reserve.approvals()==3);
    }
    function testDirectReserveTermsCannotSubstitute() public {
        V4LegacyDirectReserveLocal.Terms memory altered=terms;altered.sealId=bytes32(uint256(9));
        vm.prank(S1);vm.expectRevert();reserve.approve(altered);
        altered=terms;altered.budget=ALLOCATION;
        vm.prank(S1);vm.expectRevert();reserve.approve(altered);
        altered=terms;altered.root=bytes32(uint256(9));
        vm.prank(S1);vm.expectRevert();reserve.approve(altered);
        require(reserve.approvals()==0);activate();
    }
    function testDirectReserveExactPayoutAndNoExternalFunding() public {
        vm.expectRevert();reserve.claim(a,pa);
        activate();vm.expectRevert();reserve.claim(a,pa);
        vm.warp(START+1 days);
        vm.prank(B);reserve.claim(a,pa);
        vm.expectRevert();reserve.claim(a,pa);
        reserve.claim(b,pb);
        require(reserve.paid()==100&&token.balanceOf(A)==60&&token.balanceOf(B)==40);
        require(token.balanceOf(address(reserve))==ALLOCATION-100&&token.totalSupply()==888888888000000);
        require(token.allowance(address(reserve),A)==0);
        (bool ok,)=address(reserve).call(abi.encodeWithSignature("withdraw(address,uint256)",A,ALLOCATION-100));
        require(!ok);
    }
    function testDirectReserveRejectsChangedClaimAndWrongProof() public {
        activate();vm.warp(START+1 days);
        V4LegacyClaimLocal.Claim memory changed=a;changed.destination=B;
        vm.expectRevert();reserve.claim(changed,pa);
        changed=a;changed.amount=61;vm.expectRevert();reserve.claim(changed,pa);
        vm.expectRevert();reserve.claim(a,pb);
        require(reserve.paid()==0&&!reserve.consumed(a.sourceId));
    }
    function testDirectReservePublicChainAndLateActivationDenied() public {
        approve(S1);approve(S2);approve(S3);
        vm.chainId(8453);vm.expectRevert();reserve.activate(terms);
        vm.chainId(31337);vm.warp(START+1 days);
        vm.expectRevert();reserve.activate(terms);
        require(!reserve.active());
    }
    function testDirectReserveCodePinAndExpiry() public {
        activate();vm.warp(START+1 days);
        bytes memory code=address(token).code;
        vm.etch(address(token),hex"60006000f3");
        vm.expectRevert();reserve.claim(a,pa);
        vm.etch(address(token),code);
        reserve.claim(a,pa);
        vm.warp(START+10 days);vm.expectRevert();reserve.claim(b,pb);
        require(reserve.paid()==60&&token.balanceOf(address(reserve))==ALLOCATION-60);
    }
    function testDirectReserveDonationCannotExpandBudgetOrRedirect() public {
        activate();vm.prank(MARKETING);token.transfer(address(reserve),100);
        vm.warp(START+1 days);reserve.claim(a,pa);reserve.claim(b,pb);
        require(reserve.paid()==100&&token.balanceOf(address(reserve))==ALLOCATION);
        require(token.balanceOf(A)==60&&token.balanceOf(B)==40);
    }
}
