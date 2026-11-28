// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {V4MarketingBudget} from "./V4MarketingBudgetLocalFixture.sol";
import {V4CommunityBudget} from "./V4CommunityBudgetLocalFixture.sol";
import {V4SharedEvidenceLocal} from "./V4SharedEvidenceLocal.sol";

interface IV4DistributionControl {
    function registry() external view returns(V4SharedEvidenceLocal);
    function epoch() external view returns(uint256);
    function validateConfig() external view;
    function recipientAllowed(address a) external view returns(bool);
    function expenseContext(address a) external view returns(uint256);
}

/// @notice Local-only shared-registry distribution for marketing, tournaments, or incentives.
/// No staking, future reserve, exceptional spending or generic recovery.
contract V4DistributionLocal {
    using SafeERC20 for IERC20;
    using V4MarketingBudget for V4MarketingBudget.State;
    using V4CommunityBudget for V4CommunityBudget.State;
    error Denied();
    IERC20 public immutable token;
    IV4DistributionControl public immutable control;
    uint256 public immutable start;
    bytes32 public immutable controlHash;
    uint256 public immutable pool;
    V4MarketingBudget.State private state;
    V4CommunityBudget.State private community;
    struct Proposal {
        address recipient; uint256 amount; bytes32 evidence; uint256 month;
        uint256 epoch; uint256 context; uint256 readyAt; bool executed; bool cancelled;
    }
    mapping(bytes32=>Proposal) public proposals;

    event Proposed(bytes32 indexed id,address indexed recipient,bytes32 indexed evidence,uint256 amount,uint256 month,uint256 epoch,uint256 context,uint256 readyAt);
    event Paid(bytes32 indexed id,bytes32 indexed evidence,uint256 amount);
    event Cancelled(bytes32 indexed id);
    constructor(IV4DistributionControl c,uint256 p) {
        if(block.chainid!=31337||address(c).code.length==0||block.timestamp==0||(p!=1&&p!=2&&p!=8))revert Denied();
        token=IERC20(msg.sender);control=c;controlHash=address(c).codehash;start=block.timestamp;
        pool=p;if(p==8)state=V4MarketingBudget.initial();
    }
    function _epoch() private view returns(uint256){
        if(block.chainid!=31337||address(control).codehash!=controlHash)revert Denied();
        control.validateConfig();return control.epoch();
    }
    function monthNow() public view returns(uint256){return (block.timestamp-start)/30 days;}
    function snapshot() external view returns(uint256 spent,uint256 capacity){
        if(pool==8){V4MarketingBudget.State memory s=state.advance(monthNow());return(s.spent,s.available());}
        V4CommunityBudget.State memory c=community.advance(monthNow());return(c.spent[pool],c.available(pool));
    }
    function consumedBy(bytes32 evidence) public view returns(bytes32 id){ (,id)=control.registry().consumed(evidence); }
    function propose(address recipient,uint256 amount,bytes32 evidence,uint256 month,bytes32 salt,uint256 context) external returns(bytes32 id){
        if(msg.sender!=address(control))revert Denied();
        uint256 e=_epoch();uint256 m=monthNow();
        uint256 ready=block.timestamp+2 days;
        if(month<m||month>m+1||ready>=start+(month+1)*30 days||
           amount==0||amount>(pool==8?3*V4MarketingBudget.CAP:V4CommunityBudget.scheduledCap(pool,month))||evidence==0||salt==0||consumedBy(evidence)!=0||
           !control.recipientAllowed(recipient)||context!=control.expenseContext(recipient))revert Denied();
        id=keccak256(abi.encode(block.chainid,address(this),address(token),e,recipient,amount,evidence,month,salt,context));
        if(id==0||proposals[id].recipient!=address(0))revert Denied();
        proposals[id]=Proposal(recipient,amount,evidence,month,e,context,ready,false,false);
        emit Proposed(id,recipient,evidence,amount,month,e,context,ready);
    }
    function cancel(bytes32 id) external {
        if(msg.sender!=address(control))revert Denied();
        _epoch();
        Proposal storage p=proposals[id];
        if(p.recipient==address(0)||p.executed||p.cancelled)revert Denied();
        p.cancelled=true;emit Cancelled(id);
    }
    function execute(bytes32 id) external {
        Proposal storage p=proposals[id];
        uint256 e=_epoch();
        if(p.recipient==address(0)||p.executed||p.cancelled||p.epoch!=e||p.month!=monthNow()||
           block.timestamp<p.readyAt||p.context!=control.expenseContext(p.recipient)||
           !control.recipientAllowed(p.recipient)||consumedBy(p.evidence)!=0)revert Denied();
        if(pool==8)state=state.consume(p.month,p.amount);
        else community=community.consume(pool,p.month,p.amount);
        p.executed=true;
        control.registry().consume(p.evidence,id);
        token.safeTransfer(p.recipient,p.amount);
        emit Paid(id,p.evidence,p.amount);
    }
}
