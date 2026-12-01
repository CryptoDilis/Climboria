// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {V4LegacyGovernedReserveLocal} from "../src/V4LegacyGovernedReserveLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "../src/V4BurnAwareLegacyReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";

interface VmBurnAwareReserve {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
}
/// @dev Test-only minimal asset. This is NOT the authenticated modular genesis or Safe.
/// Deliberately includes an accounting fault injector to exercise fail-closed behavior.
contract BurnAccountingTestAsset is ERC20 {
    uint256 public constant initialSupply=888888888000000;
    uint256 public totalBurned;
    address[11] public reserves;
    address private immutable tester;
    constructor(bool aware,bytes32 expected,address holder) ERC20("Synthetic burn fixture","BURNFIX"){
        require(block.chainid==31337);tester=msg.sender;
        address r=aware?address(new V4BurnAwareLegacyReserveLocal(msg.sender,expected)):address(new V4LegacyGovernedReserveLocal(msg.sender,expected));
        reserves[10]=r;
        _mint(r,8888888880000);_mint(holder,initialSupply-8888888880000);
    }
    function burn(uint256 amount) external {
        require(block.chainid==31337&&amount!=0);_burn(msg.sender,amount);totalBurned+=amount;
    }
    function injectBurnCounter(uint256 n) external {require(msg.sender==tester);totalBurned=n;}
}
contract V4BurnAwareLegacyReserveLocalTest {
    VmBurnAwareReserve constant vm=VmBurnAwareReserve(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant SUPPLY=888888888000000;
    uint256 constant CAP=8888888880000;
    address constant HOLDER=address(0x20001);
    address constant PAYEE=address(0x20002);
    function setUp() public {vm.chainId(31337);vm.warp(START);}
    function row() private pure returns(V4LegacyClaimLocal.Claim memory){
        return V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,PAYEE,100);
    }
    function build(bool aware) private returns(BurnAccountingTestAsset asset,V4BurnAwareLegacyReserveLocal.Terms memory t){
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address reserve=vm.computeCreateAddress(predicted,1);
        bytes32 root=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),reserve,predicted,bytes32(uint256(7)),uint64(100),row()))));
        t=V4BurnAwareLegacyReserveLocal.Terms(root,bytes32(uint256(7)),bytes32(uint256(8)),100,START+8 days,START+20 days,100);
        bytes32 expected=aware?
            keccak256(abi.encode("CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",uint256(31337),reserve,predicted,t)):
            keccak256(abi.encode("CLIMB_V4_SYNTHETIC_GOVERNED_RESERVE_V1",uint256(31337),reserve,predicted,t));
        asset=new BurnAccountingTestAsset(aware,expected,HOLDER);
        require(address(asset)==predicted&&asset.reserves(10)==reserve);
    }
    function testBaselineLegitimateBurnBlocksOldReserveActivation() public {
        (BurnAccountingTestAsset a,V4BurnAwareLegacyReserveLocal.Terms memory t)=build(false);
        V4LegacyGovernedReserveLocal r=V4LegacyGovernedReserveLocal(a.reserves(10));
        V4LegacyGovernedReserveLocal.Terms memory old=V4LegacyGovernedReserveLocal.Terms(t.root,t.manifest,t.sealId,t.cutoff,t.opensAt,t.closesAt,t.budget);
        r.checkTerms(old);vm.prank(HOLDER);a.burn(1);
        require(a.totalSupply()==SUPPLY-1&&a.balanceOf(address(r))==CAP);
        vm.expectRevert();r.activate(old);require(!r.active());
    }
    function testBurnAwareReservePreservesClaimsAfterHolderBurns() public {
        (BurnAccountingTestAsset a,V4BurnAwareLegacyReserveLocal.Terms memory t)=build(true);
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(a.reserves(10));
        vm.prank(HOLDER);a.burn(10);r.activate(t);
        vm.prank(HOLDER);a.burn(20);vm.warp(START+8 days);
        bytes32[] memory proof=new bytes32[](0);r.claim(row(),proof);
        vm.prank(PAYEE);a.burn(15);
        vm.expectRevert();r.claim(row(),proof);
        require(a.initialSupply()==SUPPLY&&a.totalSupply()==SUPPLY-45&&a.totalBurned()==45);
        require(r.paid()==100&&a.balanceOf(address(r))==CAP-100&&a.balanceOf(PAYEE)==85);
        require(a.balanceOf(HOLDER)+a.balanceOf(address(r))+a.balanceOf(PAYEE)==a.totalSupply());
    }
    function testBurnAwareReserveRejectsInconsistentSupplyAndPreservesState() public {
        (BurnAccountingTestAsset a,V4BurnAwareLegacyReserveLocal.Terms memory t)=build(true);
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(a.reserves(10));
        a.injectBurnCounter(1);vm.expectRevert();r.activate(t);
        a.injectBurnCounter(SUPPLY+1);vm.expectRevert();r.activate(t);
        require(!r.active()&&r.paid()==0);a.injectBurnCounter(0);r.activate(t);
        vm.warp(START+8 days);bytes32[] memory proof=new bytes32[](0);
        V4LegacyClaimLocal.Claim memory x=row();
        a.injectBurnCounter(1);vm.expectRevert();r.claim(x,proof);
        require(!r.consumed(x.sourceId)&&r.paid()==0&&a.balanceOf(address(r))==CAP);
        a.injectBurnCounter(0);r.claim(x,proof);require(r.paid()==100);
    }
    function testBurnAwareReserveRejectsUnauthorizedActivationAndPublicChain() public {
        (BurnAccountingTestAsset a,V4BurnAwareLegacyReserveLocal.Terms memory t)=build(true);
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(a.reserves(10));
        vm.prank(HOLDER);vm.expectRevert();r.activate(t);
        vm.chainId(84532);vm.expectRevert();r.activate(t);
        vm.chainId(31337);r.activate(t);require(r.active());
    }
}
