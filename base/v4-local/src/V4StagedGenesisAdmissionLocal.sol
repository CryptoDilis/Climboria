// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4TransferGatedSafeLocal} from "./V4TransferGatedSafeLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "./V4TransferGatedModularGenesisLocal.sol";
import {V4TransferGatedModularProvenanceLocal} from "./V4TransferGatedModularProvenanceLocal.sol";
import {V4TransferGatedModularBindingVerifierLocal} from "./V4TransferGatedModularBindingVerifierLocal.sol";
import {V4BoundVestingLocal} from "./V4BoundVestingLocal.sol";
import {V4DistributionLocal} from "./V4DistributionLocal.sol";
import {V4CanonicalStakeRewardsLocal} from "./V4CanonicalStakingLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";

/// @notice Read-only local staged genesis admission evidence. Never authorizes binding.
/// @dev Expected values must come from an independently authenticated plan/observation.
/// Does not prove source finality, owner independence, or future transaction ordering.
contract V4StagedGenesisAdmissionLocal {
    error Denied();
    bytes32 public constant STAGE_RUNTIME_HASH = 0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199;
    struct Expected {
        address controller;bytes32 controllerHash;
        address wallet;bytes32 ownersHash;uint256 nonce;uint256 epoch;
        address stage;bytes32 plan;bytes32 record;
        address asset;bytes32 assetHash;bytes32 manifest;
        address marketing;address team;address advisor;bytes32 legacyCommitment;
        uint256 calendar;
    }
    function inspect(Expected calldata x) external view returns(bytes32 evidence){
        if(block.chainid!=31337||x.controller.code.length==0||x.controller.codehash!=x.controllerHash||
           x.stage.codehash!=STAGE_RUNTIME_HASH||x.asset.code.length==0||x.asset.codehash!=x.assetHash||
           x.calendar==0||x.calendar>block.timestamp||x.plan==0||x.record==0||x.manifest==0)revert Denied();
        V4TransferGatedSafeLocal c=V4TransferGatedSafeLocal(x.controller);
        _custody(c,x);
        V4TransferGatedModularBindingVerifierLocal v=c.stageVerifier();
        if(address(v).codehash!=c.stageVerifierHash())revert Denied();
        (address asset,bytes32 h)=v.verify(x.stage,x.plan,x.record,x.controller,x.marketing);
        if(asset!=x.asset||h!=x.assetHash)revert Denied();
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        if(t.manifest()!=x.manifest||t.balanceOf(x.marketing)!=3111111108000||
           t.balanceOf(x.stage)!=0||t.balanceOf(asset)!=0)revert Denied();
        _reserves(v,c,t,x);
        return keccak256(abi.encode("CLIMB_V4_LOCAL_STAGED_ADMISSION_EVIDENCE_V1",block.chainid,address(this),x));
    }
    function _custody(V4TransferGatedSafeLocal c,Expected calldata x) private view {
        c.validateConfig();
        Safe w=c.wallet();
        (bytes32 pending,,,,)=c.pending();
        if(address(w)!=x.wallet||w.nonce()!=x.nonce||c.epoch()!=x.epoch||
           keccak256(abi.encode(w.getOwners()))!=x.ownersHash||pending!=0||c.transactionActive()||
           address(c.token())!=address(0)||address(c.witnessPolicy().attestation())!=address(0))revert Denied();
        if(uint160(x.marketing)<=0xffff||x.marketing.code.length!=0||w.isOwner(x.marketing)||
           x.marketing==c.reviewer()||c.source().weight(x.marketing)!=0)revert Denied();
    }
    function _reserves(V4TransferGatedModularBindingVerifierLocal v,V4TransferGatedSafeLocal c,
        V4TransferGatedModularGenesisLocal t,Expected calldata x) private view {
        for(uint256 i;i<11;++i){
            (address a,bytes32 h)=v.verifyReserve(x.stage,x.asset,x.controller,i);
            if(a!=t.reserves(i)||h!=a.codehash)revert Denied();
            if(i==0&&V4CanonicalStakeRewardsLocal(a).start()!=x.calendar)revert Denied();
            if((i==1||i==2||i==8)&&V4DistributionLocal(a).start()!=x.calendar)revert Denied();
            if((i==7||i==9)&&V4BoundVestingLocal(a).start()!=x.calendar)revert Denied();
        }
        V4TransferGatedModularBindingVerifierLocal.Roles memory roles=
            V4TransferGatedModularBindingVerifierLocal.Roles(x.controller,x.marketing,c.reviewer(),c.wallet(),c.source());
        if(v.verifyVesting(t.reserves(7),7,roles)!=x.team||
           v.verifyVesting(t.reserves(9),9,roles)!=x.advisor||x.team==x.advisor)revert Denied();
        v.verifyLegacy(t.reserves(10),x.controller);
        if(V4BurnAwareLegacyReserveLocal(t.reserves(10)).commitment()!=x.legacyCommitment||x.legacyCommitment==0)revert Denied();
    }
}
