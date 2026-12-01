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
import {V4BurnAwareSafeLocal} from "../src/V4BurnAwareSafeLocal.sol";
import {V4CanonicalStakeRewardsLocal,V4CanonicalStakePrincipalLocal} from "../src/V4CanonicalStakingLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4BurnAwareModularBindingVerifierLocal} from "../src/V4BurnAwareModularBindingVerifierLocal.sol";
import {IV4DistributionControl,V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4BurnAwareModularGenesisLocal} from "../src/V4BurnAwareModularGenesisLocal.sol";
import {V4BurnAwareModularProvenanceLocal} from "../src/V4BurnAwareModularProvenanceLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4ModularBurnAwareLegacyFactoryLocal} from "../src/V4ModularBurnAwareLegacyFactoryLocal.sol";
interface VmBurnAwareSafe {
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
contract V4PrebindingGriefLocalTest {
    VmBurnAwareSafe constant vm=VmBurnAwareSafe(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant REVIEWER=address(0x100003);
    address constant A=address(0x100004);
    address constant B=address(0x100005);
    address constant TEAM=address(0x100007);
    address constant ADVISOR=address(0x100008);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4BurnAwareSafeLocal guard;V4BurnAwareModularGenesisLocal token;V4BurnAwareModularProvenanceLocal stage;
    V4VoteSourceLocal source;V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    V4BurnAwareLegacyReserveLocal.Terms terms;
    V4LegacyClaimLocal.Claim claimRow;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4BurnAwareSafeLocal(wallet,address(singleton),REVIEWER,source,address(new V4BurnAwareWitnessPolicyFactoryLocal()),witnessKeys(),witnessContext());
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        construct();
    }
    function construct() private {
        address[4] memory modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularBurnAwareLegacyFactoryLocal())];
        bytes32[4] memory hashes;
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address asset=vm.computeCreateAddress(predicted,1);
        IModularFactoryLocal.Config memory cfg=IModularFactoryLocal.Config(address(guard),MARKETING,TEAM,ADVISOR,
            [address(0),address(0),address(0)],legacyCommitment(asset));
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_BURN_AWARE_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,asset,cfg,address(guard).codehash,modules,hashes));
        stage=new V4BurnAwareModularProvenanceLocal(plan);
        require(address(stage)==predicted);
        token=V4BurnAwareModularGenesisLocal(stage.deploy(cfg,modules,hashes));
    }
    function legacyCommitment(address asset) private returns(bytes32){
        address r=vm.computeCreateAddress(asset,11);
        claimRow=V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,address(0x20001),100);
        bytes32 leaf=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,asset,bytes32(uint256(7)),uint64(100),claimRow))));
        terms=V4BurnAwareLegacyReserveLocal.Terms(leaf,bytes32(uint256(7)),bytes32(uint256(8)),100,START+8 days,START+20 days,100);
        return keccak256(abi.encode("CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",uint256(31337),r,asset,terms));
    }
    function binding() private view returns(V4BurnAwareSafeLocal.GenesisBinding memory){
        return V4BurnAwareSafeLocal.GenesisBinding(address(stage),stage.expectedPlan(),stage.record(),MARKETING,block.timestamp,block.timestamp+1 hours);
    }
    function sigs(bytes memory data,uint256 n) private returns(bytes memory out){return sigsTo(address(guard),data,n);}
    function sigsTo(address to,bytes memory data,uint256 n) private returns(bytes memory out){
        bytes32 h=wallet.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<n;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);out=abi.encodePacked(out,r,s,v);}
    }
    function exec(bytes memory data,bytes memory signatures) private returns(bool){
        return wallet.execTransaction(address(guard),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function quorum(bytes memory data) private {require(exec(data,sigs(data,3)));}
    function reject(bytes memory data,uint256 n) private {bytes memory signatures=sigs(data,n);vm.expectRevert();exec(data,signatures);}
    function witnessKeys() private returns(address[3] memory){
        return [vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
    }
    function witnessContext() private pure returns(bytes32[4] memory){
        return [bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))];
    }
    function assertUnbound() private view {
        require(!token.burnEnabled()&&token.totalBurned()==0&&address(guard.token())==address(0));
        require(address(guard.witnessPolicy().attestation())==address(0)&&wallet.nonce()==0);
    }
    function testBaselineMarketingTransferPreventsBindingUntilRestored() public {
        assertUnbound();
        vm.prank(MARKETING);require(token.transfer(PAYEE,1));
        V4BurnAwareSafeLocal.GenesisBinding memory x=binding();
        reject(abi.encodeCall(guard.bindGenesis,(x)),3);assertUnbound();
        vm.prank(PAYEE);require(token.transfer(MARKETING,1));
        quorum(abi.encodeCall(guard.bindGenesis,(x)));require(token.burnEnabled());
    }
    function testBaselineDonationToSealedPoolPreventsBinding() public {
        address reserve=token.reserves(4);
        vm.prank(MARKETING);require(token.transfer(PAYEE,1));
        vm.prank(PAYEE);require(token.transfer(reserve,1));
        reject(abi.encodeCall(guard.bindGenesis,(binding())),3);assertUnbound();
        require(token.balanceOf(reserve)==token.reserveAmount(4)+1);
        // Sealed reserve has no outward transfer/approval path.
        (bool ok,)=reserve.call(abi.encodeWithSignature("withdraw(uint256)",1));require(!ok);
        reject(abi.encodeCall(guard.bindGenesis,(binding())),3);assertUnbound();
    }
}
