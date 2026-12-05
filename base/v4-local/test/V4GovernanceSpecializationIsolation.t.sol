// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {IV4DistributionControl} from "../src/V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";

/// @notice Local-only payment composition. Controller must be authenticated by a future Safe guard.
/// @dev No generic transfer, approval, rebind or recovery. Do not fund with real assets.
contract V4GovernancePool5SizeExperiment {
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
        if(block.chainid!=31337||address(c).code.length==0||p!=5)revert Denied();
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
        milestone=new V4MilestoneLocal(address(this),reviewer,cap);
        policyHash=address(milestone).codehash;
    }
    function _check(address recipient,uint256 e,uint256 c) private view {
        control.validateConfig();
        if(address(registry)==address(0)||address(control.registry())!=address(registry)||
           address(registry).codehash!=registryHash||address(token).codehash!=tokenHash||
           address(milestone).codehash!=policyHash||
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
        revert Denied();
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

/// @notice Local-only payment composition. Controller must be authenticated by a future Safe guard.
/// @dev No generic transfer, approval, rebind or recovery. Do not fund with real assets.
contract V4GovernancePool6SizeExperiment {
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
        if(block.chainid!=31337||address(c).code.length==0||p!=6)revert Denied();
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
        dao=new V4DaoAuthorizationLocal(source,address(token),address(this),cap);
        policyHash=address(dao).codehash;
    }
    function _check(address recipient,uint256 e,uint256 c) private view {
        control.validateConfig();
        if(address(registry)==address(0)||address(control.registry())!=address(registry)||
           address(registry).codehash!=registryHash||address(token).codehash!=tokenHash||
           address(dao).codehash!=policyHash||
           e!=control.epoch()||c!=control.expenseContext(recipient)||!control.recipientAllowed(recipient))revert Denied();
    }
    function payMilestone(V4MilestoneLocal.Request calldata x) external controlled {
        revert Denied();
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

interface IV4SpecializationVm {
    function prank(address) external;
    function chainId(uint256) external;
}
contract V4GovernanceSpecializationIsolationTest {
    IV4SpecializationVm private constant vm=IV4SpecializationVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    function testSpecializedRoleConstructorsAndWrongRoleCalls() external {
        vm.chainId(31337);
        IV4DistributionControl c=IV4DistributionControl(address(this));
        V4GovernancePool5SizeExperiment a=new V4GovernancePool5SizeExperiment(c,5);
        V4GovernancePool6SizeExperiment b=new V4GovernancePool6SizeExperiment(c,6);
        require(a.pool()==5 && b.pool()==6,"role mismatch");
        require(address(a.token())==address(this)&&address(b.token())==address(this),"token mismatch");
        try new V4GovernancePool5SizeExperiment(c,6) { revert("wrong pool accepted"); } catch {}
        try new V4GovernancePool6SizeExperiment(c,5) { revert("wrong pool accepted"); } catch {}
        V4DaoAuthorizationLocal.Request memory d;
        V4MilestoneLocal.Request memory m;
        try a.payDao(d) { revert("wrong role accepted"); } catch(bytes memory reason) { require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"wrong revert"); }
        try b.payMilestone(m) { revert("wrong role accepted"); } catch(bytes memory reason) { require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"wrong revert"); }
        vm.prank(address(0xBAD));
        try a.payMilestone(m) { revert("unauthorized payment"); } catch(bytes memory reason) { require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"wrong revert"); }
        vm.prank(address(0xBAD));
        try b.payDao(d) { revert("unauthorized payment"); } catch(bytes memory reason) { require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"wrong revert"); }
        vm.chainId(8453);
        try new V4GovernancePool5SizeExperiment(c,5) { revert("public chain accepted"); } catch {}
        try new V4GovernancePool6SizeExperiment(c,6) { revert("public chain accepted"); } catch {}
        vm.chainId(31337);
    }
}
