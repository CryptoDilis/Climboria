// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IV4CombinedStageReadOnly} from "./V4CombinedReadOnlyAdmissionProbe.sol";
import {V4TransferGatedModularGenesisLocal} from "../src/V4TransferGatedModularGenesisLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "../src/V4BurnAwareLegacyReserveLocal.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {V4CanonicalStakePrincipalLocal,V4CanonicalStakeRewardsLocal,IV4CanonicalStakeControl} from "../src/V4CanonicalStakingLocal.sol";
import {V4DistributionLocal} from "../src/V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4BoundVestingLocal} from "../src/V4BoundVestingLocal.sol";
import {V4VoteSourceLocal} from "../src/V4DaoAuthorizationLocal.sol";
interface ICombinedSuccessorReserveIdentity {
    function token() external view returns(address);
    function reserveId() external view returns(uint256);
}

/// @notice Test-only successor verifier candidate. Not installed in any controller.
/// @dev Trusts the exact independently compiled alternate stage runtime; no caller-selected pin.
contract V4CombinedSuccessorBindingVerifierExperiment {
    error InvalidStage();
    // Alternate stage runtime from verified combined CI 47653393811.
    bytes32 public constant PROVENANCE_RUNTIME_HASH = 0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e;
    function verify(address stage,bytes32 plan,bytes32 record,address controller,address marketing)
        external view returns(address asset,bytes32 h)
    {
        if(block.chainid!=31337||stage.codehash!=PROVENANCE_RUNTIME_HASH)revert InvalidStage();
        IV4CombinedStageReadOnly s=IV4CombinedStageReadOnly(stage);
        asset=address(s.token());h=asset.codehash;
        if(controller.code.length==0||asset.code.length==0||s.expectedToken()!=asset||s.expectedPlan()!=plan||
           s.controller()!=controller||s.controllerHash()!=controller.codehash||s.record()!=record||record==0||
           V4TransferGatedModularGenesisLocal(asset).marketing()!=marketing)revert InvalidStage();
        s.validate(asset,plan,record);
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        if(t.initialSupply()!=888888888000000||t.totalSupply()!=t.initialSupply()||t.totalBurned()!=0||
           t.burnEnabled()||t.controller()!=controller||t.controllerHash()!=controller.codehash||t.decimals()!=6||
           t.manifest()!=s.genesisManifest()||t.balanceOf(marketing)!=3111111108000||
           t.balanceOf(stage)!=0||t.balanceOf(asset)!=0)revert InvalidStage();
    }

    struct Roles {address controller;address marketing;address reviewer;Safe wallet;V4VoteSourceLocal source;}
    function allocation(uint256 i) public pure returns(uint256){
        if(i>=11)revert InvalidStage();
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
            177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function verifyReserve(address stage,address asset,address controller,uint256 i) external view returns(address a,bytes32 h){
        if(block.chainid!=31337||i>=11||stage.codehash!=PROVENANCE_RUNTIME_HASH||
           controller.code.length==0)revert InvalidStage();
        IV4CombinedStageReadOnly s=IV4CombinedStageReadOnly(stage);
        if(address(s.token())!=asset||s.controller()!=controller||s.controllerHash()!=controller.codehash||
           s.record()==0||s.tokenHash()!=asset.codehash)revert InvalidStage();
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        a=t.reserves(i);h=a.codehash;
        if(a.code.length==0||s.reserveAddress(i)!=a||s.reserveHash(i)!=h||t.balanceOf(a)!=allocation(i)||t.reserveAmount(i)!=allocation(i))revert InvalidStage();
        for(uint256 j;j<i;++j)if(a==t.reserves(j))revert InvalidStage();
        if(i==5||i==6){
            V4GovernancePaymentLocal v=V4GovernancePaymentLocal(a);
            if(address(v.control())!=controller||v.controlHash()!=controller.codehash||address(v.token())!=asset||v.pool()!=i)revert InvalidStage();
        }else if(i==1||i==2||i==8){
            V4DistributionLocal v=V4DistributionLocal(a);
            if(address(v.control())!=controller||v.controlHash()!=controller.codehash||address(v.token())!=asset||v.pool()!=i)revert InvalidStage();
        }else{
            if(ICombinedSuccessorReserveIdentity(a).token()!=asset||ICombinedSuccessorReserveIdentity(a).reserveId()!=i)revert InvalidStage();
        }
    }
    function verifyVesting(address a,uint256 p,Roles calldata r) external view returns(address b){
        if(block.chainid!=31337||(p!=7&&p!=9))revert InvalidStage();
        V4BoundVestingLocal v=V4BoundVestingLocal(a);b=v.beneficiary();
        if(address(v.control())!=r.controller||v.controlHash()!=r.controller.codehash||v.allocation()!=allocation(p)||
           v.reserveId()!=p||v.start()==0||v.start()>block.timestamp||uint160(b)<=0xffff||b.code.length!=0||
           r.wallet.isOwner(b)||b==r.marketing||b==r.reviewer||r.source.weight(b)!=0)revert InvalidStage();
    }

    function verifyLegacy(address a,address controller) external view {
        V4BurnAwareLegacyReserveLocal x=V4BurnAwareLegacyReserveLocal(a);
        if(block.chainid!=31337||x.active()||x.paid()!=0||x.tokenHash()!=0||x.commitment()==0||
           x.controller()!=controller||x.controllerHash()!=controller.codehash)revert InvalidStage();
    }
    // Construct the exact registry from authenticated provenance, not a caller-selected member list.
    // The helper retains no authority; only the provenance controller can request its registry.
    function createRegistry(address stage,address asset) external returns(V4SharedEvidenceLocal registry){
        if(block.chainid!=31337||stage.codehash!=PROVENANCE_RUNTIME_HASH)revert InvalidStage();
        IV4CombinedStageReadOnly p=IV4CombinedStageReadOnly(stage);
        if(p.controller()!=msg.sender||p.controllerHash()!=msg.sender.codehash||
           address(p.token())!=asset||p.tokenHash()!=asset.codehash||p.record()==0)revert InvalidStage();
        uint256[5] memory ids=[uint256(1),2,5,6,8];
        address[] memory members=new address[](5);
        for(uint256 i;i<5;++i){
            uint256 id=ids[i];address a=p.reserveAddress(id);
            if(a.code.length==0||a.codehash!=p.reserveHash(id)||
               V4TransferGatedModularGenesisLocal(asset).reserves(id)!=a)revert InvalidStage();
            members[i]=a;
        }
        registry=new V4SharedEvidenceLocal(asset,members);
    }
    // Creates exact compiled principal only; no retained authority or custody.
    function createStakePrincipal(address reserve,address asset,address controller) external returns(V4CanonicalStakePrincipalLocal p){
        V4CanonicalStakeRewardsLocal r=V4CanonicalStakeRewardsLocal(reserve);
        if(block.chainid!=31337||msg.sender!=controller||address(r.control())!=controller||
           r.controlHash()!=controller.codehash||address(r.token())!=asset||r.reserveId()!=0||
           r.ALLOCATION()!=allocation(0)||address(r.principal())!=address(0))revert InvalidStage();
        p=new V4CanonicalStakePrincipalLocal(IERC20(asset),r.start(),IV4CanonicalStakeControl(controller));
    }
}

interface ICombinedSuccessorExistingController {
    function wallet() external view returns(Safe);
    function reviewer() external view returns(address);
    function source() external view returns(V4VoteSourceLocal);
    function validateConfig() external view;
}
/// @notice Non-persistent constructor call used to exercise all read-only verifier paths.
/// @dev Not a binding operation; all temporary creations are discarded by eth_call.
contract V4CombinedSuccessorVerifierProbe {
    error InvalidStage();
    constructor(address stage,bytes32 plan,bytes32 record,address controller,address marketing){
        V4CombinedSuccessorBindingVerifierExperiment v=new V4CombinedSuccessorBindingVerifierExperiment();
        (address asset,bytes32 h)=v.verify(stage,plan,record,controller,marketing);
        if(h!=asset.codehash)revert InvalidStage();
        ICombinedSuccessorExistingController c=ICombinedSuccessorExistingController(controller);
        c.validateConfig();
        V4CombinedSuccessorBindingVerifierExperiment.Roles memory roles=
            V4CombinedSuccessorBindingVerifierExperiment.Roles(controller,marketing,c.reviewer(),c.wallet(),c.source());
        address[11] memory reserves;
        for(uint256 i;i<11;++i){
            (address a,bytes32 rh)=v.verifyReserve(stage,asset,controller,i);
            if(a.codehash!=rh)revert InvalidStage();
            reserves[i]=a;
        }
        address team=v.verifyVesting(reserves[7],7,roles);
        address advisor=v.verifyVesting(reserves[9],9,roles);
        if(team==advisor)revert InvalidStage();
        v.verifyLegacy(reserves[10],controller);
    }
}
