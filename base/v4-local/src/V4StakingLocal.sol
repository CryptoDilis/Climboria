// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {V4CommunityBudget} from "./V4CommunityBudgetLocalFixture.sol";

/// @notice Local staking principal custody, independent of reward approval.
/// @dev Test-only fixed monthly cohorts. No rewards, mint, admin withdrawal or rollover.
contract V4StakingPrincipalLocal {
    using SafeERC20 for IERC20;
    error Denied();
    IERC20 public immutable token;
    bytes32 public immutable tokenHash;
    uint256 public immutable start;
    uint256 public constant PERIOD=30 days;
    uint256 public constant ENROLLMENT=1 days;
    uint256 public constant MONTHS=48;
    uint256 public totalLiability;
    mapping(uint256=>uint256) public totalStaked;
    mapping(uint256=>mapping(address=>uint256)) public stakeOf;
    mapping(uint256=>mapping(address=>bool)) public withdrawn;
    event Staked(uint256 indexed month,address indexed account,uint256 amount);
    event Withdrawn(uint256 indexed month,address indexed account,uint256 amount);
    constructor(IERC20 asset,uint256 tge){
        if(block.chainid!=31337||address(asset).code.length==0||tge==0||tge>block.timestamp)revert Denied();
        token=asset;tokenHash=address(asset).codehash;start=tge;
    }
    function _check() private view {
        if(block.chainid!=31337||address(token).codehash!=tokenHash)revert Denied();
    }
    function close(uint256 m) public view returns(uint256){
        if(m>=MONTHS)revert Denied();return start+(m+1)*PERIOD;
    }
    function stake(uint256 m,uint256 amount) external {
        _check();
        if(m>=MONTHS||block.timestamp<start+m*PERIOD||block.timestamp>=start+m*PERIOD+ENROLLMENT||
           amount==0||uint160(msg.sender)<=0xffff||msg.sender.code.length!=0||stakeOf[m][msg.sender]!=0||!_stakeAllowed(msg.sender))revert Denied();
        stakeOf[m][msg.sender]=amount;totalStaked[m]+=amount;totalLiability+=amount;
        uint256 a=token.balanceOf(address(this));uint256 b=token.balanceOf(msg.sender);
        token.safeTransferFrom(msg.sender,address(this),amount);
        if(token.balanceOf(address(this))!=a+amount||token.balanceOf(msg.sender)!=b-amount||
           token.balanceOf(address(this))<totalLiability)revert Denied();
        emit Staked(m,msg.sender,amount);
    }
    function _stakeAllowed(address) internal view virtual returns(bool){return true;}
    function withdraw(uint256 m) external {
        _check();
        uint256 amount=stakeOf[m][msg.sender];
        if(block.timestamp<close(m)||amount==0||withdrawn[m][msg.sender])revert Denied();
        withdrawn[m][msg.sender]=true;totalLiability-=amount;
        uint256 a=token.balanceOf(address(this));uint256 b=token.balanceOf(msg.sender);
        token.safeTransfer(msg.sender,amount);
        if(token.balanceOf(address(this))!=a-amount||token.balanceOf(msg.sender)!=b+amount||
           token.balanceOf(address(this))<totalLiability)revert Denied();
        emit Withdrawn(m,msg.sender,amount);
    }
}

/// @notice Separate finite rewards experiment; controller is synthetic, NOT an authenticated Safe.
/// @dev Reviewer and controller must authorize the same closed cohort budget.
/// No deposit principal custody, fixed yield, mint, generic transfer, or expired-budget recovery.
contract V4StakingRewardsLocal {
    using SafeERC20 for IERC20;
    error Denied();
    uint256 public constant ALLOCATION=106666666560000;
    IERC20 public immutable token;
    bytes32 public immutable tokenHash;
    V4StakingPrincipalLocal public immutable principal;
    bytes32 public immutable principalHash;
    address public immutable controller;
    bytes32 public immutable controllerHash;
    address public immutable reviewer;
    uint256 public committed;
    uint256 public paid;
    struct Batch {uint256 budget;uint256 total;uint256 paid;bytes32 digest;}
    mapping(uint256=>Batch) public batches;
    mapping(bytes32=>bool) public approved;
    mapping(uint256=>mapping(address=>bool)) public claimed;
    event Approved(bytes32 indexed digest);
    event Authorized(uint256 indexed month,bytes32 indexed digest,uint256 budget,uint256 total);
    event Claimed(uint256 indexed month,address indexed account,uint256 amount);
    constructor(V4StakingPrincipalLocal p,address c,address r){
        if(block.chainid!=31337||address(p).code.length==0||c.code.length==0||uint160(r)<=0xffff||
           r.code.length!=0||c==address(p))revert Denied();
        principal=p;principalHash=address(p).codehash;token=p.token();tokenHash=address(token).codehash;
        controller=c;controllerHash=c.codehash;reviewer=r;
    }
    function _check() private view {
        if(block.chainid!=31337||address(token).codehash!=tokenHash||address(principal).codehash!=principalHash||
           controller.codehash!=controllerHash||reviewer.code.length!=0)revert Denied();
    }
    function cap(uint256 m) public pure returns(uint256){return V4CommunityBudget.scheduledCap(0,m);}
    function digest(uint256 m,uint256 budget,uint256 total) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(token),address(principal),controller,reviewer,m,budget,total));
    }
    function _terms(uint256 m,uint256 budget,uint256 total) private view {
        _check();
        uint256 end=principal.close(m);
        if(block.timestamp<end||block.timestamp>=end+30 days||total==0||total!=principal.totalStaked(m)||
           budget==0||budget>cap(m)||batches[m].digest!=0)revert Denied();
    }
    function approve(uint256 m,uint256 budget,uint256 total) external {
        if(msg.sender!=reviewer)revert Denied();
        _terms(m,budget,total);bytes32 id=digest(m,budget,total);
        if(approved[id])revert Denied();approved[id]=true;emit Approved(id);
    }
    function authorize(uint256 m,uint256 budget,uint256 total) external {
        if(msg.sender!=controller)revert Denied();
        _terms(m,budget,total);bytes32 id=digest(m,budget,total);
        if(!approved[id]||committed+budget>ALLOCATION||token.balanceOf(address(this))<committed-paid+budget)revert Denied();
        committed+=budget;batches[m]=Batch(budget,total,0,id);emit Authorized(m,id,budget,total);
    }
    function claim(uint256 m) external {
        _check();Batch storage b=batches[m];
        if(b.digest==0||block.timestamp<principal.close(m)||block.timestamp>=principal.close(m)+30 days||
           claimed[m][msg.sender])revert Denied();
        uint256 s=principal.stakeOf(m,msg.sender);
        if(s==0)revert Denied();
        // Fixed-supply synthetic token bounds multiplication far below uint256.
        uint256 amount=b.budget*s/b.total;
        if(amount==0||b.paid+amount>b.budget||paid+amount>committed)revert Denied();
        claimed[m][msg.sender]=true;b.paid+=amount;paid+=amount;
        uint256 a=token.balanceOf(address(this));uint256 balance=token.balanceOf(msg.sender);
        token.safeTransfer(msg.sender,amount);
        if(token.balanceOf(address(this))!=a-amount||token.balanceOf(msg.sender)!=balance+amount)revert Denied();
        emit Claimed(m,msg.sender,amount);
    }
}
