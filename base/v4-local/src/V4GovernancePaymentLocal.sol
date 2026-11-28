// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {IV4DistributionControl} from "./V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "./V4SharedEvidenceLocal.sol";
import {V4MilestoneLocal} from "./V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "./V4DaoAuthorizationLocal.sol";

/// @notice Local-only payment composition. Controller must be authenticated by a future Safe guard.
/// @dev No generic transfer, approval, rebind or recovery. Do not fund with real assets.
contract V4GovernancePaymentLocal {
    using SafeERC20 for IERC20;
    error Denied();
    IERC20 public immutable token;
    IV4DistributionControl public immutable control;
    bytes32 public immutable controlHash;
    uint256 public immutable pool;
    V4SharedEvidenceLocal public registry;
    bytes32 public registryHash;
    bytes32 public tokenHash;
    V4MilestoneLocal public milestone;
    V4DaoAuthorizationLocal public dao;
    bytes32 public policyHash;
    bool private busy;
    event Paid(bytes32 indexed action,bytes32 indexed evidence,address indexed recipient,uint256 amount);
    constructor(IV4DistributionControl c,uint256 p){
        if(block.chainid!=31337||address(c).code.length==0||(p!=5&&p!=6))revert Denied();
        token=IERC20(msg.sender);control=c;controlHash=address(c).codehash;pool=p;
    }
    modifier controlled(){
        if(block.chainid!=31337||msg.sender!=address(control)||address(control).codehash!=controlHash||busy)revert Denied();
        busy=true;_;busy=false;
    }
    // Called only after the token and complete five-member registry have been constructed.
    function bind(address reviewer,V4VoteSourceLocal source,uint256 cap) external controlled {
        if(address(registry)!=address(0)||address(token).code.length==0)revert Denied();
        control.validateConfig();
        V4SharedEvidenceLocal r=control.registry();
        if(r.token()!=address(token)||r.memberCount()!=5||r.memberHash(address(this))!=address(this).codehash||
           r.tokenHash()!=address(token).codehash)revert Denied();
        registry=r;registryHash=address(r).codehash;tokenHash=address(token).codehash;
        if(pool==5){
            milestone=new V4MilestoneLocal(address(this),reviewer,cap);
            policyHash=address(milestone).codehash;
        }else{
            dao=new V4DaoAuthorizationLocal(source,address(token),address(this),cap);
            policyHash=address(dao).codehash;
        }
    }
    function _check(address recipient,uint256 e,uint256 c) private view {
        control.validateConfig();
        if(address(registry)==address(0)||address(control.registry())!=address(registry)||
           address(registry).codehash!=registryHash||address(token).codehash!=tokenHash||
           (pool==5?address(milestone).codehash:address(dao).codehash)!=policyHash||
           e!=control.epoch()||c!=control.expenseContext(recipient)||!control.recipientAllowed(recipient))revert Denied();
    }
    function payMilestone(V4MilestoneLocal.Request calldata x) external controlled {
        if(pool!=5)revert Denied();
        _check(x.recipient,x.epoch,x.context);
        bytes32 id=milestone.digest(x);
        milestone.record(x,control.epoch(),control.expenseContext(x.recipient));
        _pay(id,x.evidence,x.recipient,x.amount);
    }
    function payDao(V4DaoAuthorizationLocal.Request calldata x) external controlled {
        if(pool!=6)revert Denied();
        _check(x.recipient,x.epoch,x.context);
        bytes32 id=dao.digest(x);
        dao.record(x,control.epoch(),control.expenseContext(x.recipient));
        _pay(id,x.evidence,x.recipient,x.amount);
    }
    function _pay(bytes32 id,bytes32 evidence,address recipient,uint256 amount) private {
        registry.consume(evidence,id);
        uint256 beforeVault=token.balanceOf(address(this));
        uint256 beforeRecipient=token.balanceOf(recipient);
        token.safeTransfer(recipient,amount);
        if(token.balanceOf(address(this))!=beforeVault-amount||token.balanceOf(recipient)!=beforeRecipient+amount)revert Denied();
        emit Paid(id,evidence,recipient,amount);
    }
}
