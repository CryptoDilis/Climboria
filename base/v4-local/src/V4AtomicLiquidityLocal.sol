// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";

/// @notice Synthetic receipt token, not an AMM. Equal raw inputs are a test assumption.
contract V4MockPairLocal is ERC20 {
    address public immutable controller;
    IERC20 public immutable climb;
    IERC20 public immutable quote;
    uint256 public paired;
    constructor(IERC20 a,IERC20 b) ERC20("Mock pair receipt","PAIRLOCAL"){
        require(block.chainid==31337&&address(a)!=address(b)&&address(a).code.length!=0&&address(b).code.length!=0);
        controller=msg.sender;climb=a;quote=b;
    }
    function mintReceipt(address locker,uint256 amount) external {
        require(block.chainid==31337&&msg.sender==controller&&locker.code.length!=0&&amount!=0);
        paired+=amount;
        require(climb.balanceOf(address(this))>=paired&&quote.balanceOf(address(this))>=paired);
        _mint(locker,amount);
    }
}
/// @notice Receipt-only custody. No outgoing transfers or approvals, including after expiry.
contract V4AtomicReceiptLockLocal {
    V4MockPairLocal public immutable lp;
    address public immutable controller;
    uint256 public locked;
    uint256 public unlockAt;
    uint256 public revision;
    event Locked(uint256 amount,uint256 cumulative,uint256 until);
    constructor(V4MockPairLocal p){
        require(block.chainid==31337&&address(p).code.length!=0&&p.controller()==msg.sender);
        lp=p;controller=msg.sender;
    }
    function record(uint256 amount) external {
        require(block.chainid==31337&&msg.sender==controller&&amount!=0&&lp.balanceOf(address(this))==locked+amount);
        locked+=amount;
        uint256 end=block.timestamp+1080 days;
        if(end>unlockAt)unlockAt=end;
        ++revision;emit Locked(amount,locked,unlockAt);
    }
}
/// @notice Isolated local actual Safe mock funding boundary. Not a canonical reserve or DEX.
/// @dev No generic transfers, adapter calls, minting of CLIMB, LP exit or public deployment.
contract V4AtomicLiquiditySafeLocal is V4LocalEpochGuard {
    using SafeERC20 for IERC20;
    uint256 public constant ALLOCATION=177777777600000;
    IERC20 public immutable climb;
    IERC20 public immutable quote;
    address public immutable funder;
    V4MockPairLocal public immutable pair;
    V4AtomicReceiptLockLocal public immutable locker;
    bytes32 public immutable climbHash;
    bytes32 public immutable quoteHash;
    bytes32 public immutable pairHash;
    bytes32 public immutable lockerHash;
    uint256 public funded;
    struct Request {uint256 amount;uint256 quoteAmount;uint256 minimumLp;uint256 revision;uint256 epoch;uint256 deadline;bytes32 salt;}
    struct Schedule {uint256 ready;uint8 state;}
    mapping(bytes32=>Schedule) public schedules;
    event Scheduled(bytes32 indexed id,uint256 ready);
    event Cancelled(bytes32 indexed id);
    event Funded(bytes32 indexed id,uint256 climbAmount,uint256 quoteAmount,uint256 lpAmount);
    constructor(Safe w,address impl,IERC20 a,IERC20 b,address f) V4LocalEpochGuard(w,impl){
        if(uint160(f)<=0xffff||f.code.length!=0||f==address(w)||f==impl||address(a)==address(b))revert InvalidConfig();
        climb=a;quote=b;funder=f;climbHash=address(a).codehash;quoteHash=address(b).codehash;
        V4MockPairLocal p=new V4MockPairLocal(a,b);pair=p;pairHash=address(p).codehash;
        V4AtomicReceiptLockLocal l=new V4AtomicReceiptLockLocal(p);locker=l;lockerHash=address(l).codehash;
    }
    function _signed(uint256 e,uint256 from,uint256 until) private view {
        validateConfig();_authorizationWindow(from,until);
        if(!transactionActive||e!=epoch||wallet.isOwner(funder)||funder.code.length!=0||
           address(climb).codehash!=climbHash||address(quote).codehash!=quoteHash||
           address(pair).codehash!=pairHash||address(locker).codehash!=lockerHash)revert Forbidden();
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(climb),address(quote),funder,address(pair),address(locker),x));
    }
    function _terms(Request calldata x) private view {
        if(x.epoch!=epoch||x.revision!=locker.revision()||x.deadline<=block.timestamp||x.salt==0||
           x.amount==0||x.amount!=x.quoteAmount||x.minimumLp==0||x.amount>ALLOCATION-funded||
           pair.paired()!=funded||locker.locked()!=funded||pair.totalSupply()!=funded||
           pair.balanceOf(address(locker))!=funded)revert Forbidden();
    }
    function schedule(Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);_terms(x);bytes32 id=digest(x);
        if(x.deadline<=block.timestamp+DELAY||schedules[id].state!=0)revert Forbidden();
        schedules[id]=Schedule(block.timestamp+DELAY,1);emit Scheduled(id,block.timestamp+DELAY);
    }
    function cancel(bytes32 id,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);if(schedules[id].state!=1)revert Forbidden();
        schedules[id].state=2;emit Cancelled(id);
    }
    function fund(Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);_terms(x);bytes32 id=digest(x);
        Schedule storage s=schedules[id];
        if(s.state!=1||block.timestamp<s.ready||x.amount<x.minimumLp)revert Forbidden();
        s.state=3;funded+=x.amount;
        _deliver(climb,address(this),x.amount);
        _deliver(quote,funder,x.quoteAmount);
        uint256 beforeLp=pair.balanceOf(address(locker));
        pair.mintReceipt(address(locker),x.amount);
        if(pair.balanceOf(address(locker))!=beforeLp+x.amount)revert Forbidden();
        locker.record(x.amount);
        if(locker.locked()!=funded||pair.paired()!=funded||pair.totalSupply()!=funded)revert Forbidden();
        emit Funded(id,x.amount,x.quoteAmount,x.amount);
    }
    function _deliver(IERC20 asset,address from,uint256 amount) private {
        uint256 a=asset.balanceOf(from);uint256 b=asset.balanceOf(address(pair));
        if(from==address(this))asset.safeTransfer(address(pair),amount);
        else asset.safeTransferFrom(from,address(pair),amount);
        if(asset.balanceOf(from)!=a-amount||asset.balanceOf(address(pair))!=b+amount)revert Forbidden();
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){return a!=funder;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        return ((selector==this.schedule.selector||selector==this.fund.selector)&&len==292)||
            (selector==this.cancel.selector&&len==132);
    }
}
