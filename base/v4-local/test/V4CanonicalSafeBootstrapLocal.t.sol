// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4BurnAwareWitnessPolicyFactoryLocal} from "../src/V4BurnAwareWitnessPolicyFactoryLocal.sol";
import {V4BurnAwareWitnessPolicyLocal} from "../src/V4BurnAwareWitnessPolicyLocal.sol";
import {V4BurnAwareWitnessAttestationLocal} from "../src/V4BurnAwareWitnessAttestationLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "../src/V4BurnAwareLegacyReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4TransferGatedSafeLocal} from "../src/V4TransferGatedSafeLocal.sol";
import {V4CanonicalStakeRewardsLocal,V4CanonicalStakePrincipalLocal} from "../src/V4CanonicalStakingLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4TransferGatedModularBindingVerifierLocal} from "../src/V4TransferGatedModularBindingVerifierLocal.sol";
import {IV4DistributionControl,V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "../src/V4TransferGatedModularGenesisLocal.sol";
import {V4TransferGatedModularProvenanceLocal} from "../src/V4TransferGatedModularProvenanceLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4ModularBurnAwareLegacyFactoryLocal} from "../src/V4ModularBurnAwareLegacyFactoryLocal.sol";
interface VmCanonicalSafeBootstrap {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
}
import {V4CanonicalSafeBootstrapLocal} from "../src/V4CanonicalSafeBootstrapLocal.sol";

contract V4CanonicalSafeBootstrapLocalTest {
    VmCanonicalSafeBootstrap constant vm=VmCanonicalSafeBootstrap(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant REVIEWER=address(0x100003);
    address constant TEAM=address(0x100007);
    address constant ADVISOR=address(0x100008);
    uint256[3] keys=[uint256(0x12345),0x23456,0x34567];
    Safe singleton;Safe wallet;V4TransferGatedSafeLocal guard;
    V4VoteSourceLocal source;V4BurnAwareWitnessPolicyFactoryLocal witnessFactory;
    V4CanonicalSafeBootstrapLocal factory;
    address[5] intended;
    bytes initcode;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        for(uint256 i;i<3;++i)intended[i]=vm.addr(keys[i]);
        intended[3]=address(0x100104);intended[4]=address(0x100105);
        address[] memory voters=new address[](2);voters[0]=address(0x100004);voters[1]=address(0x100005);
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        singleton=new Safe();witnessFactory=new V4BurnAwareWitnessPolicyFactoryLocal();
        makeFactory(0);
    }
    function makeFactory(uint256 mode) private {
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address w=vm.computeCreateAddress(predicted,1);
        address g=vm.computeCreateAddress(predicted,2);
        address[3] memory witnesses=[vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
        bytes32[4] memory context=[bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))];
        initcode=abi.encodePacked(type(V4TransferGatedSafeLocal).creationCode,
            abi.encode(mode==2?address(0x200099):w,address(singleton),REVIEWER,source,address(witnessFactory),witnesses,context));
        if(mode==1)initcode=hex"60006000fd";
        if(mode==3)initcode[0]=bytes1(uint8(initcode[0])^1);
        if(mode==4)initcode=abi.encodePacked(initcode,bytes32(0));
        if(mode==5)context[0]=0;
        if(mode==5)initcode=abi.encodePacked(type(V4TransferGatedSafeLocal).creationCode,
            abi.encode(w,address(singleton),REVIEWER,source,address(witnessFactory),witnesses,context));
        bytes32 p=keccak256(abi.encode("CLIMB_V4_LOCAL_CANONICAL_SAFE_BOOTSTRAP_V1",uint256(31337),predicted,
            w,g,address(singleton),address(singleton).codehash,intended,keccak256(initcode)));
        factory=new V4CanonicalSafeBootstrapLocal(p);
        require(address(factory)==predicted&&factory.expectedWallet()==w&&factory.expectedGuard()==g);
    }
    function bootstrap() private {
        (address w,address g)=factory.deploy(address(singleton),address(singleton).codehash,intended,initcode);
        wallet=Safe(payable(w));guard=V4TransferGatedSafeLocal(g);
        require(w==factory.expectedWallet()&&g==factory.expectedGuard()&&factory.record()!=0);
        guard.validateConfig();
        require(wallet.nonce()==0&&wallet.getThreshold()==3);
        address[] memory actual=wallet.getOwners();
        for(uint256 i;i<5;++i)require(actual[i]==intended[i]);
    }
    function assertAbsent() private view {
        require(factory.wallet()==address(0)&&factory.guard()==address(0)&&factory.record()==0);
        require(factory.expectedWallet().code.length==0&&factory.expectedGuard().code.length==0);
    }
    function testCanonicalBootstrapRejectsChangedOwnersAndInitcode() public {
        assertAbsent();
        address[5] memory other=intended;other[4]=address(0x200099);
        bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,other,initcode);
        vm.expectRevert();factory.deploy(address(singleton),h,intended,hex"60006000f3");
        assertAbsent();bootstrap();
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
    }
    function testCanonicalBootstrapRollbackOnGuardConstructorFailure() public {
        makeFactory(5);assertAbsent();bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
        assertAbsent();
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
        assertAbsent();
    }
    function testCanonicalBootstrapPermissionlessExactPlanAndNoSecondSetup() public {
        bytes32 h=address(singleton).codehash;address[5] memory o=intended;bytes memory code=initcode;
        vm.prank(address(0x200099));(address w,address g)=factory.deploy(address(singleton),h,o,code);
        wallet=Safe(payable(w));guard=V4TransferGatedSafeLocal(g);guard.validateConfig();
        address[] memory actual=wallet.getOwners();for(uint256 i;i<5;++i)require(actual[i]==intended[i]);
        actual[0]=address(0x200099);
        vm.expectRevert();wallet.setup(actual,3,address(0),bytes(""),address(0),address(0),0,payable(address(0)));
        require(factory.record()!=0&&wallet.nonce()==0&&!wallet.isOwner(address(0x200099)));
    }
    function testCanonicalBootstrapRejectsPublicChain() public {
        bytes32 h=address(singleton).codehash;
        vm.chainId(84532);vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
        vm.chainId(8453);vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
        vm.chainId(31337);assertAbsent();bootstrap();
    }
    function testCanonicalBootstrapRejectsSingletonHashSubstitution() public {
        bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),bytes32(uint256(1)),intended,initcode);
        Safe alternate=new Safe();
        vm.expectRevert();factory.deploy(address(alternate),h,intended,initcode);
        assertAbsent();bootstrap();
    }
    function testCanonicalBootstrapRejectsDuplicateCommittedOwners() public {
        intended[4]=intended[3];makeFactory(false);
        bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
        assertAbsent();
    }
    function testCanonicalBootstrapRejectsOwnerCodeMutation() public {
        address owner=intended[4];vm.etch(owner,hex"60006000f3");
        bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);
        assertAbsent();vm.etch(owner,hex"");bootstrap();
    }
    function testCanonicalBootstrapRejectsCommittedNoncanonicalPrefixAndLength() public {
        bytes32 h=address(singleton).codehash;
        makeFactory(1);vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
        makeFactory(3);vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
        makeFactory(4);vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
    }
    function testCanonicalBootstrapRejectsCommittedWrongWallet() public {
        makeFactory(2);bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
    }
    function testCanonicalBootstrapRejectsConflictingOwners() public {
        bytes32 h=address(singleton).codehash;
        intended[4]=REVIEWER;makeFactory(0);
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
        intended[4]=vm.addr(0x45678);makeFactory(0);
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
        intended[4]=address(0x100004);makeFactory(0);
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode);assertAbsent();
    }
}
