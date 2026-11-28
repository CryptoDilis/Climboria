// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;

/// @notice Local immutable synthetic electorate; NOT CLIMB token voting or a production Governor.
/// @dev No role can set a result, change weights, or add voters after construction.
contract V4VoteSourceLocal {
    error Denied();
    mapping(address=>uint256) public weight;
    uint256 public immutable totalWeight;
    uint256 public immutable quorum;
    uint256 public immutable duration;
    struct Ballot {address proposer; uint256 end; uint256 yes; uint256 no; bool cancelled;}
    mapping(bytes32=>Ballot) public ballots;
    mapping(bytes32=>mapping(address=>bool)) public voted;
    event Proposed(bytes32 indexed action,address indexed proposer,uint256 end);
    event Voted(bytes32 indexed action,address indexed voter,bool support,uint256 weight);
    event Cancelled(bytes32 indexed action);
    constructor(address[] memory voters,uint256[] memory weights,uint256 q,uint256 period){
        if(block.chainid!=31337||voters.length==0||voters.length!=weights.length||period==0||period>30 days)revert Denied();
        uint256 total;
        for(uint256 i;i<voters.length;++i){
            address v=voters[i];uint256 w=weights[i];
            if(uint160(v)<=0xffff||v.code.length!=0||w==0||weight[v]!=0)revert Denied();
            weight[v]=w;total+=w;
        }
        if(q==0||q>total)revert Denied();
        totalWeight=total;quorum=q;duration=period;
    }
    function propose(bytes32 action) external {
        if(block.chainid!=31337||weight[msg.sender]==0||action==0||ballots[action].end!=0)revert Denied();
        uint256 end=block.timestamp+duration;
        ballots[action]=Ballot(msg.sender,end,0,0,false);emit Proposed(action,msg.sender,end);
    }
    function vote(bytes32 action,bool support) external {
        Ballot storage b=ballots[action];uint256 w=weight[msg.sender];
        if(block.chainid!=31337||w==0||b.end==0||b.cancelled||block.timestamp>=b.end||voted[action][msg.sender])revert Denied();
        voted[action][msg.sender]=true;
        if(support)b.yes+=w;else b.no+=w;
        emit Voted(action,msg.sender,support,w);
    }
    function cancel(bytes32 action) external {
        Ballot storage b=ballots[action];
        if(block.chainid!=31337||msg.sender!=b.proposer||b.cancelled||block.timestamp>=b.end)revert Denied();
        b.cancelled=true;emit Cancelled(action);
    }
    function result(bytes32 action) external view returns(bool passed,uint256 end){
        Ballot storage b=ballots[action];end=b.end;
        passed=block.chainid==31337&&end!=0&&block.timestamp>=end&&!b.cancelled&&b.yes+b.no>=quorum&&b.yes>b.no;
    }
}

/// @notice Local accounting-only treasury authorization; no asset holding or payment.
/// @dev Actual Safe quorum, live epoch/context and production vote source remain integration gates.
contract V4DaoAuthorizationLocal {
    error Denied();
    uint256 public constant ALLOCATION=106666666560000;
    uint256 public constant DELAY=48 hours;
    V4VoteSourceLocal public immutable source;
    bytes32 public immutable sourceHash;
    address public immutable token;
    bytes32 public immutable tokenHash;
    address public immutable controller;
    bytes32 public immutable controllerHash;
    uint256 public immutable perActionCap;
    uint256 public spent;
    struct Request {address recipient; uint256 amount; bytes32 evidence; uint256 epoch; uint256 context; uint256 deadline; bytes32 salt;}
    mapping(bytes32=>bool) public consumed;
    mapping(bytes32=>bool) public usedEvidence;
    event Recorded(bytes32 indexed action,uint256 amount);
    constructor(V4VoteSourceLocal s,address asset,address c,uint256 cap){
        if(block.chainid!=31337||address(s).code.length==0||asset.code.length==0||c.code.length==0||
           address(s)==asset||address(s)==c||asset==c||cap==0||cap>ALLOCATION)revert Denied();
        source=s;sourceHash=address(s).codehash;token=asset;tokenHash=asset.codehash;controller=c;controllerHash=c.codehash;perActionCap=cap;
    }
    function digest(Request calldata x) public view returns(bytes32){
        return keccak256(abi.encode(block.chainid,address(this),address(source),token,controller,x));
    }
    // The controller's supplied context is synthetic; it is NOT independently authenticated.
    function record(Request calldata x,uint256 currentEpoch,uint256 currentContext) external {
        if(block.chainid!=31337||msg.sender!=controller||controller.codehash!=controllerHash||
           address(source).codehash!=sourceHash||token.codehash!=tokenHash||uint160(x.recipient)<=0xffff||
           x.recipient.code.length!=0||x.recipient==token||x.recipient==controller||
           x.recipient==address(source)||x.recipient==address(this)||x.amount==0||
           x.amount>perActionCap||x.amount>ALLOCATION-spent||x.evidence==0||x.salt==0||
           usedEvidence[x.evidence]||x.epoch==0||x.epoch!=currentEpoch||x.context%2!=0||
           x.context!=currentContext||block.timestamp>=x.deadline)revert Denied();
        bytes32 action=digest(x);
        (bool passed,uint256 end)=source.result(action);
        if(!passed||block.timestamp<end+DELAY||consumed[action])revert Denied();
        consumed[action]=true;usedEvidence[x.evidence]=true;spent+=x.amount;
        emit Recorded(action,x.amount);
    }
}
