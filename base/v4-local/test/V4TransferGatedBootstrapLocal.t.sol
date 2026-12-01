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
interface VmTransferGatedBootstrap {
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
contract V4TransferGatedBootstrapLocalTest {
    VmTransferGatedBootstrap constant vm=VmTransferGatedBootstrap(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant REVIEWER=address(0x100003);
    address constant A=address(0x100004);
    address constant B=address(0x100005);
    address constant TEAM=address(0x100007);
    address constant ADVISOR=address(0x100008);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4TransferGatedSafeLocal guard;V4TransferGatedModularGenesisLocal token;V4TransferGatedModularProvenanceLocal stage;
    V4VoteSourceLocal source;V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    V4BurnAwareLegacyReserveLocal.Terms terms;
    V4LegacyClaimLocal.Claim claimRow;
    address constant OTHER=address(0x200099);
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        address[3] memory witnesses=[vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
        bytes32[4] memory context=[bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))];
        guard=new V4TransferGatedSafeLocal(wallet,address(singleton),REVIEWER,source,address(new V4BurnAwareWitnessPolicyFactoryLocal()),witnesses,context);
    }
    function owners(bool intended) private returns(address[] memory o){
        o=new address[](5);
        if(intended){
            for(uint256 i;i<3;++i)o[i]=vm.addr(keys[i]);
            o[3]=address(0x104);o[4]=address(0x105);
        }else{
            for(uint256 i;i<5;++i)o[i]=address(uint160(0x210000+i));
        }
    }
    function initialize(address[] memory o,bool install) private {
        V4LocalGuardBootstrap b=new V4LocalGuardBootstrap();
        bytes memory data=install?abi.encodeCall(b.install,(address(guard))):bytes("");
        address target=install?address(b):address(0);
        wallet.setup(o,3,target,data,address(0),address(0),0,payable(address(0)));
    }
    function testBaselineUninitializedProxyAcceptsUnintendedFirstSetup() public {
        address[] memory intended=owners(true);address[] memory replacement=owners(false);
        vm.expectRevert();guard.validateConfig();
        // Use a direct call after prank so no constructor/getter consumes the prank.
        V4LocalGuardBootstrap b=new V4LocalGuardBootstrap();
        bytes memory data=abi.encodeCall(b.install,(address(guard)));
        vm.prank(OTHER);wallet.setup(replacement,3,address(b),data,address(0),address(0),0,payable(address(0)));
        guard.validateConfig();
        require(wallet.getThreshold()==3&&wallet.getOwners().length==5);
        for(uint256 i;i<5;++i)require(wallet.isOwner(replacement[i])&&!wallet.isOwner(intended[i]));
        vm.expectRevert();wallet.setup(intended,3,address(b),data,address(0),address(0),0,payable(address(0)));
        require(address(guard.token())==address(0));
    }
    function testBaselineSetupWithoutGuardStrandsIntendedBootstrap() public {
        address[] memory intended=owners(true);address[] memory replacement=owners(false);
        vm.prank(OTHER);wallet.setup(replacement,3,address(0),bytes(""),address(0),address(0),0,payable(address(0)));
        vm.expectRevert();guard.validateConfig();
        V4LocalGuardBootstrap b=new V4LocalGuardBootstrap();
        bytes memory data=abi.encodeCall(b.install,(address(guard)));
        vm.expectRevert();wallet.setup(intended,3,address(b),data,address(0),address(0),0,payable(address(0)));
        require(address(guard.token())==address(0));
    }
    function testBaselineIntendedSetupIsOneShotAndConfigured() public {
        address[] memory intended=owners(true);initialize(intended,true);guard.validateConfig();
        for(uint256 i;i<5;++i)require(wallet.isOwner(intended[i]));
        address[] memory replacement=owners(false);
        vm.expectRevert();wallet.setup(replacement,3,address(0),bytes(""),address(0),address(0),0,payable(address(0)));
        guard.validateConfig();
    }
}
