// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4BurnAwareEpochWitnessVerifierLocal} from "./V4BurnAwareEpochWitnessVerifierLocal.sol";
import {V4BurnAwareWitnessPolicyFactoryLocal} from "./V4BurnAwareWitnessPolicyFactoryLocal.sol";
import {V4BurnAwareWitnessPolicyLocal} from "./V4BurnAwareWitnessPolicyLocal.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";
import {V4DistributionLocal} from "./V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "./V4SharedEvidenceLocal.sol";
import {V4GovernancePaymentLocal} from "./V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "./V4MilestoneLocal.sol";
import {V4TransferGatedModularBindingVerifierLocal} from "./V4TransferGatedModularBindingVerifierLocal.sol";
import {V4CanonicalStakeRewardsLocal} from "./V4CanonicalStakingLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "./V4DaoAuthorizationLocal.sol";

interface ITransferGatedSafeAsset {
    function totalSupply() external view returns(uint256);
    function enableBurn() external;
    function burnEnabled() external view returns(bool);
    function balanceOf(address) external view returns(uint256);
    function reserves(uint256) external view returns(address);
}
/// @notice Burn-aware witness-enforced local modular Safe controller candidate; no production authority.
contract V4TransferGatedSafeLocal is V4LocalEpochGuard {
    bytes32 public constant WITNESS_FACTORY_RUNTIME_HASH = 0xd79761abdfd5e6cffa78f63f617424658fe4584d46483d72a815524a4a1629ea;
    V4BurnAwareEpochWitnessVerifierLocal public immutable epochVerifier;
    bytes32 public immutable epochVerifierHash;
    V4BurnAwareWitnessPolicyLocal public immutable witnessPolicy;
    bytes32 public immutable witnessPolicyHash;
    address[3] private witnessKeys;
    bytes32[4] private witnessContext;
    ITransferGatedSafeAsset public token;
    bytes32 public tokenHash;
    address public genesisStage;
    bytes32 public genesisManifest;
    V4TransferGatedModularBindingVerifierLocal public immutable stageVerifier;
    bytes32 public immutable stageVerifierHash;
    V4SharedEvidenceLocal private shared;
    bytes32 public registryHash;
    address public immutable reviewer;
    V4VoteSourceLocal public immutable source;
    bytes32 public immutable sourceHash;
    address public marketing;
    address public teamBeneficiary;
    address public advisorBeneficiary;
    mapping(uint256=>address) public vault;
    mapping(uint256=>bytes32) public vaultHash;
    mapping(uint256=>address) public reserveAddress;
    mapping(uint256=>bytes32) public reserveHash;
    mapping(address=>uint256) public expenseContext;
    bytes32 public milestoneHash;
    bytes32 public daoHash;
    bool private binding;
    struct GenesisBinding {address stage;bytes32 plan;bytes32 record;address marketing;uint256 from;uint256 until;}
    struct Schedule {uint256 epoch;uint256 ready;uint8 state;}
    mapping(bytes32=>Schedule) public schedules;
    Schedule public legacySchedule;
    event Scheduled(bytes32 indexed id,uint256 epoch,uint256 ready);
    event Cancelled(bytes32 indexed id);
    event Executed(bytes32 indexed id);
    constructor(Safe w,address implementation,address r,V4VoteSourceLocal s,address factory,address[3] memory keys,bytes32[4] memory context) V4LocalEpochGuard(w,implementation){
        if(uint160(r)<=0xffff||r.code.length!=0||address(s).code.length==0||s.weight(r)!=0)revert InvalidConfig();
        reviewer=r;source=s;sourceHash=address(s).codehash;
        V4TransferGatedModularBindingVerifierLocal v=new V4TransferGatedModularBindingVerifierLocal();
        stageVerifier=v;stageVerifierHash=address(v).codehash;
        if(factory.codehash!=WITNESS_FACTORY_RUNTIME_HASH)revert InvalidConfig();
        for(uint256 i;i<3;++i){
            if(uint160(keys[i])<=0xffff||keys[i].code.length!=0||keys[i]==r||s.weight(keys[i])!=0)revert InvalidConfig();
            for(uint256 j;j<i;++j)if(keys[i]==keys[j])revert InvalidConfig();
        }
        for(uint256 i;i<4;++i)if(context[i]==0)revert InvalidConfig();
        witnessKeys=keys;witnessContext=context;
        bytes32 expected=keccak256(abi.encode("CLIMB_V4_LOCAL_BURN_AWARE_WITNESS_POLICY_V1",uint256(31337),address(this),keys,context));
        V4BurnAwareWitnessPolicyLocal p=V4BurnAwareWitnessPolicyFactoryLocal(factory).create(expected);
        witnessPolicy=p;witnessPolicyHash=address(p).codehash;
        V4BurnAwareEpochWitnessVerifierLocal e=new V4BurnAwareEpochWitnessVerifierLocal();
        epochVerifier=e;epochVerifierHash=address(e).codehash;
    }
    function _id(uint256 i) private pure returns(uint256){return i==0?1:i==1?2:i==2?5:i==3?6:8;}
    function _roles() private view {
        if(address(source).codehash!=sourceHash||reviewer.code.length!=0)revert InvalidConfig();
    }
    function _bound() private view {
        _roles();
        if(address(stageVerifier).codehash!=stageVerifierHash||address(token)==address(0)||address(token).codehash!=tokenHash||address(shared).codehash!=registryHash)revert InvalidConfig();
        for(uint256 i;i<11;++i){
            address a=reserveAddress[i];
            if(a!=token.reserves(i)||a.codehash!=reserveHash[i])revert InvalidConfig();
        }
        if(!binding){
            V4CanonicalStakeRewardsLocal(reserveAddress[0]).checkPins();
            if(address(V4GovernancePaymentLocal(vault[5]).milestone()).codehash!=milestoneHash||
               address(V4GovernancePaymentLocal(vault[6]).dao()).codehash!=daoHash)revert InvalidConfig();
        }
    }
    function registry() external view returns(V4SharedEvidenceLocal){_bound();return shared;}
    function _signed(uint256 from,uint256 until) private view {
        validateConfig();_roles();_authorizationWindow(from,until);
        if(!transactionActive||binding)revert Forbidden();
    }
    function bindGenesis(GenesisBinding calldata x) external onlyWallet {
        _signed(x.from,x.until);
        address m=x.marketing;
        (address asset,bytes32 expectedHash)=_validateStage(x.stage,x.plan,x.record,m);
        if(address(token)!=address(0)||asset.code.length==0||asset.codehash!=expectedHash||pending.digest!=0||
           uint160(m)<=0xffff||m.code.length!=0||wallet.isOwner(m)||m==reviewer||source.weight(m)!=0)revert Forbidden();
        address[] memory owners=wallet.getOwners();
        for(uint256 i;i<5;++i)if(owners[i]==reviewer||source.weight(owners[i])!=0)revert Forbidden();
        binding=true;token=ITransferGatedSafeAsset(asset);tokenHash=expectedHash;marketing=m;
        genesisStage=x.stage;genesisManifest=x.record;
        if(token.totalSupply()!=888888888000000||token.balanceOf(m)!=3111111108000)revert InvalidConfig();
        for(uint256 i;i<11;++i){
            (address a,bytes32 h)=stageVerifier.verifyReserve(x.stage,asset,address(this),i);
            reserveAddress[i]=a;reserveHash[i]=h;
        }
        V4TransferGatedModularBindingVerifierLocal.Roles memory roles=V4TransferGatedModularBindingVerifierLocal.Roles(address(this),m,reviewer,wallet,source);
        teamBeneficiary=stageVerifier.verifyVesting(reserveAddress[7],7,roles);
        advisorBeneficiary=stageVerifier.verifyVesting(reserveAddress[9],9,roles);
        if(teamBeneficiary==advisorBeneficiary)revert InvalidConfig();
        stageVerifier.verifyLegacy(reserveAddress[10],address(this));
        for(uint256 i;i<5;++i){
            uint256 p=_id(i);vault[p]=reserveAddress[p];vaultHash[p]=reserveHash[p];
        }
        shared=stageVerifier.createRegistry(x.stage,asset);registryHash=address(shared).codehash;
        V4GovernancePaymentLocal(vault[5]).bind(reviewer,source,1000);
        V4GovernancePaymentLocal(vault[6]).bind(reviewer,source,1000);
        milestoneHash=address(V4GovernancePaymentLocal(vault[5]).milestone()).codehash;
        daoHash=address(V4GovernancePaymentLocal(vault[6]).dao()).codehash;
        V4CanonicalStakeRewardsLocal(reserveAddress[0]).bind(stageVerifier.createStakePrincipal(reserveAddress[0],asset,address(this)));
        binding=false;_bound();
        _checkWitnessPolicy();witnessPolicy.bind(witnessKeys,witnessContext);
        // Enable holder transfers and burns only after all binding and witness admission checks succeeded.
        // Any failure reverts the entire actual Safe transaction.
        token.enableBurn();
        if(!token.burnEnabled())revert InvalidConfig();
    }
    function vestingReleaseAllowed(address b) external view returns(bool){
        validateConfig();_bound();
        return !binding&&!transactionActive&&b.code.length==0&&!wallet.isOwner(b)&&
            ((msg.sender==reserveAddress[7]&&b==teamBeneficiary)||(msg.sender==reserveAddress[9]&&b==advisorBeneficiary));
    }
    function _validateStage(address stage,bytes32 plan,bytes32 record,address m) private view returns(address asset,bytes32 h){
        if(address(stageVerifier).codehash!=stageVerifierHash)revert InvalidConfig();
        return stageVerifier.verify(stage,plan,record,address(this),m);
    }
    function _isWitness(address a) private view returns(bool){return a==witnessKeys[0]||a==witnessKeys[1]||a==witnessKeys[2];}
    function recipientAllowed(address a) external view returns(bool){return !_isWitness(a)&&_eligible(a);}
    function witnessAllowed(address a) external view returns(bool){return _isWitness(a)&&_eligible(a);}
    function _eligible(address a) private view returns(bool){
        validateConfig();_bound();
        if(binding||uint160(a)<=0xffff||a.code.length!=0||wallet.isOwner(a)||a==marketing||a==reviewer||a==teamBeneficiary||a==advisorBeneficiary||source.weight(a)!=0||
           a==address(wallet)||a==singleton||a==address(this)||a==address(token)||a==address(shared)||expenseContext[a]%2!=0||
           (pending.digest!=0&&a==pending.newOwner))return false;
        for(uint256 i;i<11;++i)if(a==token.reserves(i))return false;
        return true;
    }
    function schedule(uint256 pool,bytes32 action,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        if((pool!=0&&pool!=5&&pool!=6)||action==0||expected!=epoch)revert Forbidden();
        if(pool==0&&V4CanonicalStakeRewardsLocal(reserveAddress[0]).approvalUntil(action)<=block.timestamp+2 days)revert Forbidden();
        bytes32 id=keccak256(abi.encode(pool,action));
        if(schedules[id].state!=0)revert Forbidden();
        schedules[id]=Schedule(epoch,block.timestamp+2 days,1);emit Scheduled(id,epoch,block.timestamp+2 days);
    }
    function cancel(uint256 pool,bytes32 action,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        bytes32 id=keccak256(abi.encode(pool,action));
        if(expected!=epoch||schedules[id].state!=1)revert Forbidden();
        schedules[id].state=2;emit Cancelled(id);
    }
    function _execute(uint256 pool,bytes32 action,uint256 expected) private {
        bytes32 id=keccak256(abi.encode(pool,action));Schedule storage s=schedules[id];
        if(expected!=epoch||s.epoch!=epoch||s.state!=1||block.timestamp<s.ready)revert Forbidden();
        s.state=3;emit Executed(id);
    }
    function authorizeStaking(uint256 month,uint256 budget,uint256 total,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        V4CanonicalStakeRewardsLocal r=V4CanonicalStakeRewardsLocal(reserveAddress[0]);
        _execute(0,r.digest(month,budget,total,expected),expected);
        r.authorize(month,budget,total,expected);
    }
    function payMilestone(V4MilestoneLocal.Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        V4GovernancePaymentLocal v=V4GovernancePaymentLocal(vault[5]);
        _execute(5,v.milestone().digest(x),x.epoch);v.payMilestone(x);
    }
    function payDao(V4DaoAuthorizationLocal.Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        V4GovernancePaymentLocal v=V4GovernancePaymentLocal(vault[6]);
        _execute(6,v.dao().digest(x),x.epoch);v.payDao(x);
    }
    function proposeDistribution(uint256 pool,address recipient,uint256 amount,bytes32 evidence,uint256 month,bytes32 salt,uint256 context,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        if(expected!=epoch||(pool!=1&&pool!=2&&pool!=8))revert Forbidden();
        V4DistributionLocal(vault[pool]).propose(recipient,amount,evidence,month,salt,context);
    }
    function cancelDistribution(uint256 pool,bytes32 id,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        if(expected!=epoch||(pool!=1&&pool!=2&&pool!=8))revert Forbidden();
        V4DistributionLocal(vault[pool]).cancel(id);
    }
    function _checkWitnessPolicy() private view {
        if(address(witnessPolicy).codehash!=witnessPolicyHash||address(epochVerifier).codehash!=epochVerifierHash)revert InvalidConfig();
    }
    // Separate typed selector and state; pool 10 remains excluded from ordinary payments.
    function legacyAction(V4BurnAwareLegacyReserveLocal.Terms calldata t,uint256 expected,uint256 from,uint256 until,bool execute,bytes32[9] calldata packed) external onlyWallet {
        _signed(from,until);_bound();
        if(expected!=epoch||pending.digest!=0)revert Forbidden();
        V4BurnAwareLegacyReserveLocal r=V4BurnAwareLegacyReserveLocal(reserveAddress[10]);
        _checkWitnessPolicy();
        Schedule memory q=legacySchedule;
        if(execute){
            if(q.state!=1||q.epoch!=epoch||block.timestamp<q.ready||block.timestamp>=q.ready+WINDOW)revert Forbidden();
            if(!epochVerifier.verify(witnessPolicy,t,from,until,packed))revert Forbidden();
            legacySchedule.state=3;r.activate(t);
            emit Executed(r.commitment());
        }else{
            for(uint256 i;i<9;++i)if(packed[i]!=0)revert Forbidden();
            if(q.state>=2||(q.state==1&&q.epoch==epoch&&block.timestamp<q.ready+WINDOW)||
               t.opensAt<=block.timestamp+DELAY)revert Forbidden();
            r.checkTerms(t);
            legacySchedule=Schedule(epoch,block.timestamp+DELAY,1);
            emit Scheduled(r.commitment(),epoch,block.timestamp+DELAY);
        }
    }
    function cancelLegacy(uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        if(expected!=epoch||legacySchedule.state!=1)revert Forbidden();
        legacySchedule.state=2;
        emit Cancelled(V4BurnAwareLegacyReserveLocal(reserveAddress[10]).commitment());
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){
        _roles();if(address(token)!=address(0))_bound();
        return !binding&&!_isWitness(a)&&a!=reviewer&&a!=marketing&&a!=teamBeneficiary&&a!=advisorBeneficiary&&source.weight(a)==0;
    }
    function _onNomination(address a) internal override {
        _mark(a);_mark(pending.oldOwner);
    }
    function _mark(address a) private {uint256 c=expenseContext[a];expenseContext[a]=c+1+c%2;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        if(binding)return false;
        if(address(token)==address(0))return selector==this.bindGenesis.selector&&len==196;
        return ((selector==this.schedule.selector||selector==this.cancel.selector||selector==this.cancelDistribution.selector)&&len==164)||
            (selector==this.payMilestone.selector&&len==324)||(selector==this.payDao.selector&&len==292)||
            (selector==this.proposeDistribution.selector&&len==324)||(selector==this.authorizeStaking.selector&&len==196)||
            (selector==this.legacyAction.selector&&len==644)||(selector==this.cancelLegacy.selector&&len==100);
    }
}
