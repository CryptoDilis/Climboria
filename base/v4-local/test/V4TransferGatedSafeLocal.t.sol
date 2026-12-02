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
interface VmTransferGatedSafe {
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
contract V4TransferGatedSafeLocalTest {
    VmTransferGatedSafe constant vm=VmTransferGatedSafe(address(uint160(uint256(keccak256("hevm cheat code")))));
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
        construct();
        require(!token.burnEnabled()&&token.totalBurned()==0);
        vm.prank(MARKETING);vm.expectRevert();token.burn(1);
        vm.prank(MARKETING);vm.expectRevert();token.enableBurn();
        assertTransferLocked();
        V4TransferGatedSafeLocal.GenesisBinding memory x=binding();
        reject(abi.encodeCall(guard.bindGenesis,(x)),2);
        x.plan=bytes32(uint256(1));reject(abi.encodeCall(guard.bindGenesis,(x)),3);x=binding();
        x.record=bytes32(uint256(1));reject(abi.encodeCall(guard.bindGenesis,(x)),3);x=binding();
        x.stage=address(token);reject(abi.encodeCall(guard.bindGenesis,(x)),3);x=binding();
        address verifier=address(guard.stageVerifier());bytes memory original=verifier.code;
        vm.etch(verifier,hex"60006000f3");reject(abi.encodeCall(guard.bindGenesis,(x)),3);vm.etch(verifier,original);
        require(!token.burnEnabled()&&address(guard.witnessPolicy().attestation())==address(0));
        assertTransferLocked();
        quorum(abi.encodeCall(guard.bindGenesis,(x)));
        require(token.burnEnabled()&&token.totalBurned()==0);
        require(address(guard.witnessPolicy().attestation())!=address(0));
        milestone=V4GovernancePaymentLocal(guard.vault(5)).milestone();
        dao=V4GovernancePaymentLocal(guard.vault(6)).dao();
    }
    function assertTransferLocked() private {
        address reserve=token.reserves(4);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(PAYEE,1);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(reserve,1);
        vm.prank(MARKETING);token.approve(PAYEE,1);
        vm.prank(PAYEE);vm.expectRevert();token.transferFrom(MARKETING,reserve,1);
        require(token.allowance(MARKETING,PAYEE)==1);
        vm.prank(MARKETING);token.approve(PAYEE,0);
        require(token.balanceOf(MARKETING)==3111111108000&&wallet.nonce()==0);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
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
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),predicted,asset,cfg,address(guard).codehash,modules,hashes));
        stage=new V4TransferGatedModularProvenanceLocal(plan);
        require(address(stage)==predicted);
        token=V4TransferGatedModularGenesisLocal(stage.deploy(cfg,modules,hashes));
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

    function witnessKeys() private returns(address[3] memory){
        return [vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
    }
    function witnessContext() private pure returns(bytes32[4] memory){
        return [bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))];
    }
    function packedSignatures() private returns(bytes32[9] memory out){
        (uint256 e,uint256 ready,)=guard.legacySchedule();
        return signDigest(guard.epochVerifier().digest(guard.witnessPolicy().attestation(),terms.sealId,e,ready,block.timestamp,block.timestamp+1 hours));
    }
    function signDigest(bytes32 d) private returns(bytes32[9] memory out){
        uint256[3] memory k=[uint256(0x45678),uint256(0x56789),uint256(0x67890)];
        for(uint256 i;i<3;++i){
            (uint8 v,bytes32 r,bytes32 x)=vm.sign(k[i],d);
            out[i*3]=r;out[i*3+1]=x;out[i*3+2]=bytes32(uint256(v));
        }
    }
    function legacy(bool execute,bytes32[9] memory packed) private view returns(bytes memory){
        return abi.encodeCall(guard.legacyAction,(terms,guard.epoch(),block.timestamp,block.timestamp+1 hours,execute,packed));
    }
    function testTransferGatedWitnessGenesisPinsAndNoUnsignedActivation() public {
        V4BurnAwareWitnessPolicyLocal p=guard.witnessPolicy();
        require(address(p.controller())==address(guard)&&address(p).codehash==guard.witnessPolicyHash());
        require(p.policyHash()==p.commitment(witnessKeys(),witnessContext()));
        require(address(p.attestation())!=address(0)&&p.controllerHash()==address(guard).codehash);
        require(p.attestationHash()==address(p.attestation()).codehash);
        bytes32[9] memory empty;
        reject(legacy(false,empty),2);quorum(legacy(false,empty));
        vm.warp(START+2 days);
        reject(legacy(true,empty),3);
        bytes memory old=abi.encodeWithSelector(bytes4(keccak256("legacyAction((bytes32,bytes32,bytes32,uint64,uint256,uint256,uint256),uint256,uint256,uint256,bool)")),terms,guard.epoch(),block.timestamp,block.timestamp+1 hours,true);
        reject(old,3);
        bytes32[9] memory good=packedSignatures();
        reject(legacy(true,good),2);
        reject(bytes.concat(legacy(true,good),hex"00"),3);
        quorum(legacy(true,good));reject(legacy(true,good),3);
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(token.reserves(10));
        vm.warp(START+8 days);bytes32[] memory proof=new bytes32[](0);
        r.claim(claimRow,proof);vm.expectRevert();r.claim(claimRow,proof);
        require(r.active()&&r.paid()==100&&token.balanceOf(claimRow.destination)==100&&token.totalSupply()==888888888000000);
    }
    function testTransferGatedWitnessBadSignatureAndRuntimeMutationRollBack() public {
        bytes32[9] memory empty;
        bytes32[9] memory good=packedSignatures();
        reject(legacy(false,good),3);quorum(legacy(false,empty));
        vm.warp(START+2 days-1);reject(legacy(true,good),3);
        vm.warp(START+2 days);
        good=packedSignatures();
        bytes32[9] memory bad=packedSignatures();bad[8]=bytes32(uint256(31));reject(legacy(true,bad),3);
        bad=packedSignatures();bad[6]=bad[0];bad[7]=bad[1];bad[8]=bad[2];reject(legacy(true,bad),3);
        address p=address(guard.witnessPolicy());bytes memory original=p.code;
        vm.etch(p,hex"600160005260206000f3");reject(legacy(true,good),3);vm.etch(p,original);
        address a=address(guard.witnessPolicy().attestation());original=a.code;
        vm.etch(a,hex"600160005260206000f3");reject(legacy(true,good),3);vm.etch(a,original);
        address verifier=address(guard.epochVerifier());original=verifier.code;
        vm.etch(verifier,hex"600160005260206000f3");reject(legacy(true,good),3);vm.etch(verifier,original);
        (,,uint8 state)=guard.legacySchedule();
        require(state==1&&!V4BurnAwareLegacyReserveLocal(token.reserves(10)).active());
        quorum(legacy(true,good));
    }
    function testTransferGatedWitnessCannotBeNominatedAndSiblingStillPays() public {
        address[] memory owners=wallet.getOwners();address[3] memory w=witnessKeys();
        for(uint256 i;i<3;++i)reject(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],w[i],START,START+1 hours),3);
        V4MilestoneLocal.Request memory x=mreq(1);approve(x);quorum(sched(5,milestone.digest(x)));
        bytes32[9] memory empty;quorum(legacy(false,empty));vm.warp(START+2 days);
        quorum(md(x));quorum(legacy(true,packedSignatures()));
        require(token.balanceOf(PAYEE)==10&&V4BurnAwareLegacyReserveLocal(token.reserves(10)).active());
    }
    function testTransferGatedWitnessRejectsWrongFactoryRuntime() public {
        V4BurnAwareWitnessPolicyFactoryLocal factory=new V4BurnAwareWitnessPolicyFactoryLocal();
        vm.etch(address(factory),bytes.concat(address(factory).code,hex"00"));
        address[3] memory k=witnessKeys();bytes32[4] memory c=witnessContext();
        address implementation=guard.singleton();
        vm.expectRevert();new V4TransferGatedSafeLocal(wallet,implementation,REVIEWER,source,address(factory),k,c);
    }
    function testTransferGatedWitnessRejectsOldDigestAndChangedWindow() public {
        bytes32[9] memory empty;quorum(legacy(false,empty));
        vm.warp(START+2 days);
        bytes32[9] memory old=signDigest(guard.witnessPolicy().attestation().digest(terms.sealId));
        reject(legacy(true,old),3);
        bytes32[9] memory first=packedSignatures();
        vm.warp(block.timestamp+1);
        reject(legacy(true,first),3);
        quorum(legacy(true,packedSignatures()));
    }
    function testTransferGatedWitnessRejectsPreviousEpochAfterActualRotation() public {
        bytes32[9] memory empty;quorum(legacy(false,empty));
        address[] memory owners=wallet.getOwners();
        address replacement=address(0x123456);
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],replacement,START,START+1 hours));
        vm.warp(START+2 days);
        bytes32[9] memory old=packedSignatures();
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        require(wallet.execTransaction(address(wallet),0,swap,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigsTo(address(wallet),swap,3)));
        require(guard.epoch()==2);
        reject(legacy(true,old),3);
        quorum(legacy(false,empty));vm.warp(START+4 days);
        reject(legacy(true,old),3);
        quorum(legacy(true,packedSignatures()));
    }

    function testTransferGatedWitnessCannotReceiveOrdinaryDistributions() public {
        address[3] memory w=witnessKeys();
        uint256[3] memory pools=[uint256(1),2,8];
        for(uint256 i;i<3;++i){
            require(guard.witnessAllowed(w[i])&&!guard.recipientAllowed(w[i]));
            for(uint256 j;j<3;++j){
                uint256 p=pools[j];
                reject(abi.encodeCall(guard.proposeDistribution,(p,w[i],10,bytes32(uint256(101+j)),p==8?1:0,bytes32(uint256(201+j)),0,1,START,START+1 hours)),3);
            }
        }
        require(!guard.witnessAllowed(PAYEE)&&guard.recipientAllowed(PAYEE));
        bytes32 evidence=bytes32(uint256(500));bytes32 salt=bytes32(uint256(501));
        quorum(abi.encodeCall(guard.proposeDistribution,(uint256(1),PAYEE,10,evidence,0,salt,0,1,START,START+1 hours)));
        bytes32 id=keccak256(abi.encode(uint256(31337),guard.vault(1),address(token),uint256(1),PAYEE,uint256(10),evidence,uint256(0),salt,uint256(0)));
        bytes32[9] memory empty;quorum(legacy(false,empty));vm.warp(START+2 days);
        V4DistributionLocal(guard.vault(1)).execute(id);
        quorum(legacy(true,packedSignatures()));
        require(token.balanceOf(PAYEE)==10&&V4BurnAwareLegacyReserveLocal(token.reserves(10)).active());
    }
    function testTransferGatedWitnessCannotReceiveGovernancePayments() public {
        address w=witnessKeys()[0];
        V4MilestoneLocal.Request memory x=mreq(1);x.recipient=w;
        V4DaoAuthorizationLocal.Request memory y=dreq(2);y.recipient=w;
        approve(x);vote(y);quorum(sched(5,milestone.digest(x)));quorum(sched(6,dao.digest(y)));
        vm.warp(START+2 days);reject(md(x),3);
        vm.warp(START+3 days);reject(dd(y),3);
        require(token.balanceOf(w)==0&&guard.witnessAllowed(w)&&milestone.spent()==0&&dao.spent()==0);
    }
    function testTransferGatedWitnessCannotStakeAndOrdinaryHolderCan() public {
        address w=witnessKeys()[0];
        V4CanonicalStakeRewardsLocal rewards=V4CanonicalStakeRewardsLocal(token.reserves(0));
        V4CanonicalStakePrincipalLocal principal=rewards.principal();
        vm.prank(MARKETING);token.transfer(w,100);
        vm.prank(MARKETING);token.transfer(PAYEE,100);
        vm.prank(w);token.approve(address(principal),100);
        vm.prank(w);vm.expectRevert();principal.stake(0,100);
        require(principal.totalLiability()==0&&token.balanceOf(w)==100);
        vm.prank(PAYEE);token.approve(address(principal),100);
        vm.prank(PAYEE);principal.stake(0,100);
        require(principal.totalLiability()==100&&principal.stakeOf(0,PAYEE)==100);
        vm.warp(START+30 days);vm.prank(REVIEWER);rewards.approve(0,10,100,1);
        quorum(sched(0,rewards.digest(0,10,100,1)));vm.warp(START+32 days);
        quorum(abi.encodeCall(guard.authorizeStaking,(0,10,100,1,block.timestamp,block.timestamp+1 hours)));
        vm.prank(w);vm.expectRevert();rewards.claim(0);
        vm.prank(PAYEE);rewards.claim(0);vm.prank(PAYEE);principal.withdraw(0);
        require(token.balanceOf(PAYEE)==110&&principal.totalLiability()==0&&rewards.paid()==10);
    }
    function testTransferGatedWitnessCodeChangeFailsClosed() public {
        address w=witnessKeys()[0];
        bytes32[9] memory empty;quorum(legacy(false,empty));vm.warp(START+2 days);
        bytes32[9] memory good=packedSignatures();
        vm.etch(w,hex"60006000f3");
        require(!guard.witnessAllowed(w)&&!guard.recipientAllowed(w));
        reject(legacy(true,good),3);
        vm.etch(w,hex"");quorum(legacy(true,good));
    }
    function testTransferGatedSafeBurnBeforeAndAfterActivation() public {
        uint256 initial=token.initialSupply();
        vm.prank(MARKETING);token.transfer(PAYEE,100);
        vm.prank(PAYEE);token.burn(10);
        bytes32[9] memory empty;
        quorum(legacy(false,empty));
        vm.prank(MARKETING);token.burn(20);
        vm.warp(START+2 days);
        reject(legacy(true,empty),3);
        bytes32[9] memory good=packedSignatures();
        vm.prank(PAYEE);token.burn(15);
        quorum(legacy(true,good));
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(token.reserves(10));
        vm.warp(START+8 days);bytes32[] memory proof=new bytes32[](0);
        r.claim(claimRow,proof);
        vm.prank(claimRow.destination);token.burn(25);
        vm.expectRevert();r.claim(claimRow,proof);
        require(r.paid()==100&&token.balanceOf(claimRow.destination)==75&&token.balanceOf(PAYEE)==75);
        require(token.totalBurned()==70&&token.totalSupply()==initial-70);
        require(token.balanceOf(address(r))==token.reserveAmount(10)-100);
        for(uint256 i;i<10;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        require(token.balanceOf(MARKETING)==3111111108000-120);
    }
    function testTransferGatedSafeCannotReenableOrBurnReserve() public {
        vm.expectRevert();token.enableBurn();
        reject(abi.encodeWithSignature("enableBurn()"),3);
        reject(abi.encodeWithSignature("burn(uint256)",1),3);
        bytes memory data=abi.encodeWithSignature("burn(uint256)",1);
        bytes memory signatures=sigsTo(address(token),data,3);
        vm.expectRevert();wallet.execTransaction(address(token),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
        require(token.totalBurned()==0&&token.totalSupply()==token.initialSupply());
    }
    function testTransferGatedSafeAllowsOrdinaryTransfersAndAllowanceAfterBinding() public {
        require(token.burnEnabled()&&wallet.nonce()==1);
        vm.prank(MARKETING);token.approve(PAYEE,100);
        vm.prank(PAYEE);require(token.transferFrom(MARKETING,PAYEE,100));
        vm.prank(PAYEE);require(token.transfer(MARKETING,10));
        vm.prank(PAYEE);token.burn(5);
        require(token.balanceOf(PAYEE)==85&&token.allowance(MARKETING,PAYEE)==0);
        require(token.totalSupply()==token.initialSupply()-5&&token.totalBurned()==5);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        reject(abi.encodeCall(guard.bindGenesis,(binding())),3);
        require(token.burnEnabled());
    }
    function recoveryPrev(address oldOwner) private view returns(address){
        address[] memory owners=wallet.getOwners();
        for(uint256 i;i<owners.length;++i)if(owners[i]==oldOwner)return i==0?address(1):owners[i-1];
        revert("missing owner");
    }
    function recoveryRotate(address oldOwner,address next) private {
        quorum(abi.encodeCall(guard.scheduleRotation,(guard.epoch(),recoveryPrev(oldOwner),oldOwner,next,block.timestamp,block.timestamp+1 hours)));
        vm.warp(block.timestamp+2 days);
        bytes memory data=abi.encodePacked(abi.encodeCall(wallet.swapOwner,(recoveryPrev(oldOwner),oldOwner,next)),guard.rotationSerial());
        bytes memory signatures=sigsTo(address(wallet),data,3);
        require(wallet.execTransaction(address(wallet),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures));
        require(!wallet.isOwner(oldOwner)&&wallet.isOwner(next));guard.validateConfig();
    }
    function assertRecoveryBalances(uint256 burned) private view {
        require(token.burnEnabled()&&token.totalBurned()==burned&&token.totalSupply()==token.initialSupply()-burned);
        require(token.balanceOf(MARKETING)==3111111108000-burned);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        require(address(guard.token())==address(token)&&guard.registry().memberCount()==5);
    }
    function testPostbindingRecoveryPreservesReservesAndInvalidatesOldWitnessSchedule() public {
        bytes32[9] memory empty;
        quorum(legacy(false,empty));
        vm.prank(MARKETING);token.burn(13);
        recoveryRotate(address(0x104),vm.addr(0x89012));
        recoveryRotate(address(0x105),vm.addr(0x90123));
        // Sign the old schedule at the current timestamp to isolate epoch rejection.
        bytes32[9] memory old=packedSignatures();
        require(guard.epoch()==3&&wallet.getThreshold()==3);
        assertRecoveryBalances(13);
        reject(legacy(true,old),3);
        keys[1]=0x89012;keys[2]=0x90123;
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        quorum(legacy(false,empty));vm.warp(block.timestamp+2 days);
        reject(legacy(true,old),3);
        quorum(legacy(true,packedSignatures()));
        require(V4BurnAwareLegacyReserveLocal(token.reserves(10)).active());
        assertRecoveryBalances(13);
    }
    function testPostbindingRecoveryRejectsStaleSignedNonceAndBelowQuorum() public {
        bytes memory old=abi.encodeCall(guard.invalidateAuthorization,(guard.epoch(),wallet.nonce()));
        bytes memory signed=sigs(old,3);
        recoveryRotate(address(0x104),vm.addr(0x89012));
        uint256 nonce=wallet.nonce();
        vm.expectRevert();wallet.execTransaction(address(guard),0,old,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signed);
        bytes memory fresh=abi.encodeCall(guard.invalidateAuthorization,(guard.epoch(),nonce));
        reject(fresh,2);require(wallet.nonce()==nonce&&guard.epoch()==2);
        quorum(fresh);require(wallet.nonce()==nonce+1);
        assertRecoveryBalances(0);
    }
}
