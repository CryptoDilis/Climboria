// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4LegacyWitnessPolicyFactoryLocal} from "../src/V4LegacyWitnessPolicyFactoryLocal.sol";
import {V4LegacyWitnessPolicyLocal} from "../src/V4LegacyWitnessPolicyLocal.sol";
import {V4LegacyWitnessAttestationLocal} from "../src/V4LegacyWitnessAttestationLocal.sol";
import {V4LegacyGovernedReserveLocal} from "../src/V4LegacyGovernedReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4GovernedModularSafeLocal} from "../src/V4GovernedModularSafeLocal.sol";
import {V4CanonicalStakeRewardsLocal,V4CanonicalStakePrincipalLocal} from "../src/V4CanonicalStakingLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4GovernedModularBindingVerifierLocal} from "../src/V4GovernedModularBindingVerifierLocal.sol";
import {IV4DistributionControl,V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4GovernedModularGenesisLocal} from "../src/V4GovernedModularGenesisLocal.sol";
import {V4GovernedModularProvenanceLocal} from "../src/V4GovernedModularProvenanceLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4ModularGovernedLegacyFactoryLocal} from "../src/V4ModularGovernedLegacyFactoryLocal.sol";
interface VmGovernedModularSafe {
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
contract V4GovernedModularSafeLocalTest {
    VmGovernedModularSafe constant vm=VmGovernedModularSafe(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant REVIEWER=address(0x100003);
    address constant A=address(0x100004);
    address constant B=address(0x100005);
    address constant TEAM=address(0x100007);
    address constant ADVISOR=address(0x100008);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4GovernedModularSafeLocal guard;V4GovernedModularGenesisLocal token;V4GovernedModularProvenanceLocal stage;
    V4VoteSourceLocal source;V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    V4LegacyGovernedReserveLocal.Terms terms;
    V4LegacyClaimLocal.Claim claimRow;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4GovernedModularSafeLocal(wallet,address(singleton),REVIEWER,source);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        construct();
        V4GovernedModularSafeLocal.GenesisBinding memory x=binding();
        reject(abi.encodeCall(guard.bindGenesis,(x)),2);
        x.plan=bytes32(uint256(1));reject(abi.encodeCall(guard.bindGenesis,(x)),3);x=binding();
        x.record=bytes32(uint256(1));reject(abi.encodeCall(guard.bindGenesis,(x)),3);x=binding();
        x.stage=address(token);reject(abi.encodeCall(guard.bindGenesis,(x)),3);x=binding();
        address verifier=address(guard.stageVerifier());bytes memory original=verifier.code;
        vm.etch(verifier,hex"60006000f3");reject(abi.encodeCall(guard.bindGenesis,(x)),3);vm.etch(verifier,original);
        quorum(abi.encodeCall(guard.bindGenesis,(x)));
        milestone=V4GovernancePaymentLocal(guard.vault(5)).milestone();
        dao=V4GovernancePaymentLocal(guard.vault(6)).dao();
    }
    function construct() private {
        address[4] memory modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularGovernedLegacyFactoryLocal())];
        bytes32[4] memory hashes;
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address asset=vm.computeCreateAddress(predicted,1);
        IModularFactoryLocal.Config memory cfg=IModularFactoryLocal.Config(address(guard),MARKETING,TEAM,ADVISOR,
            [address(0),address(0),address(0)],legacyCommitment(asset));
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_GOVERNED_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,asset,cfg,address(guard).codehash,modules,hashes));
        stage=new V4GovernedModularProvenanceLocal(plan);
        require(address(stage)==predicted);
        token=V4GovernedModularGenesisLocal(stage.deploy(cfg,modules,hashes));
    }
    function legacyCommitment(address asset) private returns(bytes32){
        address r=vm.computeCreateAddress(asset,11);
        claimRow=V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,address(0x20001),100);
        bytes32 leaf=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,asset,bytes32(uint256(7)),uint64(100),claimRow))));
        terms=V4LegacyGovernedReserveLocal.Terms(leaf,bytes32(uint256(7)),bytes32(uint256(8)),100,START+8 days,START+20 days,100);
        return keccak256(abi.encode("CLIMB_V4_SYNTHETIC_GOVERNED_RESERVE_V1",uint256(31337),r,asset,terms));
    }
    function binding() private view returns(V4GovernedModularSafeLocal.GenesisBinding memory){
        return V4GovernedModularSafeLocal.GenesisBinding(address(stage),stage.expectedPlan(),stage.record(),MARKETING,block.timestamp,block.timestamp+1 hours);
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
    function mreq(uint256 n) private pure returns(V4MilestoneLocal.Request memory){
        return V4MilestoneLocal.Request(bytes32(n+100),bytes32(n),PAYEE,10,1,0,START+10 days,bytes32(n+200));
    }
    function dreq(uint256 n) private pure returns(V4DaoAuthorizationLocal.Request memory){
        return V4DaoAuthorizationLocal.Request(PAYEE,20,bytes32(n),1,0,START+10 days,bytes32(n+300));
    }
    function approve(V4MilestoneLocal.Request memory x) private {vm.prank(REVIEWER);milestone.approve(x);}
    function vote(V4DaoAuthorizationLocal.Request memory x) private {
        bytes32 id=dao.digest(x);vm.prank(A);source.propose(id);vm.prank(A);source.vote(id,true);vm.prank(B);source.vote(id,true);
    }
    function sched(uint256 p,bytes32 id) private view returns(bytes memory){
        return abi.encodeCall(guard.schedule,(p,id,1,block.timestamp,block.timestamp+1 hours));
    }
    function md(V4MilestoneLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.payMilestone,(x,block.timestamp,block.timestamp+1 hours));
    }
    function dd(V4DaoAuthorizationLocal.Request memory x) private view returns(bytes memory){
        return abi.encodeCall(guard.payDao,(x,block.timestamp,block.timestamp+1 hours));
    }
    function testTwoSeparateQuorumsAndDelay() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);vm.warp(START+2 days);
        reject(md(x),3);reject(sched(5,milestone.digest(x)),2);quorum(sched(5,milestone.digest(x)));
        vm.warp(START+4 days-1);reject(md(x),3);
        vm.warp(START+4 days);reject(md(x),2);quorum(md(x));
        require(token.balanceOf(PAYEE)==10);reject(md(x),3);
    }
    function testDaoVoteAndSecondQuorum() public {
        V4DaoAuthorizationLocal.Request memory x=dreq(1);
        quorum(sched(6,dao.digest(x)));vm.warp(START+2 days);reject(dd(x),3);
        vote(x);vm.warp(START+5 days);reject(dd(x),2);quorum(dd(x));
        require(token.balanceOf(PAYEE)==20&&dao.spent()==20);
    }

    function testModularBindingExactAndNoRebind() public {
        require(guard.genesisStage()==address(stage)&&guard.genesisManifest()==stage.record()&&address(guard.token())==address(token));
        require(guard.registry().memberCount()==5&&guard.vault(10)==address(0));
        for(uint256 i;i<11;++i)require(guard.reserveAddress(i)==token.reserves(i)&&guard.reserveHash(i)==token.reserves(i).codehash);
        reject(abi.encodeCall(guard.bindGenesis,(binding())),3);
        require(!V4LegacyGovernedReserveLocal(token.reserves(10)).active());
    }
    function testLegacyReserveCannotEnterOrdinarySafePayment() public {
        address r=token.reserves(10);
        reject(sched(10,bytes32(uint256(1))),3);
        reject(abi.encodeCall(guard.cancel,(10,bytes32(uint256(1)),1,START,START+1 hours)),3);
        reject(abi.encodeCall(guard.proposeDistribution,(10,PAYEE,1,bytes32(uint256(2)),0,bytes32(uint256(3)),0,1,START,START+1 hours)),3);
        bytes memory data=abi.encodeCall(V4LegacyGovernedReserveLocal.activate,(terms));
        bytes memory signatures=sigsTo(r,data,3);vm.expectRevert();
        wallet.execTransaction(r,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
        vm.prank(address(0x20004));vm.expectRevert();V4LegacyGovernedReserveLocal(r).activate(terms);
        require(token.balanceOf(r)==8888888880000&&!V4LegacyGovernedReserveLocal(r).active());
    }
    function testModularSiblingPaymentWithLegacyCodePin() public {
        V4MilestoneLocal.Request memory x=mreq(7);approve(x);quorum(sched(5,milestone.digest(x)));
        address r=token.reserves(10);bytes memory original=r.code;
        vm.warp(START+3 days);vm.etch(r,hex"60006000f3");reject(md(x),3);vm.etch(r,original);
        quorum(md(x));require(token.balanceOf(PAYEE)==10&&token.balanceOf(r)==8888888880000&&token.totalSupply()==888888888000000);
    }

    function testCancellationTerminalAndRebindDenied() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);bytes32 id=milestone.digest(x);
        quorum(sched(5,id));quorum(abi.encodeCall(guard.cancel,(5,id,1,START,START+1 hours)));
        reject(sched(5,id),3);vm.warp(START+3 days);reject(md(x),3);
        reject(abi.encodeCall(guard.bindGenesis,(binding())),3);
        require(milestone.spent()==0);
    }

    function testSharedEvidenceWithActualSafeDistribution() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);quorum(sched(5,milestone.digest(x)));
        bytes32 salt=bytes32(uint256(999));
        quorum(abi.encodeCall(guard.proposeDistribution,(1,PAYEE,5,x.evidence,0,salt,0,1,START,START+1 hours)));
        address v=guard.vault(1);
        bytes32 id=keccak256(abi.encode(block.chainid,v,address(token),uint256(1),PAYEE,uint256(5),x.evidence,uint256(0),salt,uint256(0)));
        vm.warp(START+3 days);V4DistributionLocal(v).execute(id);reject(md(x),3);
        require(token.balanceOf(PAYEE)==5&&milestone.spent()==0);
    }

    function testPaymentFailureRestoresScheduleAndEvidence() public {
        V4DaoAuthorizationLocal.Request memory x=dreq(1);vote(x);bytes32 id=dao.digest(x);quorum(sched(6,id));
        address v=guard.vault(6);uint256 balance=token.balanceOf(v);
        vm.prank(v);require(token.transfer(address(this),balance));
        vm.warp(START+3 days);reject(dd(x),3);
        (,,uint8 state)=guard.schedules(keccak256(abi.encode(uint256(6),id)));
        (address paid,)=guard.registry().consumed(x.evidence);
        require(state==1&&paid==address(0)&&dao.spent()==0);
        require(token.transfer(v,balance));quorum(dd(x));require(token.balanceOf(PAYEE)==20);
    }

    function testIntegratedVestingCliffAndFullConservation() public {
        V4BoundVestingLocal t=V4BoundVestingLocal(token.reserves(7));
        V4BoundVestingLocal a=V4BoundVestingLocal(token.reserves(9));
        require(guard.teamBeneficiary()==TEAM&&guard.advisorBeneficiary()==ADVISOR);
        require(t.start()==START&&a.start()==START&&t.allocation()==token.reserveAmount(7)&&a.allocation()==token.reserveAmount(9));
        vm.warp(START+360 days);vm.expectRevert();t.release();vm.expectRevert();a.release();
        vm.warp(START+900 days);vm.prank(PAYEE);t.release();a.release();
        require(token.balanceOf(TEAM)==t.allocation()/2&&token.balanceOf(ADVISOR)==a.allocation()/2&&token.balanceOf(PAYEE)==0);
        vm.warp(START+1440 days);t.release();a.release();
        require(token.balanceOf(TEAM)==t.allocation()&&token.balanceOf(ADVISOR)==a.allocation());
        require(token.balanceOf(address(t))==0&&token.balanceOf(address(a))==0&&token.totalSupply()==888888888000000);
        vm.expectRevert();t.release();
    }

    function testVestingBeneficiariesExcludedFromExpenseAndRotation() public {
        require(!guard.recipientAllowed(TEAM)&&!guard.recipientAllowed(ADVISOR));
        address[] memory owners=wallet.getOwners();
        reject(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],TEAM,START,START+1 hours),3);
        reject(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],ADVISOR,START,START+1 hours),3);
    }

    function stakeFixture() private returns(V4CanonicalStakeRewardsLocal r,V4CanonicalStakePrincipalLocal p){
        r=V4CanonicalStakeRewardsLocal(token.reserves(0));p=r.principal();
        require(token.balanceOf(address(r))==r.ALLOCATION()&&p.start()==START&&address(p.token())==address(token));
        vm.prank(MARKETING);require(token.transfer(PAYEE,100));
        vm.prank(PAYEE);token.approve(address(p),100);
        vm.prank(PAYEE);p.stake(0,100);
        vm.warp(START+30 days);
    }

    function stakingAuth(uint256 budget) private view returns(bytes memory){
        return abi.encodeCall(guard.authorizeStaking,(0,budget,100,guard.epoch(),block.timestamp,block.timestamp+1 hours));
    }

    function testCanonicalStakingTwoQuorumsAndSeparatePrincipal() public {
        (V4CanonicalStakeRewardsLocal r,V4CanonicalStakePrincipalLocal p)=stakeFixture();
        bytes32 id=r.digest(0,1000,100,1);
        reject(sched(0,id),3);vm.prank(REVIEWER);r.approve(0,1000,100,1);
        reject(sched(0,id),2);quorum(sched(0,id));reject(stakingAuth(1000),3);
        vm.prank(PAYEE);p.withdraw(0);require(p.totalLiability()==0&&token.balanceOf(PAYEE)==100);
        vm.warp(START+32 days);reject(stakingAuth(1000),2);quorum(stakingAuth(1000));
        vm.prank(PAYEE);r.claim(0);
        require(r.paid()==1000&&token.balanceOf(PAYEE)==1100&&token.balanceOf(address(r))==r.ALLOCATION()-1000);
        require(token.totalSupply()==888888888000000&&guard.registry().memberCount()==5);
    }

    function testFixedProvenancePinRejectsChangedRuntimeAtBothBoundaries() public {
        V4GovernedModularBindingVerifierLocal verifier=guard.stageVerifier();
        address a=address(stage);
        bytes32 plan=stage.expectedPlan();bytes32 record=stage.record();
        bytes memory original=a.code;
        require(verifier.PROVENANCE_RUNTIME_HASH()==a.codehash);
        require(verifier.PROVENANCE_RUNTIME_HASH()==keccak256(type(V4GovernedModularProvenanceLocal).runtimeCode));
        (address asset,bytes32 h)=verifier.verify(a,plan,record,address(guard),MARKETING);
        require(asset==address(token)&&h==asset.codehash);
        vm.etch(a,bytes.concat(original,hex"00"));
        vm.expectRevert();verifier.verify(a,plan,record,address(guard),MARKETING);
        vm.expectRevert();verifier.verifyReserve(a,asset,address(guard),10);
        vm.etch(a,original);
        verifier.verify(a,plan,record,address(guard),MARKETING);
        (address r,bytes32 rh)=verifier.verifyReserve(a,asset,address(guard),10);
        require(r==token.reserves(10)&&rh==r.codehash);
    }

    function legacyData(bool execute) private view returns(bytes memory){
        return abi.encodeCall(guard.legacyAction,(terms,guard.epoch(),block.timestamp,block.timestamp+1 hours,execute));
    }
    function testIntegratedLegacyTwoQuorumsAndSiblingPayment() public {
        V4LegacyGovernedReserveLocal r=V4LegacyGovernedReserveLocal(token.reserves(10));
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);quorum(sched(5,milestone.digest(x)));
        reject(legacyData(true),3);reject(legacyData(false),2);quorum(legacyData(false));
        vm.warp(START+2 days-1);reject(legacyData(true),3);
        vm.warp(START+2 days);reject(legacyData(true),2);quorum(legacyData(true));
        reject(legacyData(true),3);quorum(md(x));
        bytes32[] memory proof=new bytes32[](0);
        vm.expectRevert();r.claim(claimRow,proof);vm.warp(START+8 days);
        r.claim(claimRow,proof);vm.expectRevert();r.claim(claimRow,proof);
        require(r.paid()==100&&token.balanceOf(claimRow.destination)==100&&token.balanceOf(address(r))==8888888880000-100);
        require(token.balanceOf(PAYEE)==10&&token.totalSupply()==888888888000000&&guard.registry().memberCount()==5);
    }
    function testIntegratedLegacyWrongTermsAndTerminalCancellation() public {
        V4LegacyGovernedReserveLocal.Terms memory bad=terms;bad.sealId=bytes32(uint256(99));
        reject(abi.encodeCall(guard.legacyAction,(bad,1,START,START+1 hours,false)),3);
        quorum(legacyData(false));vm.warp(START+2 days);
        reject(abi.encodeCall(guard.legacyAction,(bad,1,block.timestamp,block.timestamp+1 hours,true)),3);
        quorum(abi.encodeCall(guard.cancelLegacy,(1,block.timestamp,block.timestamp+1 hours)));
        reject(legacyData(true),3);reject(legacyData(false),3);
        (,,uint8 state)=guard.legacySchedule();require(state==2&&!V4LegacyGovernedReserveLocal(token.reserves(10)).active());
    }
    function testIntegratedLegacyRotationInvalidatesOldSchedule() public {
        quorum(legacyData(false));address[] memory owners=wallet.getOwners();address replacement=address(0x20007);
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],replacement,START,START+1 hours));
        vm.warp(START+2 days);reject(legacyData(true),3);
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        require(wallet.execTransaction(address(wallet),0,swap,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigsTo(address(wallet),swap,3)));
        require(guard.epoch()==2);reject(legacyData(true),3);
        quorum(legacyData(false));vm.warp(START+4 days);quorum(legacyData(true));
        require(V4LegacyGovernedReserveLocal(token.reserves(10)).active());
    }
    function testIntegratedLegacySiblingFaultAndExpiry() public {
        quorum(legacyData(false));vm.warp(START+2 days);
        address sibling=token.reserves(7);bytes memory code=sibling.code;
        vm.etch(sibling,hex"60006000f3");reject(legacyData(true),3);vm.etch(sibling,code);
        vm.warp(START+9 days);reject(legacyData(true),3);reject(legacyData(false),3);
        require(!V4LegacyGovernedReserveLocal(token.reserves(10)).active());
    }

    function testRegistryConstructorUsesExactFiveMembersAndNoExternalAuthority() public {
        V4SharedEvidenceLocal registry=guard.registry();
        require(registry.token()==address(token)&&registry.tokenHash()==address(token).codehash);
        require(registry.memberCount()==5&&address(registry).codehash==guard.registryHash());
        for(uint256 i;i<11;++i){
            address a=token.reserves(i);
            bool allowed=i==1||i==2||i==5||i==6||i==8;
            require(registry.memberHash(a)==(allowed?a.codehash:bytes32(0)));
        }
        V4GovernedModularBindingVerifierLocal verifier=guard.stageVerifier();
        vm.expectRevert();verifier.createRegistry(address(stage),address(token));
        address legacy=token.reserves(10);
        vm.prank(legacy);vm.expectRevert();registry.consume(bytes32(uint256(1)),bytes32(uint256(2)));
        vm.expectRevert();registry.consume(bytes32(uint256(1)),bytes32(uint256(2)));
        (address used,)=registry.consumed(bytes32(uint256(1)));require(used==address(0));
    }
    function testRegistryFactoryRejectsWrongAssetAndMutatedMember() public {
        V4GovernedModularBindingVerifierLocal verifier=guard.stageVerifier();
        address asset=address(token);
        vm.prank(address(guard));vm.expectRevert();verifier.createRegistry(address(stage),address(stage));
        address a=token.reserves(8);bytes memory original=a.code;
        vm.etch(a,hex"60006000f3");
        vm.prank(address(guard));vm.expectRevert();verifier.createRegistry(address(stage),asset);
        vm.etch(a,original);
        // No external Safe route to call even this exact helper.
        bytes memory data=abi.encodeCall(verifier.createRegistry,(address(stage),asset));
        bytes memory signatures=sigsTo(address(verifier),data,3);vm.expectRevert();
        wallet.execTransaction(address(verifier),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
        require(guard.registry().memberHash(a)==a.codehash);
    }
    function testRegistryMutationBlocksLegacyAndSiblingPayment() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);quorum(sched(5,milestone.digest(x)));
        quorum(legacyData(false));vm.warp(START+2 days);
        address registry=address(guard.registry());bytes memory original=registry.code;
        vm.etch(registry,hex"60006000f3");
        reject(legacyData(true),3);reject(md(x),3);
        vm.etch(registry,original);quorum(legacyData(true));quorum(md(x));
        require(token.balanceOf(PAYEE)==10&&V4LegacyGovernedReserveLocal(token.reserves(10)).active());
    }

    function witnessKeys() private returns(address[3] memory){
        return [vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
    }
    function witnessContext() private pure returns(bytes32[4] memory){
        return [bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))];
    }
    function witnessGate() private returns(V4LegacyWitnessAttestationLocal){
        return new V4LegacyWitnessAttestationLocal(guard,witnessKeys(),witnessContext());
    }
    function witnessSignatures(bytes32 d) private returns(bytes[3] memory out){
        uint256[3] memory k=[uint256(0x45678),uint256(0x56789),uint256(0x67890)];
        for(uint256 i;i<3;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(k[i],d);out[i]=abi.encodePacked(r,s,v);}
    }
    function testWitnessAttestationExactUnanimousSignaturesAndDomain() public {
        V4LegacyWitnessAttestationLocal gate=witnessGate();
        bytes[3] memory sig=witnessSignatures(gate.digest(terms.sealId));
        require(gate.verify(terms,sig)&&gate.commitment()==V4LegacyGovernedReserveLocal(token.reserves(10)).commitment());
        V4LegacyWitnessAttestationLocal other=witnessGate();
        require(other.digest(terms.sealId)!=gate.digest(terms.sealId));
        vm.expectRevert();other.verify(terms,sig);
        bytes32[4] memory c=witnessContext();c[3]=bytes32(uint256(99));
        V4LegacyWitnessAttestationLocal different=new V4LegacyWitnessAttestationLocal(guard,witnessKeys(),c);
        require(different.contextHash()!=gate.contextHash());
        vm.expectRevert();different.verify(terms,sig);
    }
    function testWitnessAttestationMissingDuplicateWrongOrderAndHighS() public {
        V4LegacyWitnessAttestationLocal gate=witnessGate();
        bytes32 d=gate.digest(terms.sealId);
        bytes[3] memory sig=witnessSignatures(d);
        sig[2]="";vm.expectRevert();gate.verify(terms,sig);
        sig=witnessSignatures(d);sig[2]=sig[0];vm.expectRevert();gate.verify(terms,sig);
        sig=witnessSignatures(d);(sig[0],sig[1])=(sig[1],sig[0]);vm.expectRevert();gate.verify(terms,sig);
        sig=witnessSignatures(d);
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(0x45678,d);
        sig[0]=abi.encodePacked(r,bytes32(0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141-uint256(s)),uint8(v==27?28:27));
        vm.expectRevert();gate.verify(terms,sig);
    }
    function testWitnessAttestationRejectsOverlappingRolesAndEmptyContext() public {
        address[3] memory k=witnessKeys();bytes32[4] memory c=witnessContext();
        k[2]=k[0];vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
        k=witnessKeys();k[2]=MARKETING;vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
        k=witnessKeys();k[2]=REVIEWER;vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
        k=witnessKeys();k[2]=TEAM;vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
        k=witnessKeys();k[2]=A;vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
        k=witnessKeys();k[2]=vm.addr(keys[0]);vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
        k=witnessKeys();c[3]=0;vm.expectRevert();new V4LegacyWitnessAttestationLocal(guard,k,c);
    }
    function testWitnessAttestationRejectsMutatedTermsAndCode() public {
        V4LegacyWitnessAttestationLocal gate=witnessGate();
        bytes[3] memory sig=witnessSignatures(gate.digest(terms.sealId));
        V4LegacyGovernedReserveLocal.Terms memory changed=terms;changed.sealId=bytes32(uint256(99));
        vm.expectRevert();gate.verify(changed,sig);
        changed=terms;changed.root=bytes32(uint256(99));vm.expectRevert();gate.verify(changed,sig);
        address r=token.reserves(10);bytes memory original=r.code;
        vm.etch(r,hex"60006000f3");vm.expectRevert();gate.verify(terms,sig);vm.etch(r,original);
        address w=gate.witnesses(0);vm.etch(w,hex"60006000f3");vm.expectRevert();gate.verify(terms,sig);
        vm.etch(w,hex"");require(gate.verify(terms,sig));
        vm.chainId(8453);vm.expectRevert();gate.verify(terms,sig);
    }
    function testWitnessAttestationRejectsPendingAndRotatedOwner() public {
        V4LegacyWitnessAttestationLocal gate=witnessGate();
        bytes[3] memory sig=witnessSignatures(gate.digest(terms.sealId));
        address[] memory owners=wallet.getOwners();address w=gate.witnesses(0);
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],w,START,START+1 hours));
        vm.expectRevert();gate.verify(terms,sig);
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],w),uint256(1));
        vm.warp(START+2 days);
        require(wallet.execTransaction(address(wallet),0,swap,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigsTo(address(wallet),swap,3)));
        vm.expectRevert();gate.verify(terms,sig);
    }
    function pinnedPolicy(address[3] memory k,bytes32[4] memory c) private returns(V4LegacyWitnessPolicyLocal){
        bytes32 h=keccak256(abi.encode("CLIMB_V4_LOCAL_WITNESS_POLICY_V1",uint256(31337),address(guard),k,c));
        return new V4LegacyWitnessPolicyLocal(guard,h);
    }
    function testWitnessPolicyOneShotExactCommitmentAndCaller() public {
        address[3] memory k=witnessKeys();bytes32[4] memory c=witnessContext();
        V4LegacyWitnessPolicyLocal p=pinnedPolicy(k,c);
        bytes[3] memory empty;
        vm.expectRevert();p.verify(terms,empty);
        vm.expectRevert();p.bind(k,c);
        c[3]=bytes32(uint256(99));
        vm.prank(address(guard));vm.expectRevert();p.bind(k,c);
        require(address(p.attestation())==address(0)&&p.attestationHash()==0);
        c=witnessContext();(k[0],k[1])=(k[1],k[0]);
        vm.prank(address(guard));vm.expectRevert();p.bind(k,c);
        k=witnessKeys();vm.prank(address(guard));p.bind(k,c);
        V4LegacyWitnessAttestationLocal a=p.attestation();
        require(p.policyHash()==p.commitment(k,c)&&p.attestationHash()==address(a).codehash&&p.controllerHash()==address(guard).codehash);
        require(p.verify(terms,witnessSignatures(a.digest(terms.sealId))));
        vm.prank(address(guard));vm.expectRevert();p.bind(k,c);
    }
    function testWitnessPolicyFailedRoleAdmissionLeavesUnbound() public {
        address[3] memory k=witnessKeys();k[2]=REVIEWER;
        bytes32[4] memory c=witnessContext();
        V4LegacyWitnessPolicyLocal p=pinnedPolicy(k,c);
        vm.prank(address(guard));vm.expectRevert();p.bind(k,c);
        require(address(p.attestation())==address(0)&&p.attestationHash()==0&&p.controllerHash()==0);
    }
    function testWitnessPolicyRejectsLookalikeSignaturesMutationAndPublicChain() public {
        address[3] memory k=witnessKeys();bytes32[4] memory c=witnessContext();
        V4LegacyWitnessPolicyLocal p=pinnedPolicy(k,c);
        vm.prank(address(guard));p.bind(k,c);
        V4LegacyWitnessAttestationLocal a=p.attestation();
        V4LegacyWitnessAttestationLocal other=witnessGate();
        bytes[3] memory sig=witnessSignatures(other.digest(terms.sealId));
        vm.expectRevert();p.verify(terms,sig);
        sig=witnessSignatures(a.digest(terms.sealId));
        bytes memory original=address(a).code;
        vm.etch(address(a),hex"600160005260206000f3");vm.expectRevert();p.verify(terms,sig);
        vm.etch(address(a),original);
        require(p.verify(terms,sig));
        vm.chainId(84532);vm.expectRevert();p.verify(terms,sig);
        bytes32 expected=p.policyHash();
        vm.expectRevert();new V4LegacyWitnessPolicyLocal(guard,expected);
    }
    function testExistingSafeActivationStillBypassesStandaloneWitnessPolicy() public {
        V4LegacyWitnessPolicyLocal p=pinnedPolicy(witnessKeys(),witnessContext());
        // A separate policy does not constrain the old controller. This is a blocker regression,
        // not a security success: no attestation is bound, but the old activation can succeed.
        quorum(legacyData(false));vm.warp(START+2 days);quorum(legacyData(true));
        require(address(p.attestation())==address(0)&&V4LegacyGovernedReserveLocal(token.reserves(10)).active());
    }

    function testWitnessPolicyFactoryBindsOnlyCallerAndExactCommitment() public {
        V4LegacyWitnessPolicyFactoryLocal factory=new V4LegacyWitnessPolicyFactoryLocal();
        address[3] memory k=witnessKeys();bytes32[4] memory c=witnessContext();
        bytes32 h=keccak256(abi.encode("CLIMB_V4_LOCAL_WITNESS_POLICY_V1",uint256(31337),address(guard),k,c));
        V4LegacyWitnessPolicyLocal foreign=factory.create(h);
        require(address(foreign.controller())==address(this)&&foreign.commitment(k,c)!=h);
        vm.prank(address(guard));V4LegacyWitnessPolicyLocal p=factory.create(h);
        require(address(p.controller())==address(guard)&&p.policyHash()==h&&p.commitment(k,c)==h);
        vm.expectRevert();p.bind(k,c);
        vm.prank(address(guard));p.bind(k,c);
        V4LegacyWitnessAttestationLocal a=p.attestation();
        require(p.verify(terms,witnessSignatures(a.digest(terms.sealId))));
        require(address(foreign.attestation())==address(0));
    }
    function testWitnessPolicyFactoryRejectsZeroAndPublicChain() public {
        V4LegacyWitnessPolicyFactoryLocal factory=new V4LegacyWitnessPolicyFactoryLocal();
        vm.expectRevert();factory.create(bytes32(0));
        vm.chainId(8453);
        vm.expectRevert();factory.create(bytes32(uint256(1)));
        vm.chainId(84532);
        vm.expectRevert();factory.create(bytes32(uint256(1)));
    }
    function testWitnessPolicyFactoryCreatesDistinctVerifierDomains() public {
        V4LegacyWitnessPolicyFactoryLocal factory=new V4LegacyWitnessPolicyFactoryLocal();
        address[3] memory k=witnessKeys();bytes32[4] memory c=witnessContext();
        bytes32 h=keccak256(abi.encode("CLIMB_V4_LOCAL_WITNESS_POLICY_V1",uint256(31337),address(guard),k,c));
        vm.prank(address(guard));V4LegacyWitnessPolicyLocal p=factory.create(h);
        vm.prank(address(guard));V4LegacyWitnessPolicyLocal q=factory.create(h);
        require(address(p)!=address(q)&&address(p).codehash==address(q).codehash);
        vm.prank(address(guard));p.bind(k,c);
        vm.prank(address(guard));q.bind(k,c);
        V4LegacyWitnessAttestationLocal a=p.attestation();
        bytes[3] memory sig=witnessSignatures(a.digest(terms.sealId));
        require(p.verify(terms,sig));
        vm.expectRevert();q.verify(terms,sig);
    }

}
