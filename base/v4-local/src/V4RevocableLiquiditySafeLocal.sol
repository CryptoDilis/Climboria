// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";
import {V4MockPairLocal,V4AtomicReceiptLockLocal} from "./V4AtomicLiquidityLocal.sol";

/// @notice Isolated local actual Safe mock funding boundary. Not a canonical reserve or DEX.
/// @dev No generic transfers, adapter calls, minting of CLIMB, LP exit or public deployment.
contract V4RevocableLiquiditySafeLocal is V4LocalEpochGuard {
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
    address public immutable reviewer;
    mapping(bytes32=>uint256) public reviewedEpoch;
    mapping(bytes32=>bool) public revoked;
    event ReviewRevoked(bytes32 indexed id,uint256 epoch);
    mapping(bytes32=>bool) public usedEvidence;
    bytes32 public activeMigration;
    uint256 public nextMigrationNonce=1;
    event Reviewed(bytes32 indexed id,uint256 epoch);
    V4MockPairLocal public immutable nextPair;
    V4AtomicReceiptLockLocal public immutable nextLocker;
    bytes32 public immutable nextPairHash;
    bytes32 public immutable nextLockerHash;
    bool public migrated;
    uint256 public constant MIGRATION_NOTICE=14 days;
    struct Migration {uint256 amount;uint256 minimumLp;uint256 preserveUntil;uint256 revision;uint256 epoch;uint256 deadline;bytes32 announcement;bytes32 salt;uint256 nonce;bytes32 lockEvidence;}
    mapping(bytes32=>Schedule) public migrationNotices;
    event MigrationAnnounced(bytes32 indexed id,bytes32 indexed announcement,uint256 ready);
    event MigrationCancelled(bytes32 indexed id);
    event Migrated(bytes32 indexed id,address indexed destination,address indexed locker,uint256 amount,uint256 until);
    struct Request {uint256 amount;uint256 quoteAmount;uint256 minimumLp;uint256 revision;uint256 epoch;uint256 deadline;bytes32 salt;bytes32 fundingEvidence;}
    struct Schedule {uint256 ready;uint8 state;}
    mapping(bytes32=>Schedule) public schedules;
    event Scheduled(bytes32 indexed id,uint256 ready);
    event Cancelled(bytes32 indexed id);
    event Funded(bytes32 indexed id,uint256 climbAmount,uint256 quoteAmount,uint256 lpAmount);
    constructor(Safe w,address impl,IERC20 a,IERC20 b,address f,address r) V4LocalEpochGuard(w,impl){
        if(uint160(f)<=0xffff||f.code.length!=0||f==address(w)||f==impl||address(a)==address(b))revert InvalidConfig();
        if(uint160(r)<=0xffff||r.code.length!=0||r==f||r==address(w)||r==impl)revert InvalidConfig();
        reviewer=r;
        climb=a;quote=b;funder=f;climbHash=address(a).codehash;quoteHash=address(b).codehash;
        V4MockPairLocal p=new V4MockPairLocal(a,b);pair=p;pairHash=address(p).codehash;
        V4AtomicReceiptLockLocal l=new V4AtomicReceiptLockLocal(p);locker=l;lockerHash=address(l).codehash;
        V4MockPairLocal np=new V4MockPairLocal(a,b);nextPair=np;nextPairHash=address(np).codehash;
        V4AtomicReceiptLockLocal nl=new V4AtomicReceiptLockLocal(np);nextLocker=nl;nextLockerHash=address(nl).codehash;
    }
    function _pins() private view {
        validateConfig();
        if(wallet.isOwner(funder)||funder.code.length!=0||wallet.isOwner(reviewer)||reviewer.code.length!=0||
           address(climb).codehash!=climbHash||address(quote).codehash!=quoteHash||
           address(pair).codehash!=pairHash||address(locker).codehash!=lockerHash||
           address(nextPair).codehash!=nextPairHash||address(nextLocker).codehash!=nextLockerHash)revert Forbidden();
    }
    function _signed(uint256 e,uint256 from,uint256 until) private view {
        _pins();_authorizationWindow(from,until);
        if(!transactionActive||e!=epoch)revert Forbidden();
    }
    function review(bytes32 id) external {
        _pins();
        if(msg.sender!=reviewer||id==0||revoked[id]||reviewedEpoch[id]==epoch)revert Forbidden();
        reviewedEpoch[id]=epoch;emit Reviewed(id,epoch);
    }
    // Permanent digest revocation: never restore an old approval, even after rotation.
    // A fresh request must carry different signed terms/evidence and a fresh delay.
    function revokeReview(bytes32 id) external {
        _pins();
        if(msg.sender!=reviewer||id==0||revoked[id]||reviewedEpoch[id]!=epoch)revert Forbidden();
        revoked[id]=true;emit ReviewRevoked(id,epoch);
    }
    function _reviewValid(bytes32 id) private view returns(bool){
        return !revoked[id]&&reviewedEpoch[id]==epoch;
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_REVOCABLE_FUNDING_V1",block.chainid,address(this),address(climb),address(quote),funder,address(pair),address(locker),x));
    }
    function _terms(Request calldata x) private view {
        if(migrated||funded!=0||x.fundingEvidence==0||usedEvidence[x.fundingEvidence]||!_reviewValid(digest(x))||x.epoch!=epoch||x.revision!=locker.revision()||x.deadline<=block.timestamp||x.salt==0||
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
        s.state=3;usedEvidence[x.fundingEvidence]=true;funded+=x.amount;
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
        return keccak256(abi.encode("CLIMB_V4_LOCAL_REVOCABLE_MIGRATION_V1",block.chainid,address(this),address(pair),address(locker),address(nextPair),address(nextLocker),x));
    }
    // Reviewer approves expected re-lock plan, NOT an external locker receipt or public announcement.
    function relockPlanDigest(Migration calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_REVOCABLE_RELOCK_PLAN_V1",migrationDigest(x),address(nextPair),address(nextLocker),x.lockEvidence));
    }
    function _migrationTerms(Migration calldata x) private view {
        if(migrated||x.epoch!=epoch||!_reviewValid(migrationDigest(x))||x.revision!=locker.revision()||x.deadline<=block.timestamp||block.timestamp>=locker.unlockAt()||x.deadline>locker.unlockAt()||
           x.announcement==0||x.lockEvidence==0||x.lockEvidence==x.announcement||usedEvidence[x.lockEvidence]||x.salt==0||x.amount==0||x.amount!=funded||x.minimumLp==0||
           x.preserveUntil<locker.unlockAt()||pair.paired()!=funded||locker.locked()!=funded||
           pair.totalSupply()!=funded||pair.balanceOf(address(locker))!=funded||
           nextPair.paired()!=0||nextPair.totalSupply()!=0||nextLocker.locked()!=0||
           climb.balanceOf(address(pair))<funded||quote.balanceOf(address(pair))<funded)revert Forbidden();
    }
    function announceMigration(Migration calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);_migrationTerms(x);bytes32 id=migrationDigest(x);
        if(activeMigration!=0||x.nonce!=nextMigrationNonce||usedEvidence[x.announcement]||x.deadline<=block.timestamp+MIGRATION_NOTICE||x.deadline>block.timestamp+MIGRATION_NOTICE+WINDOW||migrationNotices[id].state!=0)revert Forbidden();
        activeMigration=id;++nextMigrationNonce;usedEvidence[x.announcement]=true;
        migrationNotices[id]=Schedule(block.timestamp+MIGRATION_NOTICE,1);
        emit MigrationAnnounced(id,x.announcement,block.timestamp+MIGRATION_NOTICE);
    }
    function cancelMigration(bytes32 id,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(expected,from,until);
        if(id!=activeMigration||migrationNotices[id].state!=1)revert Forbidden();
        activeMigration=0;migrationNotices[id].state=2;emit MigrationCancelled(id);
    }
    function migrate(Migration calldata x,uint256 from,uint256 until) external onlyWallet {
        _signed(x.epoch,from,until);_migrationTerms(x);bytes32 id=migrationDigest(x);
        Schedule storage s=migrationNotices[id];
        if(id!=activeMigration||s.state!=1||!_reviewValid(relockPlanDigest(x))||block.timestamp<s.ready||x.amount<x.minimumLp)revert Forbidden();
        activeMigration=0;usedEvidence[x.lockEvidence]=true;s.state=3;migrated=true;
        // Unsolicited excess is not principal. Move only the recorded backing.
        // Any excess remains where donated; there is no sweep or recovery path.
        uint256[4] memory balances=_backingBalances();
        pair.migrateBacking(address(locker),nextPair,x.amount);
        locker.retire(x.amount);
        nextPair.mintReceipt(address(nextLocker),x.amount);
        nextLocker.record(x.amount);
        if(x.preserveUntil>nextLocker.unlockAt())nextLocker.preserve(x.preserveUntil);
        _checkBackingDeltas(balances,x.amount);
        if(pair.totalSupply()!=0||locker.locked()!=0||nextPair.paired()!=funded||nextPair.totalSupply()!=funded||
           nextPair.balanceOf(address(nextLocker))!=funded||nextLocker.locked()!=funded||
           nextLocker.unlockAt()<x.preserveUntil||nextLocker.unlockAt()<locker.unlockAt())revert Forbidden();
        emit Migrated(id,address(nextPair),address(nextLocker),funded,nextLocker.unlockAt());
    }
    function _backingBalances() private view returns(uint256[4] memory b){
        b=[climb.balanceOf(address(pair)),quote.balanceOf(address(pair)),
           climb.balanceOf(address(nextPair)),quote.balanceOf(address(nextPair))];
    }
    function _checkBackingDeltas(uint256[4] memory beforeBalances,uint256 amount) private view {
        uint256[4] memory afterBalances=_backingBalances();
        if(afterBalances[0]!=beforeBalances[0]-amount||afterBalances[1]!=beforeBalances[1]-amount||
           afterBalances[2]!=beforeBalances[2]+amount||afterBalances[3]!=beforeBalances[3]+amount)revert Forbidden();
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){return a!=funder&&a!=reviewer;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        return ((selector==this.schedule.selector||selector==this.fund.selector)&&len==324)||
            ((selector==this.cancel.selector||selector==this.cancelMigration.selector)&&len==132)||
            ((selector==this.announceMigration.selector||selector==this.migrate.selector)&&len==388);
    }
}
