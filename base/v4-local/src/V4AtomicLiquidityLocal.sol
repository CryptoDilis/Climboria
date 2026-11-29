// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";

/// @notice Synthetic receipt token, not an AMM. Equal raw inputs are a test assumption.
contract V4MockPairLocal is ERC20 {
    using SafeERC20 for IERC20;
    address public immutable controller;
    IERC20 public immutable climb;
    IERC20 public immutable quote;
    uint256 public paired;
    bool public retired;
    constructor(IERC20 a,IERC20 b) ERC20("Mock pair receipt","PAIRLOCAL"){
        require(block.chainid==31337&&address(a)!=address(b)&&address(a).code.length!=0&&address(b).code.length!=0);
        controller=msg.sender;climb=a;quote=b;
    }
    function mintReceipt(address locker,uint256 amount) external {
        require(block.chainid==31337&&msg.sender==controller&&locker.code.length!=0&&amount!=0&&!retired);
        paired+=amount;
        require(climb.balanceOf(address(this))>=paired&&quote.balanceOf(address(this))>=paired);
        _mint(locker,amount);
    }
    // Only the exact controller can initiate the one-time full mock migration.
    // The guard fixes both destination addresses in its constructor.
    function migrateBacking(address oldLocker,V4MockPairLocal destination,uint256 amount) external {
        require(block.chainid==31337&&msg.sender==controller&&!retired&&amount!=0&&amount==paired&&
            address(destination)!=address(this)&&destination.controller()==controller&&
            address(destination.climb())==address(climb)&&address(destination.quote())==address(quote)&&
            destination.paired()==0&&totalSupply()==amount&&balanceOf(oldLocker)==amount);
        retired=true;paired=0;_burn(oldLocker,amount);
        _move(climb,address(destination),amount);
        _move(quote,address(destination),amount);
    }
    function _move(IERC20 asset,address to,uint256 amount) private {
        uint256 a=asset.balanceOf(address(this));uint256 b=asset.balanceOf(to);
        asset.safeTransfer(to,amount);
        require(asset.balanceOf(address(this))==a-amount&&asset.balanceOf(to)==b+amount);
    }
}
/// @notice Receipt-only custody. No outgoing transfers or approvals, including after expiry.
contract V4AtomicReceiptLockLocal {
    V4MockPairLocal public immutable lp;
    address public immutable controller;
    uint256 public locked;
    uint256 public unlockAt;
    uint256 public revision;
    bool public retired;
    event Locked(uint256 amount,uint256 cumulative,uint256 until);
    constructor(V4MockPairLocal p){
        require(block.chainid==31337&&address(p).code.length!=0&&p.controller()==msg.sender);
        lp=p;controller=msg.sender;
    }
    function record(uint256 amount) external {
        require(block.chainid==31337&&msg.sender==controller&&amount!=0&&!retired&&lp.balanceOf(address(this))==locked+amount);
        locked+=amount;
        uint256 end=block.timestamp+1080 days;
        if(end>unlockAt)unlockAt=end;
        ++revision;emit Locked(amount,locked,unlockAt);
    }
    function retire(uint256 amount) external {
        require(block.chainid==31337&&msg.sender==controller&&!retired&&amount!=0&&locked==amount&&
            lp.retired()&&lp.balanceOf(address(this))==0);
        retired=true;locked=0;++revision;
    }
    function preserve(uint256 until) external {
        require(block.chainid==31337&&msg.sender==controller&&!retired&&locked!=0&&
            lp.balanceOf(address(this))==locked&&until>=unlockAt);
        unlockAt=until;++revision;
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
    V4MockPairLocal public immutable nextPair;
    V4AtomicReceiptLockLocal public immutable nextLocker;
    bytes32 public immutable nextPairHash;
    bytes32 public immutable nextLockerHash;
    bool public migrated;
    uint256 public constant MIGRATION_NOTICE=14 days;
    struct Migration {uint256 amount;uint256 minimumLp;uint256 preserveUntil;uint256 revision;uint256 epoch;uint256 deadline;bytes32 announcement;bytes32 salt;}
    mapping(bytes32=>Schedule) public migrationNotices;
    event MigrationAnnounced(bytes32 indexed id,bytes32 indexed announcement,uint256 ready);
    event MigrationCancelled(bytes32 indexed id);
    event Migrated(bytes32 indexed id,address indexed destination,address indexed locker,uint256 amount,uint256 until);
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
        V4MockPairLocal np=new V4MockPairLocal(a,b);nextPair=np;nextPairHash=address(np).codehash;
        V4AtomicReceiptLockLocal nl=new V4AtomicReceiptLockLocal(np);nextLocker=nl;nextLockerHash=address(nl).codehash;
    }
    function _signed(uint256 e,uint256 from,uint256 until) private view {
        validateConfig();_authorizationWindow(from,until);
        if(!transactionActive||e!=epoch||wallet.isOwner(funder)||funder.code.length!=0||
           address(climb).codehash!=climbHash||address(quote).codehash!=quoteHash||
           address(pair).codehash!=pairHash||address(locker).codehash!=lockerHash||
           address(nextPair).codehash!=nextPairHash||address(nextLocker).codehash!=nextLockerHash)revert Forbidden();
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(climb),address(quote),funder,address(pair),address(locker),x));
    }
    function _terms(Request calldata x) private view {
        if(migrated||x.epoch!=epoch||x.revision!=locker.revision()||x.deadline<=block.timestamp||x.salt==0||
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
    function migrationDigest(Migration calldata x) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(pair),address(locker),address(nextPair),address(nextLocker),x));
    }
    function _migrationTerms(Migration calldata x) private view {
        if(migrated||x.epoch!=epoch||x.revision!=locker.revision()||x.deadline<=block.timestamp||
           x.announcement==0||x.salt==0||x.amount==0||x.amount!=funded||x.minimumLp==0||
           x.preserveUntil<locker.unlockAt()||pair.paired()!=funded||locker.locked()!=funded||
           pair.totalSupply()!=funded||pair.balanceOf(address(locker))!=funded||
           nextPair.paired()!=0||nextPair.totalSupply()!=0||nextLocker.locked()!=0||
           climb.balanceOf(address(pair))!=funded||quote.balanceOf(address(pair))!=funded||
           climb.balanceOf(address(nextPair))!=0||quote.balanceOf(address(nextPair))!=0)revert Forbidden();
    }
    function announceMigration(Migration calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);_migrationTerms(x);bytes32 id=migrationDigest(x);
        if(x.deadline<=block.timestamp+MIGRATION_NOTICE||migrationNotices[id].state!=0)revert Forbidden();
        migrationNotices[id]=Schedule(block.timestamp+MIGRATION_NOTICE,1);
        emit MigrationAnnounced(id,x.announcement,block.timestamp+MIGRATION_NOTICE);
    }
    function cancelMigration(bytes32 id,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        if(migrationNotices[id].state!=1)revert Forbidden();
        migrationNotices[id].state=2;emit MigrationCancelled(id);
    }
    function migrate(Migration calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);_migrationTerms(x);bytes32 id=migrationDigest(x);
        Schedule storage s=migrationNotices[id];
        if(s.state!=1||block.timestamp<s.ready||x.amount<x.minimumLp)revert Forbidden();
        s.state=3;migrated=true;
        pair.migrateBacking(address(locker),nextPair,x.amount);
        locker.retire(x.amount);
        nextPair.mintReceipt(address(nextLocker),x.amount);
        nextLocker.record(x.amount);
        if(x.preserveUntil>nextLocker.unlockAt())nextLocker.preserve(x.preserveUntil);
        if(pair.totalSupply()!=0||locker.locked()!=0||climb.balanceOf(address(pair))!=0||
           quote.balanceOf(address(pair))!=0||nextPair.paired()!=funded||nextPair.totalSupply()!=funded||
           climb.balanceOf(address(nextPair))!=funded||quote.balanceOf(address(nextPair))!=funded||
           nextPair.balanceOf(address(nextLocker))!=funded||nextLocker.locked()!=funded||
           nextLocker.unlockAt()<x.preserveUntil||nextLocker.unlockAt()<locker.unlockAt())revert Forbidden();
        emit Migrated(id,address(nextPair),address(nextLocker),funded,nextLocker.unlockAt());
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){return a!=funder;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        return ((selector==this.schedule.selector||selector==this.fund.selector)&&len==292)||
            ((selector==this.cancel.selector||selector==this.cancelMigration.selector)&&len==132)||
            ((selector==this.announceMigration.selector||selector==this.migrate.selector)&&len==324);
    }
}
