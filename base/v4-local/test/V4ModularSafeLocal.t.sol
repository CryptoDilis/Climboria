// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4LegacyGenesisCandidateLocal,V4LegacyDirectReserveLocal} from "../src/V4LegacyDirectReserveLocal.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4ModularSafeLocal} from "../src/V4ModularSafeLocal.sol";
import {V4CanonicalStakeRewardsLocal,V4CanonicalStakePrincipalLocal} from "../src/V4CanonicalStakingLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4FiveStageVerifierLocal} from "../src/V4FiveStageVerifierLocal.sol";
import {IV4DistributionControl,V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4ModularGenesisLocal} from "../src/V4ModularGenesisLocal.sol";
import {V4ModularExactProvenanceLocal} from "../src/V4ModularExactProvenanceLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal,V4ModularLegacyFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
interface VmModularSafe {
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
contract V4ModularSafeLocalTest {
    VmModularSafe constant vm=VmModularSafe(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant REVIEWER=address(0x100003);
    address constant A=address(0x100004);
    address constant B=address(0x100005);
    address constant TEAM=address(0x100007);
    address constant ADVISOR=address(0x100008);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4ModularSafeLocal guard;V4ModularGenesisLocal token;V4ModularExactProvenanceLocal stage;
    V4VoteSourceLocal source;V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4ModularSafeLocal(wallet,address(singleton),REVIEWER,source);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        construct();
        V4ModularSafeLocal.GenesisBinding memory x=binding();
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
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularLegacyFactoryLocal())];
        bytes32[4] memory hashes;
        for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        IModularFactoryLocal.Config memory cfg=IModularFactoryLocal.Config(address(guard),MARKETING,TEAM,ADVISOR,
            [address(0x20004),address(0x20005),address(0x20006)],bytes32(uint256(7)));
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address asset=vm.computeCreateAddress(predicted,1);
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,asset,cfg,address(guard).codehash,modules,hashes));
        stage=new V4ModularExactProvenanceLocal(plan);
        require(address(stage)==predicted);
        token=V4ModularGenesisLocal(stage.deploy(cfg,modules,hashes));
    }
    function binding() private view returns(V4ModularSafeLocal.GenesisBinding memory){
        return V4ModularSafeLocal.GenesisBinding(address(stage),stage.expectedPlan(),stage.record(),MARKETING,block.timestamp,block.timestamp+1 hours);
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
        require(!V4LegacyDirectReserveLocal(token.reserves(10)).active());
    }
    function testLegacyRolesAndReserveCannotEnterSafePayment() public {
        address r=token.reserves(10);
        require(guard.legacySigner(address(0x20004))&&!guard.recipientAllowed(address(0x20004)));
        reject(sched(10,bytes32(uint256(1))),3);
        reject(abi.encodeCall(guard.proposeDistribution,(10,PAYEE,1,bytes32(uint256(2)),0,bytes32(uint256(3)),0,1,START,START+1 hours)),3);
        address[] memory owners=wallet.getOwners();
        reject(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],address(0x20004),START,START+1 hours),3);
        V4LegacyDirectReserveLocal.Terms memory terms=V4LegacyDirectReserveLocal.Terms(bytes32(uint256(1)),bytes32(uint256(2)),bytes32(uint256(3)),100,START+1 days,START+2 days,100);
        bytes memory data=abi.encodeCall(V4LegacyDirectReserveLocal.activate,(terms));
        bytes memory signatures=sigsTo(r,data,3);vm.expectRevert();
        wallet.execTransaction(r,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
        require(token.balanceOf(r)==8888888880000&&!V4LegacyDirectReserveLocal(r).active());
    }
    function testModularSiblingPaymentWithLegacyCodePin() public {
        V4MilestoneLocal.Request memory x=mreq(7);approve(x);quorum(sched(5,milestone.digest(x)));
        address r=token.reserves(10);bytes memory original=r.code;
        vm.warp(START+3 days);vm.etch(r,hex"60006000f3");reject(md(x),3);vm.etch(r,original);
        quorum(md(x));require(token.balanceOf(PAYEE)==10&&token.balanceOf(r)==8888888880000&&token.totalSupply()==888888888000000);
    }
}
