// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4BurnAwareModularBindingVerifierLocal} from "../src/V4BurnAwareModularBindingVerifierLocal.sol";
import {V4BurnAwareWitnessPolicyFactoryLocal} from "../src/V4BurnAwareWitnessPolicyFactoryLocal.sol";
import {V4BurnAwareWitnessPolicyLocal} from "../src/V4BurnAwareWitnessPolicyLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "../src/V4TransferGatedModularGenesisLocal.sol";
import {V4TransferGatedModularProvenanceLocal} from "../src/V4TransferGatedModularProvenanceLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "../src/V4BurnAwareLegacyReserveLocal.sol";
import {V4ModularBurnAwareLegacyFactoryLocal} from "../src/V4ModularBurnAwareLegacyFactoryLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";

interface VmTransferGatedGenesis {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
}
/// @dev Test contract is the synthetic controller, NOT a Safe. No public deployment.
contract V4TransferGatedModularGenesisLocalTest {
    VmTransferGatedGenesis constant vm=VmTransferGatedGenesis(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant SUPPLY=888888888000000;
    uint256 constant MARKETING_RAW=3111111108000;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    V4TransferGatedModularGenesisLocal public token;
    V4TransferGatedModularProvenanceLocal stage;
    V4BurnAwareLegacyReserveLocal.Terms terms;
    V4LegacyClaimLocal.Claim claimRow;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        address[4] memory modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularBurnAwareLegacyFactoryLocal())];
        bytes32[4] memory hashes;
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address asset=vm.computeCreateAddress(predicted,1);
        IModularFactoryLocal.Config memory cfg=IModularFactoryLocal.Config(address(this),MARKETING,address(0x100007),address(0x100008),
            [address(0),address(0),address(0)],legacyCommitment(asset));
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,asset,cfg,address(this).codehash,modules,hashes));
        stage=new V4TransferGatedModularProvenanceLocal(plan);
        require(address(stage)==predicted);
        token=V4TransferGatedModularGenesisLocal(stage.deploy(cfg,modules,hashes));
        require(address(token)==asset&&stage.tokenHash()==asset.codehash);
    }
    function legacyCommitment(address asset) private returns(bytes32){
        address r=vm.computeCreateAddress(asset,11);
        claimRow=V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,PAYEE,100);
        bytes32 leaf=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,asset,bytes32(uint256(7)),uint64(100),claimRow))));
        terms=V4BurnAwareLegacyReserveLocal.Terms(leaf,bytes32(uint256(7)),bytes32(uint256(8)),100,START+8 days,START+20 days,100);
        return keccak256(abi.encode("CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",uint256(31337),r,asset,terms));
    }
    function testExactGenesisAndPreBindingBurnDenied() public {
        require(token.initialSupply()==SUPPLY&&token.totalSupply()==SUPPLY&&token.totalBurned()==0&&!token.burnEnabled());
        uint256 sum=token.balanceOf(MARKETING);
        require(sum==MARKETING_RAW);
        for(uint256 i;i<11;++i){
            address r=token.reserves(i);
            require(stage.reserveAddress(i)==r&&stage.reserveHash(i)==r.codehash&&token.balanceOf(r)==token.reserveAmount(i));
            sum+=token.balanceOf(r);
        }
        require(sum==SUPPLY);
        vm.prank(MARKETING);vm.expectRevert();token.burn(1);
        vm.prank(MARKETING);vm.expectRevert();token.enableBurn();
        token.enableBurn();vm.expectRevert();token.enableBurn();
        require(token.burnEnabled()&&token.totalSupply()==SUPPLY);
    }
    function testHolderOnlyBurnNoMintOrAllowanceBurn() public {
        token.enableBurn();
        vm.prank(MARKETING);token.transfer(PAYEE,100);
        vm.prank(PAYEE);token.approve(MARKETING,40);
        vm.prank(MARKETING);(bool ok,)=address(token).call(abi.encodeWithSignature("burnFrom(address,uint256)",PAYEE,40));require(!ok);
        (ok,)=address(token).call(abi.encodeWithSignature("mint(address,uint256)",PAYEE,1));require(!ok);
        vm.prank(PAYEE);vm.expectRevert();token.burn(101);
        vm.prank(PAYEE);vm.expectRevert();token.burn(0);
        vm.prank(PAYEE);token.burn(60);
        require(token.balanceOf(PAYEE)==40&&token.allowance(PAYEE,MARKETING)==40&&token.totalBurned()==60&&token.totalSupply()==SUPPLY-60);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
    }
    function testBurnCompatibleProvenanceAndReserveSettlement() public {
        token.enableBurn();
        vm.prank(MARKETING);token.burn(10);
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(token.reserves(10));r.activate(terms);
        vm.prank(MARKETING);token.burn(20);
        vm.warp(START+8 days);bytes32[] memory proof=new bytes32[](0);
        r.claim(claimRow,proof);
        vm.prank(PAYEE);token.burn(15);
        stage.validate(address(token),stage.expectedPlan(),stage.record());
        require(r.paid()==100&&token.balanceOf(address(r))==token.reserveAmount(10)-100&&token.balanceOf(PAYEE)==85);
        require(token.totalBurned()==45&&token.totalSupply()==SUPPLY-45);
        vm.expectRevert();r.claim(claimRow,proof);
    }
    function testBurnDisabledOnPublicChain() public {
        vm.chainId(84532);vm.expectRevert();token.enableBurn();
        vm.chainId(31337);token.enableBurn();
        vm.chainId(8453);vm.prank(MARKETING);vm.expectRevert();token.burn(1);
        require(token.totalBurned()==0);
    }
    function testPrebindingTransferAndAllowanceSpendDenied() public {
        address reserve=token.reserves(4);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,1);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(reserve,1);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,0);
        vm.prank(MARKETING);token.approve(PAYEE,100);
        vm.prank(PAYEE);vm.expectRevert();token.transferFrom(MARKETING,reserve,1);
        require(token.allowance(MARKETING,PAYEE)==100&&token.balanceOf(MARKETING)==MARKETING_RAW);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        require(token.totalSupply()==SUPPLY&&token.totalBurned()==0&&!token.burnEnabled());
        token.enableBurn();
        vm.prank(PAYEE);token.transferFrom(MARKETING,PAYEE,100);
        vm.prank(PAYEE);token.transfer(MARKETING,10);
        require(token.allowance(MARKETING,PAYEE)==0&&token.balanceOf(PAYEE)==90&&token.burnEnabled());
        vm.expectRevert();token.enableBurn();
    }
    function testPublicChainTransferDeniedAfterEnable() public {
        token.enableBurn();
        vm.chainId(84532);vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,1);
        vm.chainId(8453);vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,1);
        vm.chainId(31337);vm.prank(MARKETING);token.transfer(PAYEE,1);
        require(token.balanceOf(PAYEE)==1);
    }
}
