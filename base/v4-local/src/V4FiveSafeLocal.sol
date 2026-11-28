// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";
import {V4DistributionLocal,IV4DistributionControl} from "./V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "./V4SharedEvidenceLocal.sol";
import {V4GovernancePaymentLocal} from "./V4GovernancePaymentLocal.sol";
import {V4MilestoneLocal} from "./V4MilestoneLocal.sol";
import {V4FiveStageVerifierLocal} from "./V4FiveStageVerifierLocal.sol";
import {V4BoundVestingLocal} from "./V4BoundVestingLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "./V4DaoAuthorizationLocal.sol";

interface ISealedIdentity {
    function token() external view returns(address);
    function reserveId() external view returns(uint256);
}
interface IFiveAsset {
    function totalSupply() external view returns(uint256);
    function balanceOf(address) external view returns(uint256);
    function reserves(uint256) external view returns(address);
}
/// @notice Local staged Safe controller; external fixture provenance remains unverified.
contract V4FiveSafeLocal is V4LocalEpochGuard {
    IFiveAsset public token;
    bytes32 public tokenHash;
    address public genesisStage;
    bytes32 public genesisManifest;
    V4FiveStageVerifierLocal public immutable stageVerifier;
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
    struct Schedule {uint256 epoch;uint256 ready;uint8 state;}
    mapping(bytes32=>Schedule) public schedules;
    event Scheduled(bytes32 indexed id,uint256 epoch,uint256 ready);
    event Cancelled(bytes32 indexed id);
    event Executed(bytes32 indexed id);
    constructor(Safe w,address implementation,address r,V4VoteSourceLocal s) V4LocalEpochGuard(w,implementation){
        if(uint160(r)<=0xffff||r.code.length!=0||address(s).code.length==0||s.weight(r)!=0)revert InvalidConfig();
        reviewer=r;source=s;sourceHash=address(s).codehash;
        V4FiveStageVerifierLocal v=new V4FiveStageVerifierLocal();
        stageVerifier=v;stageVerifierHash=address(v).codehash;
    }
    function _id(uint256 i) private pure returns(uint256){return i==0?1:i==1?2:i==2?5:i==3?6:8;}
    function _amount(uint256 i) private pure returns(uint256){
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function _roles() private view {
        if(address(source).codehash!=sourceHash||reviewer.code.length!=0)revert InvalidConfig();
    }
    function _bound() private view {
        _roles();
        if(address(token)==address(0)||address(token).codehash!=tokenHash||address(shared).codehash!=registryHash)revert InvalidConfig();
        for(uint256 i;i<11;++i){
            address a=reserveAddress[i];
            if(a!=token.reserves(i)||a.codehash!=reserveHash[i])revert InvalidConfig();
        }
        if(!binding){
            if(address(V4GovernancePaymentLocal(vault[5]).milestone()).codehash!=milestoneHash||
               address(V4GovernancePaymentLocal(vault[6]).dao()).codehash!=daoHash)revert InvalidConfig();
        }
    }
    function registry() external view returns(V4SharedEvidenceLocal){_bound();return shared;}
    function _signed(uint256 from,uint256 until) private view {
        validateConfig();_roles();_authorizationWindow(from,until);
        if(!transactionActive||binding)revert Forbidden();
    }
    function bindGenesis(address stage,bytes32 expectedManifest,address m,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);
        (address asset,bytes32 expectedHash)=_validateStage(stage,expectedManifest,m);
        if(address(token)!=address(0)||asset.code.length==0||asset.codehash!=expectedHash||pending.digest!=0||
           uint160(m)<=0xffff||m.code.length!=0||wallet.isOwner(m)||m==reviewer||source.weight(m)!=0)revert Forbidden();
        address[] memory owners=wallet.getOwners();
        for(uint256 i;i<5;++i)if(owners[i]==reviewer||source.weight(owners[i])!=0)revert Forbidden();
        binding=true;token=IFiveAsset(asset);tokenHash=expectedHash;marketing=m;
        genesisStage=stage;genesisManifest=expectedManifest;
        if(token.totalSupply()!=888888888000000||token.balanceOf(m)!=3111111108000)revert InvalidConfig();
        for(uint256 i;i<11;++i){
            address a=token.reserves(i);
            if(a.code.length==0||token.balanceOf(a)!=_amount(i))revert InvalidConfig();
            for(uint256 j;j<i;++j)if(a==token.reserves(j))revert InvalidConfig();
            reserveAddress[i]=a;reserveHash[i]=a.codehash;
            if(i!=1&&i!=2&&i!=5&&i!=6&&i!=8){
                if(ISealedIdentity(a).token()!=asset||ISealedIdentity(a).reserveId()!=i)revert InvalidConfig();
            }
        }
        teamBeneficiary=_vestingIdentity(7);
        advisorBeneficiary=_vestingIdentity(9);
        if(teamBeneficiary==advisorBeneficiary)revert InvalidConfig();
        address[] memory members=new address[](5);
        for(uint256 i;i<5;++i){
            uint256 p=_id(i);address a=token.reserves(p);
            if(p==5||p==6){
                V4GovernancePaymentLocal v=V4GovernancePaymentLocal(a);
                if(address(v.control())!=address(this)||address(v.token())!=asset||v.pool()!=p)revert InvalidConfig();
            }else{
                V4DistributionLocal v=V4DistributionLocal(a);
                if(address(v.control())!=address(this)||address(v.token())!=asset||v.pool()!=p)revert InvalidConfig();
            }
            members[i]=a;vault[p]=a;vaultHash[p]=a.codehash;
        }
        shared=new V4SharedEvidenceLocal(asset,members);registryHash=address(shared).codehash;
        V4GovernancePaymentLocal(vault[5]).bind(reviewer,source,1000);
        V4GovernancePaymentLocal(vault[6]).bind(reviewer,source,1000);
        milestoneHash=address(V4GovernancePaymentLocal(vault[5]).milestone()).codehash;
        daoHash=address(V4GovernancePaymentLocal(vault[6]).dao()).codehash;
        binding=false;_bound();
    }
    function _vestingIdentity(uint256 p) private view returns(address b){
        V4BoundVestingLocal v=V4BoundVestingLocal(reserveAddress[p]);b=v.beneficiary();
        if(address(v.control())!=address(this)||v.controlHash()!=address(this).codehash||v.allocation()!=_amount(p)||
           v.start()==0||v.start()>block.timestamp||uint160(b)<=0xffff||b.code.length!=0||wallet.isOwner(b)||
           b==marketing||b==reviewer||source.weight(b)!=0)revert InvalidConfig();
    }
    function vestingReleaseAllowed(address b) external view returns(bool){
        validateConfig();_bound();
        return !binding&&!transactionActive&&b.code.length==0&&!wallet.isOwner(b)&&
            ((msg.sender==reserveAddress[7]&&b==teamBeneficiary)||(msg.sender==reserveAddress[9]&&b==advisorBeneficiary));
    }
    function _validateStage(address stage,bytes32 expected,address m) private view returns(address asset,bytes32 h){
        if(address(stageVerifier).codehash!=stageVerifierHash)revert InvalidConfig();
        return stageVerifier.verify(stage,expected,address(this),m);
    }
    function recipientAllowed(address a) external view returns(bool){
        validateConfig();_bound();
        if(binding||uint160(a)<=0xffff||a.code.length!=0||wallet.isOwner(a)||a==marketing||a==reviewer||a==teamBeneficiary||a==advisorBeneficiary||source.weight(a)!=0||
           a==address(wallet)||a==singleton||a==address(this)||a==address(token)||a==address(shared)||expenseContext[a]%2!=0||
           (pending.digest!=0&&a==pending.newOwner))return false;
        for(uint256 i;i<11;++i)if(a==token.reserves(i))return false;
        return true;
    }
    function schedule(uint256 pool,bytes32 action,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_bound();
        if((pool!=5&&pool!=6)||action==0||expected!=epoch)revert Forbidden();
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
    function _rotationOwnerAllowed(address a) internal view override returns(bool){
        _roles();if(address(token)!=address(0))_bound();
        return !binding&&a!=reviewer&&a!=marketing&&a!=teamBeneficiary&&a!=advisorBeneficiary&&source.weight(a)==0;
    }
    function _onNomination(address a) internal override {
        _mark(a);_mark(pending.oldOwner);
    }
    function _mark(address a) private {uint256 c=expenseContext[a];expenseContext[a]=c+1+c%2;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        if(binding)return false;
        if(address(token)==address(0))return selector==this.bindGenesis.selector&&len==164;
        return ((selector==this.schedule.selector||selector==this.cancel.selector||selector==this.cancelDistribution.selector)&&len==164)||
            (selector==this.payMilestone.selector&&len==324)||(selector==this.payDao.selector&&len==292)||
            (selector==this.proposeDistribution.selector&&len==324);
    }
}
