// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";
import {V4StakingPrincipalLocal,V4StakingRewardsLocal} from "./V4StakingLocal.sol";

/// @notice Isolated local actual-Safe staking authorization. Not canonical genesis custody.
/// @dev The reviewer approves exact cohort terms independently; rotation invalidates the
/// quorum schedule, not independent reviewer evidence. Fresh quorum scheduling is required.
contract V4StakingSafeLocal is V4LocalEpochGuard {
    V4StakingPrincipalLocal public immutable principal;
    V4StakingRewardsLocal public rewards;
    bytes32 public immutable principalHash;
    bytes32 public rewardsHash;
    address public immutable reviewer;
    struct Schedule {uint256 epoch;uint256 ready;uint8 state;}
    mapping(bytes32=>Schedule) public schedules;
    mapping(bytes32=>bool) public cancelled;
    event Scheduled(bytes32 indexed id,bytes32 indexed action,uint256 epoch,uint256 ready);
    event Cancelled(bytes32 indexed action);
    event Authorized(bytes32 indexed id,bytes32 indexed action);
    constructor(Safe w,address implementation,IERC20 asset,address r) V4LocalEpochGuard(w,implementation){
        if(uint160(r)<=0xffff||r.code.length!=0||address(asset).code.length==0)revert InvalidConfig();
        reviewer=r;
        V4StakingPrincipalLocal p=new V4StakingPrincipalLocal(asset,block.timestamp);
        principal=p;principalHash=address(p).codehash;
    }
    function _signed(uint256 expected,uint256 from,uint256 until) private view {
        validateConfig();_authorizationWindow(from,until);
        if(!transactionActive||epoch!=expected||reviewer.code.length!=0||wallet.isOwner(reviewer)||
           address(principal).codehash!=principalHash||address(principal.token()).codehash!=principal.tokenHash()||
           (address(rewards)!=address(0)&&address(rewards).codehash!=rewardsHash))revert Forbidden();
    }
    function initialize(uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        if(address(rewards)!=address(0)||pending.digest!=0)revert Forbidden();
        V4StakingRewardsLocal r=new V4StakingRewardsLocal(principal,address(this),reviewer);
        rewards=r;rewardsHash=address(r).codehash;
    }
    function scheduleId(bytes32 action,uint256 e) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),action,e));
    }
    function schedule(uint256 m,uint256 budget,uint256 total,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        if(address(rewards)==address(0))revert Forbidden();
        uint256 end=principal.close(m);
        bytes32 action=rewards.digest(m,budget,total);bytes32 id=scheduleId(action,expected);
        (,,,bytes32 existing)=rewards.batches(m);
        if(block.timestamp<end||block.timestamp+DELAY>=end+30 days||total==0||total!=principal.totalStaked(m)||
           budget==0||budget>rewards.cap(m)||existing!=0||!rewards.approved(action)||cancelled[action]||schedules[id].state!=0)revert Forbidden();
        schedules[id]=Schedule(epoch,block.timestamp+DELAY,1);
        emit Scheduled(id,action,epoch,block.timestamp+DELAY);
    }
    function cancel(bytes32 action,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        bytes32 id=scheduleId(action,expected);
        if(schedules[id].state!=1||cancelled[action])revert Forbidden();
        schedules[id].state=2;cancelled[action]=true;emit Cancelled(action);
    }
    function authorize(uint256 m,uint256 budget,uint256 total,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        bytes32 action=rewards.digest(m,budget,total);bytes32 id=scheduleId(action,expected);
        Schedule storage s=schedules[id];
        if(s.state!=1||s.epoch!=epoch||block.timestamp<s.ready||cancelled[action])revert Forbidden();
        s.state=3;
        rewards.authorize(m,budget,total);
        emit Authorized(id,action);
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){return a!=reviewer;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        if(address(rewards)==address(0))return selector==this.initialize.selector&&len==100;
        return ((selector==this.schedule.selector||selector==this.authorize.selector)&&len==196)||
            (selector==this.cancel.selector&&len==132);
    }
}
