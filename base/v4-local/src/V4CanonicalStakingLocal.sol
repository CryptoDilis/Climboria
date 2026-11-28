// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {V4StakingPrincipalLocal} from "./V4StakingLocal.sol";
import {V4CommunityBudget} from "./V4CommunityBudgetLocalFixture.sol";

interface IV4CanonicalStakeControl {
    function epoch() external view returns(uint256);
    function reviewer() external view returns(address);
    function recipientAllowed(address a) external view returns(bool);
}

/// @notice Test-only canonical deposit vault. Eligibility affects entry, never principal return.
contract V4CanonicalStakePrincipalLocal is V4StakingPrincipalLocal {
    IV4CanonicalStakeControl public immutable control;
    bytes32 public immutable controlHash;
    constructor(IERC20 asset,uint256 tge,IV4CanonicalStakeControl c) V4StakingPrincipalLocal(asset,tge){
        if(address(c).code.length==0)revert Denied();
        control=c;controlHash=address(c).codehash;
    }
    function _stakeAllowed(address a) internal view override returns(bool){
        return address(control).codehash==controlHash&&control.recipientAllowed(a);
    }
}

/// @notice Local genesis reserve 0. Entire finite allocation remains here; never holds principal.
/// @dev No generic transfer, mint, funding transfer, reset, rebind or unclaimed reward sweep.
contract V4CanonicalStakeRewardsLocal {
    using SafeERC20 for IERC20;
    error Denied();
    uint256 public constant reserveId=0;
    uint256 public constant ALLOCATION=106666666560000;
    IERC20 public immutable token;
    IV4CanonicalStakeControl public immutable control;
    bytes32 public immutable controlHash;
    uint256 public immutable start;
    V4CanonicalStakePrincipalLocal public principal;
    bytes32 public principalHash;
    bytes32 public tokenHash;
    address public reviewer;
    uint256 public committed;
    uint256 public paid;
    struct Batch {uint256 budget;uint256 total;uint256 paid;bytes32 digest;}
    mapping(uint256=>Batch) public batches;
    mapping(bytes32=>uint256) public approvalUntil;
    mapping(uint256=>mapping(address=>bool)) public claimed;
    event Approved(bytes32 indexed action,uint256 epoch,uint256 expires);
    event Authorized(uint256 indexed month,bytes32 indexed action,uint256 budget,uint256 total);
    event Claimed(uint256 indexed month,address indexed account,uint256 amount);
    constructor(IV4CanonicalStakeControl c){
        if(block.chainid!=31337||address(c).code.length==0||block.timestamp==0)revert Denied();
        token=IERC20(msg.sender);control=c;controlHash=address(c).codehash;start=block.timestamp;
    }
    function bind(V4CanonicalStakePrincipalLocal p) external {
        if(block.chainid!=31337||msg.sender!=address(control)||address(control).codehash!=controlHash||
           address(principal)!=address(0)||address(p).code.length==0||address(p.token())!=address(token)||
           p.tokenHash()!=address(token).codehash||p.start()!=start||address(p.control())!=address(control)||
           p.controlHash()!=controlHash||p.totalLiability()!=0||token.balanceOf(address(this))!=ALLOCATION)revert Denied();
        address r=control.reviewer();
        if(uint160(r)<=0xffff||r.code.length!=0)revert Denied();
        principal=p;principalHash=address(p).codehash;tokenHash=address(token).codehash;reviewer=r;
    }
    function checkPins() public view {
        if(block.chainid!=31337||address(principal)==address(0)||address(principal).codehash!=principalHash||
           address(token).codehash!=tokenHash||address(control).codehash!=controlHash||reviewer.code.length!=0)revert Denied();
    }
    function cap(uint256 m) public pure returns(uint256){return V4CommunityBudget.scheduledCap(0,m);}
    function digest(uint256 m,uint256 budget,uint256 total,uint256 e) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(token),address(principal),address(control),reviewer,m,budget,total,e));
    }
    function _terms(uint256 m,uint256 budget,uint256 total,uint256 e) private view returns(uint256 end){
        checkPins();end=principal.close(m);
        if(e!=control.epoch()||block.timestamp<end||block.timestamp>=end+30 days||total==0||
           total!=principal.totalStaked(m)||budget==0||budget>cap(m)||batches[m].digest!=0)revert Denied();
    }
    function approve(uint256 m,uint256 budget,uint256 total,uint256 e) external {
        if(msg.sender!=reviewer)revert Denied();
        uint256 end=_terms(m,budget,total,e);bytes32 id=digest(m,budget,total,e);
        if(approvalUntil[id]!=0)revert Denied();
        approvalUntil[id]=end+30 days;emit Approved(id,e,end+30 days);
    }
    function authorize(uint256 m,uint256 budget,uint256 total,uint256 e) external {
        if(msg.sender!=address(control))revert Denied();
        _terms(m,budget,total,e);bytes32 id=digest(m,budget,total,e);
        if(approvalUntil[id]<=block.timestamp||committed+budget>ALLOCATION||
           token.balanceOf(address(this))<committed-paid+budget)revert Denied();
        committed+=budget;batches[m]=Batch(budget,total,0,id);emit Authorized(m,id,budget,total);
    }
    function claim(uint256 m) external {
        checkPins();Batch storage b=batches[m];
        if(b.digest==0||block.timestamp<principal.close(m)||block.timestamp>=principal.close(m)+30 days||
           claimed[m][msg.sender]||!control.recipientAllowed(msg.sender))revert Denied();
        uint256 s=principal.stakeOf(m,msg.sender);
        if(s==0)revert Denied();
        uint256 amount=b.budget*s/b.total;
        if(amount==0||b.paid+amount>b.budget||paid+amount>committed)revert Denied();
        claimed[m][msg.sender]=true;b.paid+=amount;paid+=amount;
        uint256 a=token.balanceOf(address(this));uint256 bal=token.balanceOf(msg.sender);
        token.safeTransfer(msg.sender,amount);
        if(token.balanceOf(address(this))!=a-amount||token.balanceOf(msg.sender)!=bal+amount)revert Denied();
        emit Claimed(m,msg.sender,amount);
    }
}
