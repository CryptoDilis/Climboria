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
import {V4AtomicGenesisBindingLocal} from "../src/V4AtomicGenesisBindingLocal.sol";
import {V4StagedGenesisAdmissionLocal} from "../src/V4StagedGenesisAdmissionLocal.sol";
interface VmAtomicGenesisBinding {
    function snapshotState() external returns(uint256);
    function revertToState(uint256) external returns(bool);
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
contract V4AtomicGenesisBindingLocalTest {
    event log_named_uint(string key,uint256 val);
    VmAtomicGenesisBinding constant vm=VmAtomicGenesisBinding(address(uint160(uint256(keccak256("hevm cheat code")))));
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
    V4AtomicGenesisBindingLocal relayer;
    IModularFactoryLocal.Config cfg;
    address[4] modules;
    bytes32[4] hashes;
    address predictedAsset;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4TransferGatedSafeLocal(wallet,address(singleton),REVIEWER,source,address(new V4BurnAwareWitnessPolicyFactoryLocal()),witnessKeys(),witnessContext());
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        relayer=new V4AtomicGenesisBindingLocal();
        construct();
    }
    function construct() private {
        modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularBurnAwareLegacyFactoryLocal())];
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address asset=vm.computeCreateAddress(predicted,1);
        cfg=IModularFactoryLocal.Config(address(guard),MARKETING,TEAM,ADVISOR,
            [address(0),address(0),address(0)],legacyCommitment(asset));
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,asset,cfg,address(guard).codehash,modules,hashes));
        stage=new V4TransferGatedModularProvenanceLocal(plan);
        require(address(stage)==predicted);
        predictedAsset=asset;
    }
    function legacyCommitment(address asset) private returns(bytes32){
        address r=vm.computeCreateAddress(asset,11);
        claimRow=V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,address(0x20001),100);
        bytes32 leaf=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,asset,bytes32(uint256(7)),uint64(100),claimRow))));
        terms=V4BurnAwareLegacyReserveLocal.Terms(leaf,bytes32(uint256(7)),bytes32(uint256(8)),100,START+8 days,START+20 days,100);
        return keccak256(abi.encode("CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",uint256(31337),r,asset,terms));
    }
    function binding() private view returns(V4TransferGatedSafeLocal.GenesisBinding memory){
        return V4TransferGatedSafeLocal.GenesisBinding(address(stage),stage.expectedPlan(),stage.record(),MARKETING,block.timestamp,block.timestamp+1 hours);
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
    function assertEmpty() private view {
        require(predictedAsset.code.length==0&&address(stage.token())==address(0)&&stage.record()==0);
        require(address(guard.token())==address(0)&&address(guard.witnessPolicy().attestation())==address(0));
        require(wallet.nonce()==0);
    }
    function preview() private returns(V4TransferGatedSafeLocal.GenesisBinding memory x){
        uint256 snapshot=vm.snapshotState();
        require(stage.deploy(cfg,modules,hashes)==predictedAsset);
        x=binding();
        require(vm.revertToState(snapshot));
        assertEmpty();
    }
    function execute(V4TransferGatedSafeLocal.GenesisBinding memory x,bytes memory signatures) private {
        require(relayer.execute(x,cfg,modules,hashes,signatures)==predictedAsset);
    }
    function testAtomicConstructBindAndUnlock() public {
        V4TransferGatedSafeLocal.GenesisBinding memory x=preview();
        execute(x,sigs(abi.encodeCall(guard.bindGenesis,(x)),3));
        token=V4TransferGatedModularGenesisLocal(predictedAsset);
        require(token.burnEnabled()&&address(guard.token())==predictedAsset&&wallet.nonce()==1);
        require(token.totalSupply()==888888888000000&&token.totalBurned()==0);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        vm.prank(MARKETING);require(token.transfer(PAYEE,1));
        require(token.balanceOf(PAYEE)==1);
    }
    function testAtomicConstructionRollbackOnInvalidQuorum() public {
        V4TransferGatedSafeLocal.GenesisBinding memory x=preview();
        bytes memory wrong=sigs(abi.encodeCall(guard.bindGenesis,(x)),3);
        wrong[64]=bytes1(uint8(0));
        vm.expectRevert();relayer.execute(x,cfg,modules,hashes,wrong);
        assertEmpty();
        execute(x,sigs(abi.encodeCall(guard.bindGenesis,(x)),3));
        require(address(guard.token())==predictedAsset);
    }
    function testAtomicConstructionRollbackOnTimestampDrift() public {
        V4TransferGatedSafeLocal.GenesisBinding memory x=preview();
        bytes memory signed=sigs(abi.encodeCall(guard.bindGenesis,(x)),3);
        vm.warp(START+1);
        vm.expectRevert();relayer.execute(x,cfg,modules,hashes,signed);
        assertEmpty();
        x=preview();execute(x,sigs(abi.encodeCall(guard.bindGenesis,(x)),3));
        require(address(guard.token())==predictedAsset);
    }
    function testPreconstructedStageRequiresSeparateBinding() public {
        V4TransferGatedSafeLocal.GenesisBinding memory x=preview();
        bytes memory signed=sigs(abi.encodeCall(guard.bindGenesis,(x)),3);
        stage.deploy(cfg,modules,hashes);
        vm.expectRevert();relayer.execute(x,cfg,modules,hashes,signed);
        token=V4TransferGatedModularGenesisLocal(predictedAsset);
        require(!token.burnEnabled()&&wallet.nonce()==0);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,1);
        require(exec(abi.encodeCall(guard.bindGenesis,(x)),signed));
        require(token.burnEnabled()&&wallet.nonce()==1);
    }
    // Measure call-frame gas deltas, excluding the preview, signing, test setup
    // and subsequent assertions. These are not top-level transaction receipts.
    function testMeasureAtomicGenesisCallGas() public {
        V4TransferGatedSafeLocal.GenesisBinding memory x=preview();
        bytes memory signed=sigs(abi.encodeCall(guard.bindGenesis,(x)),3);
        uint256 beforeGas=gasleft();
        address asset=relayer.execute(x,cfg,modules,hashes,signed);
        uint256 used=beforeGas-gasleft();
        require(asset==predictedAsset&&address(guard.token())==asset&&wallet.nonce()==1);
        require(V4TransferGatedModularGenesisLocal(asset).burnEnabled()&&used>0);
        emit log_named_uint("V4_ATOMIC_GENESIS_CALL_GAS",used);
    }
    function testMeasureStagedGenesisAndBindingCallGas() public {
        uint256 beforeGas=gasleft();
        address asset=stage.deploy(cfg,modules,hashes);
        uint256 constructionGas=beforeGas-gasleft();
        require(asset==predictedAsset&&constructionGas>0);
        token=V4TransferGatedModularGenesisLocal(asset);
        require(!token.burnEnabled()&&wallet.nonce()==0);
        V4TransferGatedSafeLocal.GenesisBinding memory x=binding();
        bytes memory data=abi.encodeCall(guard.bindGenesis,(x));
        bytes memory signed=sigs(data,3);
        beforeGas=gasleft();
        bool ok=exec(data,signed);
        uint256 bindingGas=beforeGas-gasleft();
        require(ok&&token.burnEnabled()&&wallet.nonce()==1&&bindingGas>0);
        emit log_named_uint("V4_STAGED_CONSTRUCTION_CALL_GAS",constructionGas);
        emit log_named_uint("V4_STAGED_BINDING_CALL_GAS",bindingGas);
    }
    function testStagedBindingAfterRecordObservationAndExpiredAuthorization() public {
        require(stage.deploy(cfg,modules,hashes)==predictedAsset);
        token=V4TransferGatedModularGenesisLocal(predictedAsset);
        V4TransferGatedSafeLocal.GenesisBinding memory old=binding();
        bytes memory oldData=abi.encodeCall(guard.bindGenesis,(old));
        bytes memory oldSignatures=sigs(oldData,3);
        uint256 start=V4BoundVestingLocal(token.reserves(7)).start();
        require(start==START);
        vm.warp(START+2 days);
        vm.expectRevert();wallet.execTransaction(address(guard),0,oldData,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),oldSignatures);
        require(!token.burnEnabled()&&wallet.nonce()==0&&address(guard.token())==address(0));
        vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,1);
        vm.prank(MARKETING);token.approve(PAYEE,1);
        vm.prank(PAYEE);vm.expectRevert();token.transferFrom(MARKETING,PAYEE,1);
        require(token.allowance(MARKETING,PAYEE)==1);
        V4TransferGatedSafeLocal.GenesisBinding memory fresh=binding();
        require(fresh.record==old.record&&fresh.plan==old.plan&&fresh.from!=old.from);
        quorum(abi.encodeCall(guard.bindGenesis,(fresh)));
        require(token.burnEnabled()&&wallet.nonce()==1&&V4BoundVestingLocal(token.reserves(7)).start()==start);
        require(token.totalSupply()==888888888000000&&token.totalBurned()==0);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        vm.prank(PAYEE);require(token.transferFrom(MARKETING,PAYEE,1));
        require(token.balanceOf(PAYEE)==1);
    }
    function observed() private view returns(V4StagedGenesisAdmissionLocal.Expected memory x){
        x.controller=address(guard);x.controllerHash=address(guard).codehash;
        x.wallet=address(wallet);x.ownersHash=keccak256(abi.encode(wallet.getOwners()));
        x.nonce=wallet.nonce();x.epoch=guard.epoch();
        x.stage=address(stage);x.plan=stage.expectedPlan();x.record=stage.record();
        x.asset=predictedAsset;x.assetHash=predictedAsset.codehash;x.manifest=token.manifest();
        x.marketing=MARKETING;x.team=TEAM;x.advisor=ADVISOR;x.legacyCommitment=cfg.legacyCommitment;
        x.calendar=START;
    }
    function staged() private returns(V4StagedGenesisAdmissionLocal a){
        require(stage.deploy(cfg,modules,hashes)==predictedAsset);
        token=V4TransferGatedModularGenesisLocal(predictedAsset);
        a=new V4StagedGenesisAdmissionLocal();
    }
    function testStagedAdmissionExactObservedStateAndDelayedBinding() public {
        V4StagedGenesisAdmissionLocal a=staged();
        V4StagedGenesisAdmissionLocal.Expected memory x=observed();
        bytes32 h=a.inspect(x);require(h!=0);
        vm.warp(START+2 days);
        require(a.inspect(x)==h);
        require(!token.burnEnabled()&&wallet.nonce()==0);
        quorum(abi.encodeCall(guard.bindGenesis,(binding())));
        require(token.burnEnabled()&&wallet.nonce()==1);
        vm.expectRevert();a.inspect(x);
    }
    function testStagedAdmissionRejectsWrongRecordAndCalendar() public {
        V4StagedGenesisAdmissionLocal a=staged();
        V4StagedGenesisAdmissionLocal.Expected memory x=observed();
        x.record=bytes32(uint256(1));vm.expectRevert();a.inspect(x);
        x=observed();x.plan=bytes32(uint256(1));vm.expectRevert();a.inspect(x);
        vm.warp(START+2 days);
        x=observed();x.calendar=START+1;vm.expectRevert();a.inspect(x);
        x=observed();x.manifest=bytes32(uint256(1));vm.expectRevert();a.inspect(x);
        require(a.inspect(observed())!=0&&!token.burnEnabled());
    }
    function testStagedAdmissionRejectsChangedBeneficiariesAndLegacyTerms() public {
        V4StagedGenesisAdmissionLocal a=staged();
        V4StagedGenesisAdmissionLocal.Expected memory x=observed();
        x.team=PAYEE;vm.expectRevert();a.inspect(x);
        x=observed();x.advisor=PAYEE;vm.expectRevert();a.inspect(x);
        x=observed();x.marketing=PAYEE;vm.expectRevert();a.inspect(x);
        x=observed();x.legacyCommitment=bytes32(uint256(1));vm.expectRevert();a.inspect(x);
        require(a.inspect(observed())!=0&&!token.burnEnabled());
    }
    function testStagedAdmissionRejectsStaleNonceEpochAndOwnerHash() public {
        V4StagedGenesisAdmissionLocal a=staged();
        V4StagedGenesisAdmissionLocal.Expected memory x=observed();
        x.epoch+=1;vm.expectRevert();a.inspect(x);
        x=observed();x.ownersHash=bytes32(uint256(1));vm.expectRevert();a.inspect(x);
        x=observed();
        quorum(abi.encodeCall(guard.invalidateAuthorization,(guard.epoch(),wallet.nonce())));
        require(wallet.nonce()==1&&!token.burnEnabled());
        vm.expectRevert();a.inspect(x);
        require(a.inspect(observed())!=0);
    }
    function testStagedAdmissionRejectsCodeMutationAndPublicChains() public {
        V4StagedGenesisAdmissionLocal a=staged();
        V4StagedGenesisAdmissionLocal.Expected memory x=observed();
        address reserve=token.reserves(4);
        bytes memory original=reserve.code;
        vm.etch(reserve,hex"60006000f3");vm.expectRevert();a.inspect(x);
        vm.etch(reserve,original);
        vm.chainId(8453);vm.expectRevert();a.inspect(x);
        vm.chainId(84532);vm.expectRevert();a.inspect(x);
        vm.chainId(31337);require(a.inspect(x)!=0&&!token.burnEnabled());
    }
}
