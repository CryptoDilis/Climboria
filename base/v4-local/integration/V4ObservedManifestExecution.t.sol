// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4StagedGenesisAdmissionLocal} from "../src/V4StagedGenesisAdmissionLocal.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {V4OwnerConsentBootstrapLocal} from "../src/V4OwnerConsentBootstrapLocal.sol";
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

interface VmObservedManifestExecution is VmWitnessExecution {
    function roll(uint256) external;
    function getNonce(address) external view returns(uint64);
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
}
contract ObservedManifestStageFactory {
    function create(bytes32 plan) external returns(V4TransferGatedModularProvenanceLocal){
        require(block.chainid==31337);return new V4TransferGatedModularProvenanceLocal(plan);
    }
}
/// @dev Synthetic vector only, no RPC or broadcast. Off-chain Ed25519 seal admission is not on-chain source verification. EVM witness keys are synthetic Forge-only fixtures.
contract V4ObservedManifestExecutionTest {
    VmObservedManifestExecution constant vm=VmObservedManifestExecution(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant FACTORY=address(0xf131);
    address constant MARKETING=address(0x30001);
    uint256 constant START=100 days;
    uint256 constant CAP=8888888880000;
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    event log_named_bytes(string key,bytes val);
    V4OwnerConsentBootstrapLocal bootstrap;
    Safe wallet;
    V4TransferGatedSafeLocal guard;
    V4TransferGatedModularGenesisLocal token;
    V4BurnAwareLegacyReserveLocal reserve;
    V4TransferGatedModularProvenanceLocal stage;
    struct BootstrapTerms {
        address predicted;address source;address wallet;address guard;address singleton;
        address[5] owners;bytes code;bytes32 electorate;
    }
    function setupSafe(bytes32[4] memory context) private {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 k=i+1;k<3;++k)if(vm.addr(keys[i])>vm.addr(keys[k]))(keys[i],keys[k])=(keys[k],keys[i]);
        address[] memory voters=new address[](2);voters[0]=address(0x30005);voters[1]=address(0x30006);
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        BootstrapTerms memory x=bootstrapTerms(context);
        x.electorate=keccak256(abi.encode("CLIMB_V4_LOCAL_BOOTSTRAP_ELECTORATE_V1",voters,weights,uint256(2),uint256(1 days)));
        bytes32 plan=bootstrapPlan(x);
        V4OwnerConsentBootstrapLocal factory=new V4OwnerConsentBootstrapLocal(plan,voters,weights,2,1 days);
        require(address(factory)==x.predicted&&address(factory.voteSource())==x.source&&factory.electorateHash()==x.electorate);
        initialize(factory,x);
        bootstrap=factory;
    }
    function bootstrapTerms(bytes32[4] memory context) private returns(BootstrapTerms memory x){
        x.singleton=address(new Safe());
        address witnessFactory=address(new V4BurnAwareWitnessPolicyFactoryLocal());
        x.predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        x.source=vm.computeCreateAddress(x.predicted,1);
        x.wallet=vm.computeCreateAddress(x.predicted,2);
        x.guard=vm.computeCreateAddress(x.predicted,3);
        for(uint256 i;i<3;++i)x.owners[i]=vm.addr(keys[i]);
        x.owners[3]=vm.addr(0x45679);x.owners[4]=vm.addr(0x78901);
        address[3] memory witnesses=[vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
        x.code=abi.encodePacked(type(V4TransferGatedSafeLocal).creationCode,
            abi.encode(x.wallet,x.singleton,address(0x30002),x.source,witnessFactory,witnesses,context));
    }
    function bootstrapPlan(BootstrapTerms memory x) private view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_OWNER_CONSENT_SAFE_BOOTSTRAP_V1",uint256(31337),x.predicted,
            x.wallet,x.guard,x.singleton,x.singleton.codehash,x.owners,keccak256(x.code),x.electorate));
    }
    function initialize(V4OwnerConsentBootstrapLocal factory,BootstrapTerms memory x) private {
        bytes32 d=factory.consentDigest(START,START+1 hours);
        bytes[5] memory signatures;
        for(uint256 i;i<5;++i){
            uint256 key=i<3?keys[i]:(i==3?uint256(0x45679):uint256(0x78901));
            (uint8 v,bytes32 r,bytes32 s)=vm.sign(key,d);signatures[i]=abi.encodePacked(r,s,v);
        }
        bytes memory last=signatures[4];signatures[4]=hex"";
        vm.expectRevert();factory.deploy(x.singleton,x.singleton.codehash,x.owners,x.code,START,START+1 hours,signatures);
        require(factory.wallet()==address(0)&&factory.guard()==address(0)&&factory.record()==0);
        require(x.wallet.code.length==0&&x.guard.code.length==0);
        signatures[4]=last;
        (address w,address g)=factory.deploy(x.singleton,x.singleton.codehash,x.owners,x.code,START,START+1 hours,signatures);
        require(w==x.wallet&&g==x.guard&&factory.record()!=0);
        wallet=Safe(payable(w));guard=V4TransferGatedSafeLocal(g);guard.validateConfig();
        require(wallet.nonce()==0&&wallet.getThreshold()==3&&address(guard.source())==x.source);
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
        stage=ObservedManifestStageFactory(FACTORY).create(plan);require(address(stage)==predicted);
        token=V4TransferGatedModularGenesisLocal(stage.deploy(cfg,modules,hashes));
        require(address(token)==asset&&!token.burnEnabled()&&token.totalBurned()==0);
        vm.prank(MARKETING);vm.expectRevert();token.burn(1);
        assertLocked();
        emitObservation(commitment);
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
    function emitObservation(bytes32 commitment) private {
        V4StagedGenesisAdmissionLocal a=new V4StagedGenesisAdmissionLocal();
        V4StagedGenesisAdmissionLocal.Expected memory x;
        x.controller=address(guard);x.controllerHash=address(guard).codehash;
        x.wallet=address(wallet);x.ownersHash=keccak256(abi.encode(wallet.getOwners()));
        x.nonce=wallet.nonce();x.epoch=guard.epoch();x.stage=address(stage);
        x.plan=stage.expectedPlan();x.record=stage.record();x.asset=address(token);
        x.assetHash=address(token).codehash;x.manifest=token.manifest();
        x.marketing=MARKETING;x.team=address(0x30003);x.advisor=address(0x30004);
        x.legacyCommitment=commitment;x.calendar=START;
        bytes32 evidence=a.inspect(x);
        require(evidence!=0&&bootstrap.record()!=0&&!token.burnEnabled());
        emit log_named_bytes("V4_OBSERVED_EXPECTED_ABI",abi.encode(x));
        emit log_named_bytes("V4_OBSERVED_METADATA_ABI",abi.encode(address(bootstrap),bootstrap.record(),
            address(a),address(a).codehash,evidence,block.number,block.timestamp));
    }
    function testObservedManifestExecution() public {
        setupSafe([bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))]);
        vm.roll(123);
        ObservedManifestStageFactory template=new ObservedManifestStageFactory();
        vm.etch(FACTORY,address(template).code);vm.setNonce(FACTORY,1);
        address predicted=vm.computeCreateAddress(FACTORY,1);
        construct(predicted,vm.computeCreateAddress(predicted,1),bytes32(uint256(99)));
        require(token.burnEnabled()&&wallet.nonce()==1);
    }
}
