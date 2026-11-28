// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;

/// @notice Local accounting-only milestone authorization; never holds or releases CLIMB.
/// @dev Controller and reviewer are synthetic roles. Actual Safe, independent reviewer custody,
/// shared evidence registry, live epoch/context validation and atomic payment are integration gates.
contract V4MilestoneLocal {
    error Denied();
    uint256 public constant ALLOCATION=159999999840000;
    uint256 public constant DELAY=48 hours;
    address public immutable controller;
    bytes32 public immutable controllerHash;
    address public immutable reviewer;
    uint256 public immutable perMilestoneCap;
    uint256 public spent;
    struct Request {
        bytes32 milestone;
        bytes32 evidence;
        address recipient;
        uint256 amount;
        uint256 epoch;
        uint256 context;
        uint256 deadline;
        bytes32 salt;
    }
    struct Approval {uint256 at; uint8 state;} // 1 approved, 2 cancelled, 3 consumed
    mapping(bytes32=>Approval) public approvals;
    mapping(bytes32=>bool) public usedMilestone;
    mapping(bytes32=>bool) public usedEvidence;
    event Approved(bytes32 indexed id,bytes32 indexed milestone);
    event Cancelled(bytes32 indexed id);
    event Recorded(bytes32 indexed id,bytes32 indexed milestone,uint256 amount);
    constructor(address c,address r,uint256 cap){
        if(block.chainid!=31337||c.code.length==0||uint160(r)<=0xffff||r.code.length!=0||
           r==c||cap==0||cap>ALLOCATION)revert Denied();
        controller=c;controllerHash=c.codehash;reviewer=r;perMilestoneCap=cap;
    }
    function _bound() private view {
        if(block.chainid!=31337||controller.codehash!=controllerHash||reviewer.code.length!=0)revert Denied();
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),controller,reviewer,x));
    }
    function _valid(Request calldata x) private view {
        if(x.milestone==0||x.evidence==0||x.salt==0||x.epoch==0||x.context%2!=0||
           uint160(x.recipient)<=0xffff||x.recipient==controller||x.recipient==reviewer||
           x.recipient==address(this)||x.recipient.code.length!=0||
           x.amount==0||x.amount>perMilestoneCap||x.amount>ALLOCATION-spent||
           usedMilestone[x.milestone]||usedEvidence[x.evidence]||block.timestamp>=x.deadline)revert Denied();
    }
    function approve(Request calldata x) external {
        _bound();if(msg.sender!=reviewer)revert Denied();_valid(x);
        bytes32 id=digest(x);
        if(approvals[id].state!=0||x.deadline-block.timestamp<=DELAY)revert Denied();
        approvals[id]=Approval(block.timestamp,1);emit Approved(id,x.milestone);
    }
    function cancel(Request calldata x) external {
        _bound();if(msg.sender!=reviewer&&msg.sender!=controller)revert Denied();
        bytes32 id=digest(x);if(approvals[id].state!=1)revert Denied();
        approvals[id].state=2;emit Cancelled(id);
    }
    // Caller-supplied epoch/context are NOT authenticated by this primitive.
    // The future actual Safe guard must validate them against live authoritative state.
    function record(Request calldata x,uint256 currentEpoch,uint256 currentContext) external {
        _bound();if(msg.sender!=controller)revert Denied();_valid(x);
        bytes32 id=digest(x);Approval storage a=approvals[id];
        if(a.state!=1||block.timestamp<a.at+DELAY||x.epoch!=currentEpoch||x.context!=currentContext)revert Denied();
        a.state=3;usedMilestone[x.milestone]=true;usedEvidence[x.evidence]=true;spent+=x.amount;
        emit Recorded(id,x.milestone,x.amount);
    }
}
