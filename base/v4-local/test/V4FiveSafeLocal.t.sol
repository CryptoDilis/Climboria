// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4LegacyGenesisCandidateLocal,V4LegacyDirectReserveLocal} from "../src/V4LegacyDirectReserveLocal.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4FiveSafeLocal} from "../src/V4FiveSafeLocal.sol";
import {V4CanonicalStakeRewardsLocal,V4CanonicalStakePrincipalLocal} from "../src/V4CanonicalStakingLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4FiveStageVerifierLocal} from "../src/V4FiveStageVerifierLocal.sol";
import {IV4DistributionControl,V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {FiveVaultGenesisFixture,V4FiveGenesisStageLocal} from "../src/V4FiveGenesisStageLocal.sol";
interface VmFiveSafe {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4FiveSafeLocalTest {
    VmFiveSafe constant vm=VmFiveSafe(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant REVIEWER=address(0x100003);
    address constant A=address(0x100004);
    address constant B=address(0x100005);
    address constant TEAM=address(0x100007);
    address constant ADVISOR=address(0x100008);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4FiveSafeLocal guard;FiveVaultGenesisFixture token;V4FiveGenesisStageLocal stage;
    V4VoteSourceLocal source;V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4FiveSafeLocal(wallet,address(singleton),REVIEWER,source);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        stage=new V4FiveGenesisStageLocal(IV4DistributionControl(address(guard)),MARKETING,TEAM,ADVISOR);token=stage.token();
        bytes memory data=abi.encodeCall(guard.bindGenesis,(address(stage),stage.manifest(),MARKETING,START,START+1 hours));
        reject(abi.encodeCall(guard.bindGenesis,(address(stage),bytes32(uint256(1)),MARKETING,START,START+1 hours)),3);
        reject(abi.encodeCall(guard.bindGenesis,(address(token),address(token).codehash,MARKETING,START,START+1 hours)),3);
        reject(data,2);
        address verifier=address(guard.stageVerifier());bytes memory original=verifier.code;
        vm.etch(verifier,hex"60006000f3");reject(data,3);vm.etch(verifier,original);
        quorum(data);
        milestone=V4GovernancePaymentLocal(guard.vault(5)).milestone();
        dao=V4GovernancePaymentLocal(guard.vault(6)).dao();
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
    function testCancellationTerminalAndRebindDenied() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);bytes32 id=milestone.digest(x);
        quorum(sched(5,id));quorum(abi.encodeCall(guard.cancel,(5,id,1,START,START+1 hours)));
        reject(sched(5,id),3);vm.warp(START+3 days);reject(md(x),3);
        reject(abi.encodeCall(guard.bindGenesis,(address(stage),stage.manifest(),MARKETING,block.timestamp,block.timestamp+1 hours)),3);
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
    function testSiblingCodeMutationBlocksPayment() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);quorum(sched(5,milestone.digest(x)));
        vm.warp(START+3 days);address v=guard.vault(2);bytes memory original=v.code;
        vm.etch(v,hex"60006000f3");reject(md(x),3);vm.etch(v,original);quorum(md(x));
        require(token.balanceOf(PAYEE)==10);
    }

    function rotate() private {
        address[] memory owners=wallet.getOwners();address replacement=address(0x100006);
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",guard.epoch(),owners[3],owners[4],replacement,block.timestamp,block.timestamp+1 hours));
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        bytes memory signatures=sigsTo(address(wallet),swap,3);
        vm.warp(block.timestamp+2 days);
        require(wallet.execTransaction(address(wallet),0,swap,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures));
        require(guard.epoch()==2&&wallet.isOwner(replacement));
    }
    function scheduleCurrent(uint256 pool,bytes32 id) private {
        quorum(abi.encodeCall(guard.schedule,(pool,id,guard.epoch(),block.timestamp,block.timestamp+1 hours)));
    }
    function testRotationInvalidatesAllOldGovernanceSchedules() public {
        V4MilestoneLocal.Request memory x=mreq(1);V4DaoAuthorizationLocal.Request memory y=dreq(2);
        approve(x);vote(y);scheduleCurrent(5,milestone.digest(x));scheduleCurrent(6,dao.digest(y));
        rotate();vm.warp(START+3 days);reject(md(x),3);reject(dd(y),3);
        require(token.balanceOf(PAYEE)==0&&milestone.spent()==0&&dao.spent()==0);
        x.epoch=2;y.epoch=2;approve(x);vote(y);
        scheduleCurrent(5,milestone.digest(x));scheduleCurrent(6,dao.digest(y));
        vm.warp(START+6 days);quorum(md(x));quorum(dd(y));require(token.balanceOf(PAYEE)==30);
    }
    function testExpiredAndConsumedNonceSignaturesCannotPay() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);scheduleCurrent(5,milestone.digest(x));
        vm.warp(START+3 days);
        bytes memory data=md(x);bytes memory old=sigs(data,3);
        vm.warp(START+3 days+1 hours);vm.expectRevert();exec(data,old);
        data=md(x);old=sigs(data,3);
        quorum(abi.encodeCall(guard.invalidateAuthorization,(guard.epoch(),wallet.nonce())));
        vm.expectRevert();exec(data,old);
        require(milestone.spent()==0&&token.balanceOf(PAYEE)==0);
        quorum(md(x));require(token.balanceOf(PAYEE)==10);
    }
    function testSealedReserveIdentityAndRuntimePins() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);scheduleCurrent(5,milestone.digest(x));
        vm.warp(START+3 days);
        for(uint256 i;i<11;++i){
            address a=token.reserves(i);
            require(guard.reserveAddress(i)==a&&guard.reserveHash(i)==a.codehash);
            bytes memory original=a.code;vm.etch(a,hex"60006000f3");
            reject(md(x),3);vm.etch(a,original);
        }
        quorum(md(x));require(token.balanceOf(PAYEE)==10);
    }
    function testNominationCancellationBlocksBothPayments() public {
        V4MilestoneLocal.Request memory x=mreq(1);V4DaoAuthorizationLocal.Request memory y=dreq(2);
        approve(x);vote(y);scheduleCurrent(5,milestone.digest(x));scheduleCurrent(6,dao.digest(y));
        address[] memory owners=wallet.getOwners();
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],PAYEE,START,START+1 hours));
        quorum(abi.encodeWithSignature("cancelRotation(uint256,uint256)",1,1));
        vm.warp(START+3 days);reject(md(x),3);reject(dd(y),3);
        require(guard.expenseContext(PAYEE)==1&&token.balanceOf(PAYEE)==0);
    }
    function testFuzz_SafeCompetingGovernanceSchedules(uint256 raw,bool daoFirst) public {
        V4MilestoneLocal.Request memory x=mreq(1);V4DaoAuthorizationLocal.Request memory y=dreq(1);
        x.amount=1+raw%1000;y.amount=x.amount;approve(x);vote(y);
        scheduleCurrent(5,milestone.digest(x));scheduleCurrent(6,dao.digest(y));
        vm.warp(START+3 days);
        if(daoFirst){quorum(dd(y));reject(md(x),3);}
        else{quorum(md(x));reject(dd(y),3);}
        require(token.balanceOf(PAYEE)==x.amount&&milestone.spent()+dao.spent()==x.amount);
    }

    function testStageManifestBindsExactDeploymentAndAllReserves() public {
        require(guard.genesisStage()==address(stage)&&guard.genesisManifest()==stage.manifest());
        stage.validate(stage.manifest());
        V4FiveGenesisStageLocal other=new V4FiveGenesisStageLocal(IV4DistributionControl(address(guard)),MARKETING,TEAM,ADVISOR);
        require(other.manifest()!=stage.manifest()&&address(other.token())!=address(token));
        bytes32 expected=stage.manifest();
        vm.expectRevert();other.validate(expected);
        for(uint256 i;i<11;++i){
            address a=token.reserves(i);bytes memory original=a.code;vm.etch(a,hex"60006000f3");
            vm.expectRevert();stage.validate(expected);vm.etch(a,original);
        }
        stage.validate(expected);
    }
    function testStageRejectsControllerMutationAndPublicChain() public {
        bytes32 expected=stage.manifest();
        bytes memory original=address(guard).code;vm.etch(address(guard),hex"60006000f3");
        vm.expectRevert();stage.validate(expected);vm.etch(address(guard),original);
        vm.chainId(8453);vm.expectRevert();stage.validate(expected);
        vm.expectRevert();new V4FiveGenesisStageLocal(IV4DistributionControl(address(guard)),MARKETING,TEAM,ADVISOR);
        vm.chainId(84532);vm.expectRevert();new V4FiveGenesisStageLocal(IV4DistributionControl(address(guard)),MARKETING,TEAM,ADVISOR);
        vm.chainId(31337);stage.validate(expected);
    }

    function testExactVerifierAndStageDomain() public {
        V4FiveStageVerifierLocal verifier=guard.stageVerifier();
        require(address(verifier).codehash==guard.stageVerifierHash());
        require(address(verifier).codehash==keccak256(type(V4FiveStageVerifierLocal).runtimeCode));
        bytes32 expected=stage.manifest();
        (address asset,bytes32 h)=verifier.verify(address(stage),expected,address(guard),MARKETING);
        require(asset==address(token)&&h==address(token).codehash);
        vm.expectRevert();verifier.verify(address(stage),expected,address(this),MARKETING);
        vm.expectRevert();verifier.verify(address(stage),expected,address(guard),PAYEE);
        vm.expectRevert();verifier.verify(address(token),expected,address(guard),MARKETING);
        vm.expectRevert();verifier.verify(address(stage),bytes32(uint256(1)),address(guard),MARKETING);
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
    function testVestingUnboundSiblingAndInsufficientBalanceFailClosed() public {
        V4FiveGenesisStageLocal other=new V4FiveGenesisStageLocal(IV4DistributionControl(address(guard)),MARKETING,TEAM,ADVISOR);
        V4BoundVestingLocal unbound=V4BoundVestingLocal(other.token().reserves(7));
        V4BoundVestingLocal t=V4BoundVestingLocal(token.reserves(7));
        vm.warp(START+900 days);vm.expectRevert();unbound.release();
        address sibling=token.reserves(9);bytes memory original=sibling.code;
        vm.etch(sibling,hex"60006000f3");vm.expectRevert();t.release();vm.etch(sibling,original);
        uint256 bal=token.balanceOf(address(t));vm.prank(address(t));require(token.transfer(address(this),bal));
        vm.expectRevert();t.release();require(t.released()==0&&token.balanceOf(TEAM)==0);
        require(token.transfer(address(t),bal));t.release();require(t.released()==bal/2);
    }
    function testFuzz_IntegratedVestingConservation(uint256 raw) public {
        V4BoundVestingLocal t=V4BoundVestingLocal(token.reserves(7));
        V4BoundVestingLocal a=V4BoundVestingLocal(token.reserves(9));
        vm.warp(START+360 days+1+raw%1080 days);t.release();a.release();
        require(t.released()+token.balanceOf(address(t))==t.allocation());
        require(a.released()+token.balanceOf(address(a))==a.allocation());
        vm.warp(START+1440 days);
        if(t.releasable()!=0)t.release();if(a.releasable()!=0)a.release();
        require(token.balanceOf(TEAM)==t.allocation()&&token.balanceOf(ADVISOR)==a.allocation());
    }

    function testModularReserveVerifierRejectsWrongControllerAndBalance() public {
        V4FiveStageVerifierLocal v=guard.stageVerifier();
        for(uint256 i;i<11;++i){
            (address a,bytes32 h)=v.verifyReserve(address(token),address(guard),i);
            require(a==guard.reserveAddress(i)&&h==guard.reserveHash(i)&&v.allocation(i)==token.reserveAmount(i));
        }
        vm.expectRevert();v.verifyReserve(address(token),address(this),1);
        vm.expectRevert();v.verifyReserve(address(token),address(guard),11);
        address a0=token.reserves(0);vm.prank(a0);require(token.transfer(address(this),1));
        vm.expectRevert();v.verifyReserve(address(token),address(guard),0);
        require(token.transfer(a0,1));v.verifyReserve(address(token),address(guard),0);
    }
    function testModularVestingVerifierRejectsRoleAndWrongPool() public {
        V4FiveStageVerifierLocal v=guard.stageVerifier();
        V4FiveStageVerifierLocal.Roles memory r=V4FiveStageVerifierLocal.Roles(address(guard),MARKETING,REVIEWER,wallet,source);
        require(v.verifyVesting(token.reserves(7),7,r)==TEAM&&v.verifyVesting(token.reserves(9),9,r)==ADVISOR);
        address a=token.reserves(7);
        vm.expectRevert();v.verifyVesting(a,9,r);
        r.marketing=TEAM;vm.expectRevert();v.verifyVesting(a,7,r);
        r.marketing=MARKETING;r.controller=address(this);vm.expectRevert();v.verifyVesting(a,7,r);
    }
    function testPinnedVerifierMutationBlocksBothGovernanceAndVesting() public {
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);scheduleCurrent(5,milestone.digest(x));
        vm.warp(START+3 days);address v=address(guard.stageVerifier());bytes memory original=v.code;
        vm.etch(v,hex"60006000f3");reject(md(x),3);vm.etch(v,original);quorum(md(x));
        vm.warp(START+900 days);V4BoundVestingLocal t=V4BoundVestingLocal(token.reserves(7));
        vm.etch(v,hex"60006000f3");vm.expectRevert();t.release();
        vm.etch(v,original);t.release();require(t.released()==t.allocation()/2);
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
    function testCanonicalStakingRotationRequiresFreshReviewerAndQuorum() public {
        (V4CanonicalStakeRewardsLocal r,)=stakeFixture();
        bytes32 id=r.digest(0,1000,100,1);vm.prank(REVIEWER);r.approve(0,1000,100,1);
        scheduleCurrent(0,id);rotate();
        reject(stakingAuth(1000),3);
        bytes32 next=r.digest(0,1000,100,2);reject(abi.encodeCall(guard.schedule,(0,next,2,block.timestamp,block.timestamp+1 hours)),3);
        vm.prank(REVIEWER);r.approve(0,1000,100,2);scheduleCurrent(0,next);
        vm.warp(START+34 days);quorum(stakingAuth(1000));require(r.committed()==1000);
    }
    function testCanonicalStakingCancellationAndRoleExclusion() public {
        V4CanonicalStakeRewardsLocal r=V4CanonicalStakeRewardsLocal(token.reserves(0));
        V4CanonicalStakePrincipalLocal p=r.principal();
        vm.prank(MARKETING);token.approve(address(p),100);
        vm.prank(MARKETING);vm.expectRevert();p.stake(0,100);
        (r,p)=stakeFixture();bytes32 id=r.digest(0,1000,100,1);
        vm.prank(REVIEWER);r.approve(0,1000,100,1);scheduleCurrent(0,id);
        quorum(abi.encodeCall(guard.cancel,(0,id,1,block.timestamp,block.timestamp+1 hours)));
        vm.warp(START+32 days);reject(stakingAuth(1000),3);
        vm.prank(PAYEE);p.withdraw(0);require(p.totalLiability()==0&&r.committed()==0);
    }
    function testCanonicalStakingSiblingFaultDoesNotBlockPrincipal() public {
        (V4CanonicalStakeRewardsLocal r,V4CanonicalStakePrincipalLocal p)=stakeFixture();
        bytes32 id=r.digest(0,1000,100,1);vm.prank(REVIEWER);r.approve(0,1000,100,1);
        scheduleCurrent(0,id);vm.warp(START+32 days);
        address sibling=token.reserves(7);bytes memory original=sibling.code;
        vm.etch(sibling,hex"60006000f3");reject(stakingAuth(1000),3);
        vm.prank(PAYEE);p.withdraw(0);require(p.totalLiability()==0);
        vm.etch(sibling,original);quorum(stakingAuth(1000));vm.prank(PAYEE);r.claim(0);
        require(r.paid()==1000);
    }

    function legacyCandidate() private returns(V4LegacyGenesisCandidateLocal candidate){
        address[3] memory signers=[address(0x30002),address(0x30003),address(0x30004)];
        candidate=new V4LegacyGenesisCandidateLocal(MARKETING,signers,bytes32(uint256(1)));
    }
    function rejectTarget(address target,bytes memory data) private {
        bytes memory signatures=sigsTo(target,data,3);
        vm.expectRevert();
        wallet.execTransaction(target,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function testLegacyCandidateCannotMasqueradeAsCanonicalReserve() public {
        V4LegacyGenesisCandidateLocal candidate=legacyCandidate();
        V4LegacyDirectReserveLocal r=V4LegacyDirectReserveLocal(candidate.reserves(10));
        require(r.reserveId()==10&&address(r.token())==address(candidate));
        require(candidate.balanceOf(address(r))==8888888880000);
        V4FiveStageVerifierLocal v=guard.stageVerifier();
        vm.expectRevert();v.verifyReserve(address(candidate),address(guard),10);
        vm.expectRevert();v.verify(address(candidate),bytes32(uint256(1)),address(guard),MARKETING);
        (address a,bytes32 h)=v.verifyReserve(address(token),address(guard),10);
        require(a==guard.reserveAddress(10)&&h==guard.reserveHash(10));
        reject(abi.encodeCall(guard.bindGenesis,(address(candidate),bytes32(uint256(1)),MARKETING,START,START+1 hours)),3);
        require(address(guard.token())==address(token)&&guard.genesisStage()==address(stage));
    }
    function testLegacyPoolExcludedFromExistingSafeGovernance() public {
        bytes32 action=bytes32(uint256(123));
        reject(sched(10,action),3);
        reject(abi.encodeCall(guard.cancel,(10,action,1,START,START+1 hours)),3);
        reject(abi.encodeCall(guard.proposeDistribution,(10,PAYEE,1,action,0,bytes32(uint256(2)),0,1,START,START+1 hours)),3);
        reject(abi.encodeCall(guard.cancelDistribution,(10,action,1,START,START+1 hours)),3);
        (,,uint8 state)=guard.schedules(keccak256(abi.encode(uint256(10),action)));
        require(state==0&&guard.vault(10)==address(0)&&token.balanceOf(token.reserves(10))==8888888880000);
    }
    function testSafeCannotDirectlyActivateOrMoveLegacyReserve() public {
        address r=token.reserves(10);
        V4LegacyDirectReserveLocal.Terms memory terms=V4LegacyDirectReserveLocal.Terms(
            bytes32(uint256(1)),bytes32(uint256(2)),bytes32(uint256(3)),100,START+1 days,START+2 days,100);
        rejectTarget(r,abi.encodeCall(V4LegacyDirectReserveLocal.approve,(terms)));
        rejectTarget(r,abi.encodeCall(V4LegacyDirectReserveLocal.activate,(terms)));
        rejectTarget(address(token),abi.encodeWithSignature("transfer(address,uint256)",PAYEE,1));
        rejectTarget(address(token),abi.encodeWithSignature("approve(address,uint256)",PAYEE,1));
        reject(abi.encodeCall(V4LegacyDirectReserveLocal.activate,(terms)),3);
        require(token.balanceOf(r)==8888888880000&&token.balanceOf(PAYEE)==0&&token.allowance(r,PAYEE)==0);
    }
    function testLegacyReserveIsolationPreservesAuthorizedSiblingPayment() public {
        V4MilestoneLocal.Request memory x=mreq(51);approve(x);quorum(sched(5,milestone.digest(x)));
        reject(sched(10,bytes32(uint256(123))),3);
        address r=token.reserves(10);uint256 balance=token.balanceOf(r);
        vm.warp(START+3 days);
        quorum(md(x));
        require(token.balanceOf(PAYEE)==10&&token.balanceOf(r)==balance&&balance==8888888880000);
        require(token.totalSupply()==888888888000000&&guard.registry().memberCount()==5);
    }
}
