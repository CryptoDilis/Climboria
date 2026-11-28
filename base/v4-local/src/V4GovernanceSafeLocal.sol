// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";
import {V4MilestoneLocal} from "./V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "./V4DaoAuthorizationLocal.sol";

/// @notice Local actual-Safe accounting experiment; no genesis, asset custody or transfer.
/// @dev Synthetic voter source and reviewer, not production governance or independently verified roles.
contract V4GovernanceSafeLocal is V4LocalEpochGuard {
    address public immutable reviewer;
    address public immutable asset;
    bytes32 public immutable assetHash;
    V4VoteSourceLocal public immutable source;
    bytes32 public immutable sourceHash;
    V4MilestoneLocal public milestone;
    V4DaoAuthorizationLocal public dao;
    bytes32 public milestoneHash;
    bytes32 public daoHash;
    mapping(address=>uint256) public context;
    mapping(bytes32=>bool) public evidenceUsed;
    mapping(bytes32=>bool) public daoCancelled;
    constructor(Safe w,address singleton_,address r,address a,V4VoteSourceLocal s) V4LocalEpochGuard(w,singleton_){
        if(uint160(r)<=0xffff||r.code.length!=0||a.code.length==0||address(s).code.length==0||a==address(s)||s.weight(r)!=0)revert InvalidConfig();
        reviewer=r;asset=a;assetHash=a.codehash;source=s;sourceHash=address(s).codehash;
    }
    function _pins() private view {
        if(asset.codehash!=assetHash||address(source).codehash!=sourceHash||reviewer.code.length!=0)revert InvalidConfig();
        if(address(milestone)!=address(0)&&(address(milestone).codehash!=milestoneHash||address(dao).codehash!=daoHash))revert InvalidConfig();
    }
    function _signed(uint256 from,uint256 until) private view {
        validateConfig();_pins();_authorizationWindow(from,until);
        if(!transactionActive)revert Forbidden();
    }
    function initialize(uint256 expected,uint256 mcap,uint256 dcap,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);
        if(expected!=epoch||address(milestone)!=address(0))revert Forbidden();
        address[] memory owners=wallet.getOwners();
        for(uint256 i;i<owners.length;++i)if(owners[i]==reviewer||source.weight(owners[i])!=0)revert Forbidden();
        if(pending.digest!=0)revert Forbidden();
        milestone=new V4MilestoneLocal(address(this),reviewer,mcap);
        dao=new V4DaoAuthorizationLocal(source,asset,address(this),dcap);
        milestoneHash=address(milestone).codehash;daoHash=address(dao).codehash;
    }
    function _recipient(address a,uint256 e,uint256 c) private view {
        if(address(milestone)==address(0)||e!=epoch||c!=context[a]||c%2!=0||wallet.isOwner(a)||
           a==reviewer||source.weight(a)!=0||a==address(wallet)||a==singleton||a==asset||a==address(source)||
           a.code.length!=0||(pending.digest!=0&&a==pending.newOwner))revert Forbidden();
    }
    function _consume(bytes32 evidence) private {
        if(evidence==0||evidenceUsed[evidence])revert Forbidden();
        evidenceUsed[evidence]=true;
    }
    function recordMilestone(V4MilestoneLocal.Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_recipient(x.recipient,x.epoch,x.context);_consume(x.evidence);
        milestone.record(x,epoch,context[x.recipient]);
    }
    function recordDao(V4DaoAuthorizationLocal.Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_recipient(x.recipient,x.epoch,x.context);_consume(x.evidence);
        if(daoCancelled[dao.digest(x)])revert Forbidden();
        dao.record(x,epoch,context[x.recipient]);
    }
    function cancelDao(bytes32 action,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);
        if(address(dao)==address(0)||action==0||expected!=epoch||daoCancelled[action]||dao.consumed(action))revert Forbidden();
        daoCancelled[action]=true;
    }
    function cancelMilestone(V4MilestoneLocal.Request calldata x,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);if(address(milestone)==address(0)||expected!=epoch)revert Forbidden();milestone.cancel(x);
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){
        _pins();return a!=reviewer&&source.weight(a)==0;
    }
    function _onNomination(address a) internal override {
        _mark(a);_mark(pending.oldOwner);
    }
    function _mark(address a) private {uint256 c=context[a];context[a]=c+1+c%2;}
    // Deliberately no recipient context release in this local prototype: nominated addresses stay barred.
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        if(address(milestone)==address(0))return selector==this.initialize.selector&&len==164;
        return (selector==this.recordMilestone.selector&&len==324)||(selector==this.recordDao.selector&&len==292)||
            (selector==this.cancelDao.selector&&len==132)||(selector==this.cancelMilestone.selector&&len==356);
    }
}
