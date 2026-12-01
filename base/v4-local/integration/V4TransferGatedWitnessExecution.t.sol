// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4BurnAwareWitnessPolicyFactoryLocal} from "../src/V4BurnAwareWitnessPolicyFactoryLocal.sol";
import {V4TransferGatedSafeLocal} from "../src/V4TransferGatedSafeLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "../src/V4TransferGatedModularGenesisLocal.sol";
import {V4TransferGatedModularProvenanceLocal} from "../src/V4TransferGatedModularProvenanceLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "../src/V4BurnAwareLegacyReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
import {V4VoteSourceLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {IModularFactoryLocal,V4ModularStakeFactoryLocal,V4ModularDistributionFactoryLocal,V4ModularGovernanceFactoryLocal} from "../src/V4ModularFactoriesLocal.sol";
import {V4ModularBurnAwareLegacyFactoryLocal} from "../src/V4ModularBurnAwareLegacyFactoryLocal.sol";
import {VmWitnessExecution} from "./V4LegacyWitnessedExecution.t.sol";

interface VmTransferGatedWitnessExecution is VmWitnessExecution {
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
}
contract TransferGatedWitnessStageFactory {
    function create(bytes32 plan) external returns(V4TransferGatedModularProvenanceLocal){
        require(block.chainid==31337);return new V4TransferGatedModularProvenanceLocal(plan);
    }
}
/// @dev Synthetic vector only, no RPC or broadcast. Off-chain Ed25519 seal admission is not on-chain source verification. EVM witness keys are synthetic Forge-only fixtures.
contract V4TransferGatedWitnessExecutionTest {
    VmTransferGatedWitnessExecution constant vm=VmTransferGatedWitnessExecution(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant FACTORY=address(0xf129);
    address constant MARKETING=address(0x30001);
    uint256 constant START=100 days;
    uint256 constant CAP=8888888880000;
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;
    V4TransferGatedSafeLocal guard;
    V4TransferGatedModularGenesisLocal token;
    V4BurnAwareLegacyReserveLocal reserve;
    V4TransferGatedModularProvenanceLocal stage;
    function setupSafe(bytes32[4] memory context) private {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 k=i+1;k<3;++k)if(vm.addr(keys[i])>vm.addr(keys[k]))(keys[i],keys[k])=(keys[k],keys[i]);
        address[] memory voters=new address[](2);voters[0]=address(0x30005);voters[1]=address(0x30006);
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        V4VoteSourceLocal source=new V4VoteSourceLocal(voters,weights,2,1 days);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        address[3] memory witnesses=[vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
        guard=new V4TransferGatedSafeLocal(wallet,address(singleton),address(0x30002),source,address(new V4BurnAwareWitnessPolicyFactoryLocal()),witnesses,context);
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
    }
    function sigs(address target,bytes memory data,uint256 n) private returns(bytes memory out){
        bytes32 h=wallet.getTransactionHash(target,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<n;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);out=abi.encodePacked(out,r,s,v);}
    }
    function exec(address target,bytes memory data,bytes memory signatures) private returns(bool){
        return wallet.execTransaction(target,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function reject(address target,bytes memory data,uint256 n) private {
        bytes memory signatures=sigs(target,data,n);vm.expectRevert();exec(target,data,signatures);
    }
    function quorum(bytes memory data) private {require(exec(address(guard),data,sigs(address(guard),data,3)));}
    function claimRow(string memory j,string memory p) private pure returns(V4LegacyClaimLocal.Claim memory x,bytes32[] memory proof){
        x=V4LegacyClaimLocal.Claim(vm.parseJsonBytes32(j,string.concat(p,".sourceId")),
            uint64(vm.parseJsonUint(j,string.concat(p,".acquiredSlot"))),
            vm.parseJsonAddress(j,string.concat(p,".destination")),vm.parseJsonUint(j,string.concat(p,".amountRaw")));
        proof=vm.parseJsonBytes32Array(j,string.concat(p,".proof"));
    }
    function construct(address predicted,address asset,bytes32 commitment) private {
        address[4] memory modules=[address(new V4ModularStakeFactoryLocal()),address(new V4ModularDistributionFactoryLocal()),
            address(new V4ModularGovernanceFactoryLocal()),address(new V4ModularBurnAwareLegacyFactoryLocal())];
        bytes32[4] memory hashes;for(uint256 i;i<4;++i)hashes[i]=modules[i].codehash;
        IModularFactoryLocal.Config memory cfg=IModularFactoryLocal.Config(address(guard),MARKETING,address(0x30003),address(0x30004),
            [address(0),address(0),address(0)],commitment);
        bytes32 plan=keccak256(abi.encode("CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_PLAN_V1",uint256(31337),
            predicted,asset,cfg,address(guard).codehash,modules,hashes));
        stage=TransferGatedWitnessStageFactory(FACTORY).create(plan);require(address(stage)==predicted);
        token=V4TransferGatedModularGenesisLocal(stage.deploy(cfg,modules,hashes));
        require(address(token)==asset&&!token.burnEnabled()&&token.totalBurned()==0);
        vm.prank(MARKETING);vm.expectRevert();token.burn(1);
        assertLocked();
        V4TransferGatedSafeLocal.GenesisBinding memory x=V4TransferGatedSafeLocal.GenesisBinding(address(stage),plan,stage.record(),MARKETING,START,START+1 hours);
        bytes memory data=abi.encodeCall(guard.bindGenesis,(x));reject(address(guard),data,2);assertLocked();quorum(data);
        require(token.burnEnabled()&&token.initialSupply()==888888888000000);
    }
    function assertLocked() private {
        address sealedReserve=token.reserves(4);
        address recipient=address(0x30007);
        require(!token.burnEnabled()&&token.totalBurned()==0&&wallet.nonce()==0);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(recipient,1);
        vm.prank(MARKETING);vm.expectRevert();token.transfer(sealedReserve,1);
        vm.prank(MARKETING);token.approve(recipient,1);
        vm.prank(recipient);vm.expectRevert();token.transferFrom(MARKETING,sealedReserve,1);
        require(token.allowance(MARKETING,recipient)==1&&token.balanceOf(recipient)==0);
        vm.prank(MARKETING);token.approve(recipient,0);
        require(token.balanceOf(MARKETING)==3111111108000);
        for(uint256 i;i<11;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
    }
    function deploy(string memory j) private returns(V4BurnAwareLegacyReserveLocal.Terms memory t){
        bytes32[4] memory context=[vm.parseJsonBytes32(j,".sourceDomain"),vm.parseJsonBytes32(j,".campaign"),
            vm.parseJsonBytes32(j,".eligibilityCommitment"),vm.parseJsonBytes32(j,".reservationCheckpoint")];
        setupSafe(context);
        TransferGatedWitnessStageFactory template=new TransferGatedWitnessStageFactory();
        vm.etch(FACTORY,address(template).code);vm.setNonce(FACTORY,1);
        address predicted=vm.computeCreateAddress(FACTORY,1);address asset=vm.computeCreateAddress(predicted,1);
        address instance=vm.computeCreateAddress(asset,11);
        require(predicted==vm.parseJsonAddress(j,".stage")&&asset==vm.parseJsonAddress(j,".asset")&&instance==vm.parseJsonAddress(j,".instance"));
        t=V4BurnAwareLegacyReserveLocal.Terms(vm.parseJsonBytes32(j,".root"),vm.parseJsonBytes32(j,".manifest"),
            vm.parseJsonBytes32(j,".sealId"),uint64(vm.parseJsonUint(j,".cutoff")),
            START+8 days,START+20 days,vm.parseJsonUint(j,".budget"));
        require(t.budget==100);
        bytes32 commitment=keccak256(abi.encode("CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",uint256(31337),instance,asset,t));
        construct(predicted,asset,commitment);
        require(guard.witnessPolicy().attestation().contextHash()==keccak256(abi.encode("CLIMB_V4_LOCAL_WITNESS_CONTEXT_V1",context)));
        reserve=V4BurnAwareLegacyReserveLocal(token.reserves(10));
        require(address(reserve)==instance&&token.balanceOf(instance)==CAP&&guard.vault(10)==address(0));
    }
    function action(V4BurnAwareLegacyReserveLocal.Terms memory t,bool execute,bytes32[9] memory packed) private view returns(bytes memory){
        return abi.encodeCall(guard.legacyAction,(t,guard.epoch(),block.timestamp,block.timestamp+1 hours,execute,packed));
    }
    function signWitness(bytes32 d) private returns(bytes32[9] memory out){
        uint256[3] memory witnessKeys=[uint256(0x45678),uint256(0x56789),uint256(0x67890)];
        for(uint256 i;i<3;++i){
            (uint8 v,bytes32 r,bytes32 x)=vm.sign(witnessKeys[i],d);
            out[i*3]=r;out[i*3+1]=x;out[i*3+2]=bytes32(uint256(v));
        }
    }
    function signed(V4BurnAwareLegacyReserveLocal.Terms memory t) private returns(bytes32[9] memory){
        (uint256 e,uint256 ready,)=guard.legacySchedule();
        return signWitness(guard.epochVerifier().digest(guard.witnessPolicy().attestation(),t.sealId,e,ready,block.timestamp,block.timestamp+1 hours));
    }
    function activate(V4BurnAwareLegacyReserveLocal.Terms memory t) private {
        bytes32[9] memory empty;
        reject(address(guard),action(t,true,empty),3);reject(address(guard),action(t,false,empty),2);
        reject(address(reserve),abi.encodeCall(reserve.activate,(t)),3);
        vm.expectRevert();reserve.activate(t);
        quorum(action(t,false,empty));vm.prank(MARKETING);token.burn(20);
        vm.warp(START+2 days-1);reject(address(guard),action(t,true,signed(t)),3);
        vm.warp(START+2 days);
        bytes32[9] memory good=signed(t);
        reject(address(guard),action(t,true,empty),3);reject(address(guard),action(t,true,good),2);
        bytes32[9] memory old=signWitness(guard.witnessPolicy().attestation().digest(t.sealId));
        reject(address(guard),action(t,true,old),3);
        bytes32[9] memory weak=signed(t);weak[6]=0;weak[7]=0;weak[8]=0;
        reject(address(guard),action(t,true,weak),3);
        V4BurnAwareLegacyReserveLocal.Terms memory bad=V4BurnAwareLegacyReserveLocal.Terms(
            t.root,t.manifest,bytes32(uint256(t.sealId)^1),t.cutoff,t.opensAt,t.closesAt,t.budget);
        reject(address(guard),action(bad,true,signed(bad)),3);
        vm.warp(block.timestamp+1);reject(address(guard),action(t,true,good),3);
        good=signed(t);vm.prank(MARKETING);token.burn(30);quorum(action(t,true,good));reject(address(guard),action(t,true,good),3);
    }
    function assertSeparatedRoles(address a,address b) private {
        uint256[3] memory ws=[uint256(0x45678),uint256(0x56789),uint256(0x67890)];
        uint256[3] memory pools=[uint256(1),uint256(2),uint256(8)];
        for(uint256 i;i<3;++i){
            address w=vm.addr(ws[i]);
            require(guard.witnessAllowed(w)&&!guard.recipientAllowed(w)&&token.balanceOf(w)==0);
            for(uint256 k;k<3;++k){
                uint256 p=pools[k];
                reject(address(guard),abi.encodeCall(guard.proposeDistribution,(p,w,10,bytes32(uint256(100+i)),p==8?1:0,bytes32(uint256(200+i)),0,guard.epoch(),block.timestamp,block.timestamp+1 hours)),3);
            }
        }
        require(guard.recipientAllowed(a)&&guard.recipientAllowed(b)&&!guard.witnessAllowed(a)&&!guard.witnessAllowed(b));
    }
    function testTransferGatedWitnessExecution() public {
        string memory j=vm.envString("V4_TRANSFER_GATED_WITNESSED_VECTOR");
        V4BurnAwareLegacyReserveLocal.Terms memory t=deploy(j);
        (V4LegacyClaimLocal.Claim memory a,bytes32[] memory pa)=claimRow(j,".a");
        (V4LegacyClaimLocal.Claim memory b,bytes32[] memory pb)=claimRow(j,".b");
        require(a.amount+b.amount==100&&a.destination!=b.destination&&a.sourceId!=b.sourceId);
        assertSeparatedRoles(a.destination,b.destination);
        // Exercise normal holder movement after authenticated binding, with exact net-zero transfer.
        address recipient=address(0x30007);
        vm.prank(MARKETING);token.approve(recipient,10);
        vm.prank(recipient);require(token.transferFrom(MARKETING,recipient,10));
        vm.prank(recipient);require(token.transfer(MARKETING,10));
        require(token.balanceOf(recipient)==0&&token.allowance(MARKETING,recipient)==0);
        vm.prank(MARKETING);token.burn(10);
        vm.expectRevert();reserve.claim(a,pa);activate(t);
        assertSeparatedRoles(a.destination,b.destination);
        vm.expectRevert();reserve.claim(a,pa);vm.warp(START+8 days);
        vm.expectRevert();reserve.claim(a,pb);vm.prank(b.destination);reserve.claim(a,pa);
        vm.expectRevert();reserve.claim(a,pa);reserve.claim(b,pb);
        require(reserve.paid()==100&&reserve.consumed(a.sourceId)&&reserve.consumed(b.sourceId));
        require(token.balanceOf(a.destination)==a.amount&&token.balanceOf(b.destination)==b.amount);
        vm.prank(a.destination);token.burn(1);
        vm.prank(b.destination);token.burn(2);
        require(token.balanceOf(a.destination)==a.amount-1&&token.balanceOf(b.destination)==b.amount-2);
        require(token.balanceOf(address(reserve))==CAP-100&&token.totalBurned()==63&&token.totalSupply()==token.initialSupply()-63);
        require(token.initialSupply()==888888888000000);
        vm.expectRevert();reserve.claim(a,pa);
        stage.validate(address(token),stage.expectedPlan(),stage.record());
        for(uint256 i;i<10;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        require(token.balanceOf(MARKETING)==3111111108000-60&&guard.registry().memberCount()==5);
    }
}
