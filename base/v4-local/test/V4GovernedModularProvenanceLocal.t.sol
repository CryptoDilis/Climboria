// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4GovernedModularProvenanceLocal} from "../src/V4GovernedModularProvenanceLocal.sol";
import {V4GovernedModularGenesisLocal} from "../src/V4GovernedModularGenesisLocal.sol";
import {V4LegacyGovernedReserveLocal} from "../src/V4LegacyGovernedReserveLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,
V4ModularGovernanceFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4ModularGovernedLegacyFactoryLocal} from "../src/V4ModularGovernedLegacyFactoryLocal.sol";
interface VmGovernedProvenance {
    function chainId(uint256) external;
    function warp(uint256) external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract GovernedProvenanceControllerFixture {}
contract V4GovernedModularProvenanceLocalTest {
    VmGovernedProvenance constant vm=VmGovernedProvenance(address(uint160(uint256(keccak256("hevm cheat code")))));
    IModularFactoryLocal.Config cfg;
    address[4] modules;
    bytes32[4] hashes;
    V4GovernedModularProvenanceLocal factory;
    bytes32 plan;
    address expectedAsset;
    function setUp() public {
        vm.chainId(31337);vm.warp(100 days);
        modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
                 address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularGovernedLegacyFactoryLocal())];
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        cfg=IModularFactoryLocal.Config(address(new GovernedProvenanceControllerFixture()),address(0x20001),
            address(0x20002),address(0x20003),[address(0),address(0),address(0)],bytes32(uint256(7)));
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        expectedAsset=vm.computeCreateAddress(predicted,1);
        plan=keccak256(abi.encode("CLIMB_V4_GOVERNED_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,
            expectedAsset,cfg,cfg.controller.codehash,modules,hashes));
        factory=new V4GovernedModularProvenanceLocal(plan);
        require(address(factory)==predicted&&factory.expectedToken()==expectedAsset&&factory.planDigest(cfg,modules,hashes)==plan);
    }
    function deploy() private returns(V4GovernedModularGenesisLocal){
        return V4GovernedModularGenesisLocal(factory.deploy(cfg,modules,hashes));
    }
    function testProvenanceExactOneShotAndRecordedAllocations() public {
        V4GovernedModularGenesisLocal t=deploy();
        bytes32 rec=factory.record();
        factory.validate(expectedAsset,plan,rec);
        require(address(t)==expectedAsset&&factory.tokenHash()==address(t).codehash&&factory.genesisManifest()==t.manifest());
        for(uint256 i;i<11;++i){
            address a=t.reserves(i);
            require(factory.reserveAddress(i)==a&&factory.reserveHash(i)==a.codehash&&t.balanceOf(a)==t.reserveAmount(i));
        }
        require(!V4LegacyGovernedReserveLocal(t.reserves(10)).active());
        vm.expectRevert();deploy();
        require(factory.record()==rec);
    }
    function testProvenanceRejectsPlanMutationWithoutConsumingCreate() public {
        cfg.legacyCommitment=bytes32(uint256(8));
        vm.expectRevert();deploy();
        cfg.legacyCommitment=bytes32(uint256(7));
        cfg.signers[0]=address(0x20009);
        vm.expectRevert();deploy();
        cfg.signers[0]=address(0);
        address original=modules[0];modules[0]=address(new V4ModularStakeFactoryLocal());
        vm.expectRevert();deploy();
        modules[0]=original;
        require(address(factory.token())==address(0)&&factory.record()==0);
        require(address(deploy())==expectedAsset);
    }
    function testProvenanceRejectsUnregisteredIdenticalConstructor() public {
        V4GovernedModularGenesisLocal unrelated=new V4GovernedModularGenesisLocal(cfg,modules,hashes);
        V4GovernedModularGenesisLocal t=deploy();bytes32 rec=factory.record();
        require(address(unrelated)!=address(t));
        vm.expectRevert();factory.validate(address(unrelated),plan,rec);
        vm.expectRevert();factory.validate(expectedAsset,bytes32(uint256(1)),rec);
        vm.expectRevert();factory.validate(expectedAsset,plan,bytes32(uint256(1)));
        factory.validate(expectedAsset,plan,rec);
    }
    function testProvenanceControllerChangeBeforeAndAfterCreation() public {
        bytes memory original=cfg.controller.code;vm.etch(cfg.controller,hex"60006000f3");
        vm.expectRevert();deploy();vm.etch(cfg.controller,original);
        deploy();bytes32 rec=factory.record();
        vm.etch(cfg.controller,hex"60006000f3");
        vm.expectRevert();factory.validate(expectedAsset,plan,rec);
        vm.etch(cfg.controller,original);factory.validate(expectedAsset,plan,rec);
    }
    function testProvenanceRejectsChangedChildOrModuleCode() public {
        V4GovernedModularGenesisLocal t=deploy();bytes32 rec=factory.record();
        address r=t.reserves(10);bytes memory original=r.code;
        vm.etch(r,hex"60006000f3");vm.expectRevert();factory.validate(expectedAsset,plan,rec);
        vm.etch(r,original);original=modules[3].code;
        vm.etch(modules[3],hex"60006000f3");vm.expectRevert();factory.validate(expectedAsset,plan,rec);
        vm.etch(modules[3],original);factory.validate(expectedAsset,plan,rec);
        original=address(t).code;vm.etch(address(t),hex"60006000f3");
        vm.expectRevert();factory.validate(expectedAsset,plan,rec);
        vm.etch(address(t),original);factory.validate(expectedAsset,plan,rec);
    }
    function testProvenancePublicChainAndPreconstructionValidationDenied() public {
        vm.expectRevert();factory.validate(expectedAsset,plan,bytes32(uint256(1)));
        vm.chainId(8453);vm.expectRevert();deploy();
        vm.expectRevert();new V4GovernedModularProvenanceLocal(plan);
        vm.chainId(31337);deploy();bytes32 rec=factory.record();
        vm.chainId(84532);vm.expectRevert();factory.validate(expectedAsset,plan,rec);
    }

    function testGovernedProvenanceExactRuntimeAndFactoryPin() public {
        require(address(factory).codehash==keccak256(type(V4GovernedModularProvenanceLocal).runtimeCode));
        V4GovernedModularGenesisLocal token=deploy();
        require(token.governedFactoryHash()==modules[3].codehash);
        require(token.governedFactoryHash()==keccak256(type(V4ModularGovernedLegacyFactoryLocal).runtimeCode));
        V4LegacyGovernedReserveLocal reserve=V4LegacyGovernedReserveLocal(token.reserves(10));
        require(reserve.controller()==cfg.controller&&reserve.controllerHash()==cfg.controller.codehash&&reserve.commitment()==cfg.legacyCommitment);
        require(!reserve.active()&&reserve.paid()==0);
        factory.validate(expectedAsset,plan,factory.record());
    }
}
