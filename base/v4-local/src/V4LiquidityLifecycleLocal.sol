// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;

/// @notice Accounting-only liquidity lifecycle. No asset custody, token calls, adapters or actual LP.
/// @dev Synthetic controller/reviewer identities and evidence commitments are not external proof.
/// Existing V4AtomicLiquidityLocal mock receipt and notice experiments remain unchanged.
contract V4LiquidityLifecycleLocal {
    error Denied();
    uint256 public constant ALLOCATION=177777777600000;
    uint256 public constant TERM=1080 days; // provisional local 30-day months
    uint256 public constant NOTICE=14 days;
    uint256 public constant EXECUTION_WINDOW=7 days; // provisional local bound
    address public immutable controller;
    address public immutable reviewer;
    bytes32 public immutable controllerHash;
    uint256 public epoch=1;
    uint256 public nextNonce=1;
    uint256 public committedClimb;
    uint256 public lockUntil;
    bytes32 public position;
    bytes32 public pending;
    uint256 public readyAt;
    mapping(bytes32=>bool) public reviewed;
    mapping(bytes32=>bool) public usedPosition;
    mapping(bytes32=>bool) public usedEvidence;
    mapping(bytes32=>uint8) public status; // 1 scheduled, 2 canceled, 3 completed
    struct Initial {
        bytes32 positionId; bytes32 fundingEvidence; bytes32 lockEvidence;
        uint256 climbRaw; uint256 quoteRaw; uint256 until;
    }
    struct Migration {
        bytes32 fromPosition; bytes32 toPosition; bytes32 announcement;
        uint256 climbRaw; uint256 minimumOut; uint256 preserveUntil;
        uint256 epoch; uint256 nonce; uint256 deadline;
    }
    struct Receipt {
        bytes32 positionId; bytes32 lockEvidence; uint256 output; uint256 until;
    }
    event Reviewed(bytes32 indexed digest);
    event InitialRecorded(bytes32 indexed positionId,uint256 climbRaw,uint256 until);
    event Scheduled(bytes32 indexed id,uint256 readyAt);
    event Cancelled(bytes32 indexed id);
    event Relocked(bytes32 indexed id,bytes32 indexed positionId,uint256 until);
    event EpochAdvanced(uint256 epoch);
    constructor(address c,address r){
        if(block.chainid!=31337||c.code.length==0||uint160(r)<=0xffff||r.code.length!=0||c==r)revert Denied();
        controller=c;controllerHash=c.codehash;reviewer=r;
    }
    modifier onlyController(){
        _pins();if(msg.sender!=controller)revert Denied();_;
    }
    function _pins() private view {
        if(block.chainid!=31337||controller.codehash!=controllerHash||reviewer.code.length!=0)revert Denied();
    }
    function initialDigest(Initial calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_LIQUIDITY_INITIAL_V1",block.chainid,address(this),epoch,x));
    }
    function migrationDigest(Migration calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_LIQUIDITY_MIGRATION_V1",block.chainid,address(this),x));
    }
    function receiptDigest(bytes32 id,Receipt calldata x) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_LIQUIDITY_RECEIPT_V1",block.chainid,address(this),id,x));
    }
    // This only records synthetic reviewer acceptance, not proof that evidence is true.
    function review(bytes32 id) external {
        _pins();if(msg.sender!=reviewer||id==0||reviewed[id])revert Denied();
        reviewed[id]=true;emit Reviewed(id);
    }
    function recordInitial(Initial calldata x) external onlyController {
        if(position!=0||!reviewed[initialDigest(x)]||x.positionId==0||x.fundingEvidence==0||x.lockEvidence==0||
           x.fundingEvidence==x.lockEvidence||x.climbRaw==0||x.climbRaw>ALLOCATION||x.quoteRaw==0||
           x.until<block.timestamp+TERM)revert Denied();
        position=x.positionId;usedPosition[position]=true;usedEvidence[x.fundingEvidence]=true;usedEvidence[x.lockEvidence]=true;
        committedClimb=x.climbRaw;lockUntil=x.until;
        emit InitialRecorded(position,committedClimb,lockUntil);
    }
    function schedule(Migration calldata x) external onlyController {
        bytes32 id=migrationDigest(x);
        uint256 ready=block.timestamp+NOTICE;
        if(position==0||pending!=0||!reviewed[id]||status[id]!=0||x.fromPosition!=position||
           x.toPosition==0||usedPosition[x.toPosition]||x.announcement==0||usedEvidence[x.announcement]||
           x.climbRaw!=committedClimb||x.minimumOut==0||x.preserveUntil<lockUntil||
           x.epoch!=epoch||x.nonce!=nextNonce||x.deadline<=ready||x.deadline>ready+EXECUTION_WINDOW||
           x.deadline>lockUntil)revert Denied();
        usedEvidence[x.announcement]=true;
        ++nextNonce;pending=id;readyAt=ready;status[id]=1;
        emit Scheduled(id,ready);
    }
    function execute(Migration calldata x,Receipt calldata receipt) external onlyController {
        bytes32 id=migrationDigest(x);
        if(id!=pending||status[id]!=1||x.epoch!=epoch||x.fromPosition!=position||
           block.timestamp<readyAt||block.timestamp>=x.deadline||block.timestamp>=lockUntil||
           receipt.positionId!=x.toPosition||usedPosition[receipt.positionId]||
           receipt.lockEvidence==0||usedEvidence[receipt.lockEvidence]||!reviewed[receiptDigest(id,receipt)]||
           receipt.output<x.minimumOut||receipt.until<x.preserveUntil||receipt.until<lockUntil)revert Denied();
        position=receipt.positionId;usedPosition[position]=true;usedEvidence[receipt.lockEvidence]=true;
        lockUntil=receipt.until;status[id]=3;pending=0;readyAt=0;
        emit Relocked(id,position,lockUntil);
    }
    function cancel(bytes32 id) external onlyController {
        if(id==0||id!=pending||status[id]!=1)revert Denied();
        _cancel();
    }
    function advanceEpoch() external onlyController {
        if(pending!=0)_cancel();
        ++epoch;emit EpochAdvanced(epoch);
    }
    function _cancel() private {
        bytes32 id=pending;status[id]=2;pending=0;readyAt=0;emit Cancelled(id);
    }
    // Expiry does not create an exit or transfer right. Renewal policy is not implemented.
    function remainingAllocation() external view returns(uint256){return ALLOCATION-committedClimb;}
}
