// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4ModularGenesisLocal} from "../src/V4ModularGenesisLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,
V4ModularGovernanceFactoryLocal,V4ModularLegacyFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4LegacyDirectReserveLocal} from "../src/V4LegacyDirectReserveLocal.sol";
import {V4CanonicalStakeRewardsLocal} from "../src/V4CanonicalStakingLocal.sol";
import {V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4FiveGenesisStageLocal} from "../src/V4FiveGenesisStageLocal.sol";
import {V4FiveStageVerifierLocal} from "../src/V4FiveStageVerifierLocal.sol";
interface VmModular {
    function chainId(uint256) external;
    function warp(uint256) external;
    function expectRevert() external;
    function expectRevert(bytes4) external;
    function etch(address,bytes calldata) external;
}
contract V4ModularGenesisLocalTest {
    VmModular constant vm=VmModular(address(uint160(uint256(keccak256("hevm cheat code")))));
    address[4] modules;
    bytes32[4] hashes;
    IModularFactoryLocal.Config cfg;
    function setUp() public {
        vm.chainId(31337);vm.warp(100 days);
        modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
                 address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularLegacyFactoryLocal())];
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        cfg=IModularFactoryLocal.Config(address(this),address(0x20001),address(0x20002),address(0x20003),
            [address(0x20004),address(0x20005),address(0x20006)],bytes32(uint256(7)));
    }
    function create() private returns(V4ModularGenesisLocal){return new V4ModularGenesisLocal(cfg,modules,hashes);}
    function testModularGenesisExactSupplyAndAllAllocations() public {
        V4ModularGenesisLocal t=create();
        require(t.totalSupply()==888888888000000&&t.decimals()==6&&t.balanceOf(cfg.marketing)==3111111108000);
        for(uint256 i;i<11;++i){
            require(t.balanceOf(t.reserves(i))==t.reserveAmount(i));
            for(uint256 j;j<i;++j)require(t.reserves(i)!=t.reserves(j));
        }
        require(t.balanceOf(address(this))==0&&t.manifest()!=0);
    }
    function testModularOriginalVaultTypesAndUnboundLegacy() public {
        V4ModularGenesisLocal t=create();
        require(address(V4CanonicalStakeRewardsLocal(t.reserves(0)).control())==address(this));
        for(uint256 i=1;i<=8;++i){
            if(i==1||i==2||i==8)require(address(V4DistributionLocal(t.reserves(i)).control())==address(this));
            if(i==5||i==6)require(address(V4GovernancePaymentLocal(t.reserves(i)).control())==address(this));
        }
        require(V4BoundVestingLocal(t.reserves(7)).beneficiary()==cfg.team);
        require(V4BoundVestingLocal(t.reserves(9)).beneficiary()==cfg.advisor);
        V4LegacyDirectReserveLocal r=V4LegacyDirectReserveLocal(t.reserves(10));
        require(address(r.token())==address(t)&&r.commitment()==cfg.legacyCommitment&&!r.active());
        require(r.approvals()==0&&t.balanceOf(address(r))==r.ALLOCATION());
    }
    function testModularRejectsWrongHashAndChangedFactoryCode() public {
        bytes32 original=hashes[1];hashes[1]=bytes32(uint256(1));
        vm.expectRevert();create();hashes[1]=original;
        vm.etch(modules[1],hex"60006000f3");
        vm.expectRevert();create();
    }
    function testModularRejectsDuplicateAndSwappedFactory() public {
        address original=modules[0];bytes32 h=hashes[0];
        modules[0]=modules[1];hashes[0]=hashes[1];
        vm.expectRevert();create();
        modules[0]=original;hashes[0]=h;
        (modules[0],modules[1])=(modules[1],modules[0]);
        (hashes[0],hashes[1])=(hashes[1],hashes[0]);
        vm.expectRevert();create();
    }
    function testModularFactoryDirectCallAndRuntimeCreateDenied() public {
        vm.expectRevert();IModularFactoryLocal(modules[0]).create(0,cfg);
        V4ModularGenesisLocal t=create();
        (bool ok,)=address(t).call(abi.encodeCall(IModularFactoryLocal.create,(0,cfg)));
        require(!ok);
        require(t.totalSupply()==888888888000000);
    }
    function testModularPublicChainsAndOverlappingRolesDenied() public {
        vm.chainId(8453);vm.expectRevert();create();
        vm.chainId(84532);vm.expectRevert();create();
        vm.chainId(31337);cfg.signers[0]=cfg.team;vm.expectRevert();create();
    }
    function testModularManifestDistinctAndOriginalVerifierRejects() public {
        V4ModularGenesisLocal a=create();V4ModularGenesisLocal b=create();
        require(a.manifest()!=b.manifest()&&a.reserves(10)!=b.reserves(10));
        V4FiveStageVerifierLocal v=new V4FiveStageVerifierLocal();
        vm.expectRevert();v.verifyReserve(address(a),address(this),10);
        bytes32 expected=a.manifest();
        vm.expectRevert();v.verify(address(a),expected,address(this),cfg.marketing);
    }

    function testFixedFactoryPinsRejectAttackerChosenMatchingRuntimeHashes() public {
        for(uint256 i;i<4;++i){
            bytes memory original=modules[i].code;
            bytes32 originalHash=hashes[i];
            // Even a runtime with otherwise unchanged executable prefix but altered trailing byte is not approved.
            vm.etch(modules[i],bytes.concat(original,hex"00"));
            hashes[i]=modules[i].codehash;
            require(hashes[i]!=originalHash);
            vm.expectRevert(V4ModularGenesisLocal.Denied.selector);create();
            vm.etch(modules[i],original);hashes[i]=originalHash;
        }
        create();
    }
    function testFixedFactoryPinsMatchExactCompiledDeploymentsAndRejectInvalidIndex() public {
        V4ModularGenesisLocal a=create();
        for(uint256 i;i<4;++i)require(a.compiledFactoryHash(i)==hashes[i]&&a.factoryHashes(i)==hashes[i]);
        address other=address(new V4ModularStakeFactoryLocal());
        require(other!=modules[0]&&other.codehash==hashes[0]);
        modules[0]=other;
        V4ModularGenesisLocal b=create();
        require(b.factories(0)==other&&b.compiledFactoryHash(0)==hashes[0]);
        vm.expectRevert(V4ModularGenesisLocal.Denied.selector);b.compiledFactoryHash(4);
    }
}
