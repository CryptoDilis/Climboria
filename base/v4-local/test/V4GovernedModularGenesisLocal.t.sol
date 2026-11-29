// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4GovernedModularGenesisLocal} from "../src/V4GovernedModularGenesisLocal.sol";
import {V4ModularGovernedLegacyFactoryLocal} from "../src/V4ModularGovernedLegacyFactoryLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal,V4ModularLegacyFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4LegacyGovernedReserveLocal} from "../src/V4LegacyGovernedReserveLocal.sol";
import {V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4CanonicalStakeRewardsLocal} from "../src/V4CanonicalStakingLocal.sol";
interface VmGovernedModular {
    function chainId(uint256) external;
    function warp(uint256) external;
    function expectRevert() external;
    function prank(address) external;
    function etch(address,bytes calldata) external;
}
contract V4GovernedModularGenesisLocalTest {
    VmGovernedModular constant vm=VmGovernedModular(address(uint160(uint256(keccak256("hevm cheat code")))));
    IModularFactoryLocal.Config cfg;
    address[4] modules;
    bytes32[4] hashes;
    function setUp() public {
        vm.chainId(31337);vm.warp(100 days);
        modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularGovernedLegacyFactoryLocal())];
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        cfg=IModularFactoryLocal.Config(address(this),address(0x20001),address(0x20002),address(0x20003),
            [address(0),address(0),address(0)],bytes32(uint256(7)));
    }
    function create() private returns(V4GovernedModularGenesisLocal){return new V4GovernedModularGenesisLocal(cfg,modules,hashes);}
    function testGovernedModularExactSupplyAndSiblingTypes() public {
        V4GovernedModularGenesisLocal t=create();
        require(t.totalSupply()==888888888000000&&t.decimals()==6&&t.balanceOf(cfg.marketing)==3111111108000);
        for(uint256 i;i<11;++i){
            require(t.balanceOf(t.reserves(i))==t.reserveAmount(i));
            for(uint256 j;j<i;++j)require(t.reserves(i)!=t.reserves(j));
            if(i==1||i==2||i==8)require(address(V4DistributionLocal(t.reserves(i)).control())==address(this));
            if(i==5||i==6)require(address(V4GovernancePaymentLocal(t.reserves(i)).control())==address(this));
        }
        require(address(V4CanonicalStakeRewardsLocal(t.reserves(0)).control())==address(this));
        require(V4BoundVestingLocal(t.reserves(7)).beneficiary()==cfg.team&&V4BoundVestingLocal(t.reserves(9)).beneficiary()==cfg.advisor);
        V4LegacyGovernedReserveLocal r=V4LegacyGovernedReserveLocal(t.reserves(10));
        require(r.controller()==address(this)&&r.controllerHash()==address(this).codehash&&address(r.token())==address(t));
        require(r.commitment()==cfg.legacyCommitment&&!r.active()&&t.balanceOf(address(r))==r.ALLOCATION());
        require(t.governedFactoryHash()==keccak256(type(V4ModularGovernedLegacyFactoryLocal).runtimeCode));
        for(uint256 i;i<4;++i)require(t.compiledFactoryHash(i)==hashes[i]&&t.factoryHashes(i)==hashes[i]);
    }
    function testGovernedModularRejectsOldEoaFactoryEvenWithMatchingHash() public {
        modules[3]=address(new V4ModularLegacyFactoryLocal());hashes[3]=modules[3].codehash;
        vm.expectRevert();create();
    }
    function testGovernedModularRejectsMutatedMatchingHashAndNonzeroSigners() public {
        bytes memory original=modules[3].code;bytes32 h=hashes[3];
        vm.etch(modules[3],bytes.concat(original,hex"00"));hashes[3]=modules[3].codehash;
        vm.expectRevert();create();vm.etch(modules[3],original);hashes[3]=h;
        cfg.signers[0]=address(0x20004);vm.expectRevert();create();
        cfg.signers[0]=address(0);create();
    }
    function testGovernedModularNoIndependentActivationOrRuntimeCreation() public {
        V4GovernedModularGenesisLocal t=create();
        V4LegacyGovernedReserveLocal r=V4LegacyGovernedReserveLocal(t.reserves(10));
        V4LegacyGovernedReserveLocal.Terms memory terms=V4LegacyGovernedReserveLocal.Terms(bytes32(uint256(1)),bytes32(uint256(2)),bytes32(uint256(3)),100,101 days,102 days,100);
        vm.prank(address(0x20004));vm.expectRevert();r.activate(terms);
        vm.expectRevert();IModularFactoryLocal(modules[3]).create(10,cfg);
        (bool ok,)=address(t).call(abi.encodeCall(IModularFactoryLocal.create,(10,cfg)));
        require(!ok&&!r.active()&&t.totalSupply()==888888888000000);
    }
    function testGovernedModularPublicChainsDeniedAndDistinctManifest() public {
        V4GovernedModularGenesisLocal a=create();V4GovernedModularGenesisLocal b=create();
        require(a.manifest()!=b.manifest()&&a.reserves(10)!=b.reserves(10));
        vm.chainId(8453);vm.expectRevert();create();
        vm.chainId(84532);vm.expectRevert();create();
    }
}
