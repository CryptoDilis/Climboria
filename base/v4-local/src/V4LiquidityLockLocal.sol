// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";

/// @notice Local fungible LP custody experiment, NOT an independent third-party locker.
/// @dev No transfer out, approvals, rescue, arbitrary call or migration implementation.
contract V4LpLockLocal {
    using SafeERC20 for IERC20;
    error Denied();
    uint256 public constant TERM=1080 days;
    IERC20 public immutable lp;
    bytes32 public immutable lpHash;
    address public immutable controller;
    address public immutable funder;
    uint256 public locked;
    uint256 public unlockAt;
    uint256 public revision;
    bool private busy;
    event Locked(uint256 amount,uint256 cumulative,uint256 until,uint256 revision);
    event Extended(uint256 until,uint256 revision);
    constructor(IERC20 asset,address c,address f){
        if(block.chainid!=31337||address(asset).code.length==0||c.code.length!=0||
           uint160(f)<=0xffff||f.code.length!=0||f==c||c!=msg.sender)revert Denied();
        lp=asset;lpHash=address(asset).codehash;controller=c;funder=f;
    }
    function checkPins() public view {
        if(block.chainid!=31337||address(lp).codehash!=lpHash)revert Denied();
    }
    function deposit(uint256 amount) external {
        checkPins();
        if(msg.sender!=funder||amount==0||busy)revert Denied();
        busy=true;
        uint256 a=lp.balanceOf(address(this));uint256 b=lp.balanceOf(funder);
        locked+=amount;
        uint256 end=block.timestamp+TERM;
        if(end>unlockAt)unlockAt=end;
        ++revision;
        lp.safeTransferFrom(funder,address(this),amount);
        if(lp.balanceOf(address(this))!=a+amount||lp.balanceOf(funder)!=b-amount||
           lp.balanceOf(address(this))<locked)revert Denied();
        busy=false;emit Locked(amount,locked,unlockAt,revision);
    }
    function extend(uint256 until) external {
        checkPins();
        if(msg.sender!=controller||locked==0||until<=unlockAt||until<block.timestamp+TERM||busy||
           lp.balanceOf(address(this))<locked)revert Denied();
        unlockAt=until;++revision;emit Extended(until,revision);
    }
}

/// @notice Actual local Safe authorization of renewal and migration NOTICE ONLY.
/// @dev A notice cannot move LP, unlock reserves, approve an adapter or establish provider safety.
contract V4LpNoticeSafeLocal is V4LocalEpochGuard {
    uint256 public constant NOTICE=14 days;
    V4LpLockLocal public immutable locker;
    bytes32 public immutable lockerHash;
    address public immutable funder;
    struct Request {
        address adapter;
        address destination;
        bytes32 announcement;
        uint256 amount;
        uint256 minimumOut;
        uint256 preserveUntil;
        uint256 revision;
        uint256 epoch;
        uint256 deadline;
        bytes32 salt;
    }
    struct Notice {uint256 readyAt;uint8 state;}
    mapping(bytes32=>Notice) public notices;
    mapping(bytes32=>bytes32) public adapterHashes;
    mapping(bytes32=>bytes32) public destinationHashes;
    event MigrationNotice(bytes32 indexed id,bytes32 indexed announcement,address indexed adapter,address destination,uint256 readyAt,uint256 deadline);
    event NoticeCancelled(bytes32 indexed id);
    constructor(Safe w,address implementation,IERC20 asset,address f) V4LocalEpochGuard(w,implementation){
        if(f==address(w)||f==implementation)revert InvalidConfig();
        funder=f;
        V4LpLockLocal l=new V4LpLockLocal(asset,address(this),f);
        locker=l;lockerHash=address(l).codehash;
    }
    function _pins() private view {
        validateConfig();
        if(address(locker).codehash!=lockerHash||wallet.isOwner(funder)||funder.code.length!=0)revert InvalidConfig();
        locker.checkPins();
    }
    function _signed(uint256 expected,uint256 from,uint256 until) private view {
        _pins();_authorizationWindow(from,until);
        if(!transactionActive||epoch!=expected)revert Forbidden();
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(locker),x));
    }
    function _terms(Request calldata x) private view returns(bool){
        return x.epoch==epoch&&x.revision==locker.revision()&&x.amount!=0&&x.amount==locker.locked()&&
            x.minimumOut!=0&&x.preserveUntil>=locker.unlockAt()&&x.deadline>block.timestamp&&
            x.announcement!=0&&x.salt!=0&&x.adapter!=x.destination&&x.adapter.code.length!=0&&x.destination.code.length!=0&&
            x.adapter!=address(locker)&&x.destination!=address(locker)&&x.adapter!=address(wallet)&&x.destination!=address(wallet)&&
            x.adapter!=address(this)&&x.destination!=address(this)&&x.adapter!=address(locker.lp())&&x.destination!=address(locker.lp())&&
            locker.lp().balanceOf(address(locker))>=x.amount;
    }
    function announce(Request calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);
        bytes32 id=digest(x);
        if(!_terms(x)||x.deadline<=block.timestamp+NOTICE||notices[id].state!=0)revert Forbidden();
        notices[id]=Notice(block.timestamp+NOTICE,1);
        adapterHashes[id]=x.adapter.codehash;destinationHashes[id]=x.destination.codehash;
        emit MigrationNotice(id,x.announcement,x.adapter,x.destination,block.timestamp+NOTICE,x.deadline);
    }
    function cancelNotice(bytes32 id,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        if(notices[id].state!=1)revert Forbidden();
        notices[id].state=2;emit NoticeCancelled(id);
    }
    /// @notice True means only that the notice terms and elapsed delay remain current.
    function noticeReady(Request calldata x) external view returns(bool){
        _pins();
        bytes32 id=digest(x);Notice memory n=notices[id];
        return n.state==1&&block.timestamp>=n.readyAt&&_terms(x)&&
            x.adapter.codehash==adapterHashes[id]&&x.destination.codehash==destinationHashes[id];
    }
    function renew(uint256 untilLock,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);locker.extend(untilLock);
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){return a!=funder;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        return (selector==this.announce.selector&&len==388)||
            ((selector==this.cancelNotice.selector||selector==this.renew.selector)&&len==132);
    }
}
