// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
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

/** Synthetic token/controller fixture; no production authority or assets. */
contract V4SpecializationHarness is IV4DistributionControl {
    V4SharedEvidenceLocal public override registry;
    uint256 public override epoch=1;
    uint256 private context=2;
    bool private blockedRecipient;
    bool private invalidConfig;
    mapping(address=>uint256) public balanceOf;
    bool public failTransfer;
    error Denied();
    function validateConfig() external view override {if(invalidConfig)revert Denied();}
    function recipientAllowed(address a) external view override returns(bool){return !blockedRecipient&&a==address(0x123456);}
    function expenseContext(address) external view override returns(uint256){return context;}
    function setSecurityState(uint256 e,uint256 c,bool blocked,bool invalid) external {
        epoch=e;context=c;blockedRecipient=blocked;invalidConfig=invalid;
    }
    function transfer(address to,uint256 amount) external returns(bool){
        if(failTransfer)return false;
        balanceOf[msg.sender]-=amount;balanceOf[to]+=amount;return true;
    }
    function setFailure(bool f) external {failTransfer=f;}
    function setup(V4VoteSourceLocal source,address reviewer) external returns(V4GovernancePool5SizeExperiment a,V4GovernancePool6SizeExperiment b){
        a=new V4GovernancePool5SizeExperiment(this,5);
        b=new V4GovernancePool6SizeExperiment(this,6);
        address[] memory members=new address[](5);
        members[0]=address(a);members[1]=address(b);
        for(uint256 i=2;i<5;i++)members[i]=address(new V4SpecializationMember());
        registry=new V4SharedEvidenceLocal(address(this),members);
        balanceOf[address(a)]=1000;balanceOf[address(b)]=1000;
        a.bind(reviewer,source,100);b.bind(reviewer,source,100);
    }
    function setupCanonical(V4VoteSourceLocal source,address reviewer) external returns(V4GovernancePaymentLocal a,V4GovernancePaymentLocal b){
        a=new V4GovernancePaymentLocal(this,5);b=new V4GovernancePaymentLocal(this,6);
        address[] memory members=new address[](5);
        members[0]=address(a);members[1]=address(b);
        for(uint256 i=2;i<5;i++)members[i]=address(new V4SpecializationMember());
        registry=new V4SharedEvidenceLocal(address(this),members);
        balanceOf[address(a)]=1000;balanceOf[address(b)]=1000;
        a.bind(reviewer,source,100);b.bind(reviewer,source,100);
    }
    function canonicalMilestonePay(V4GovernancePaymentLocal a,V4MilestoneLocal.Request calldata m) external {a.payMilestone(m);}
    function canonicalDaoPay(V4GovernancePaymentLocal b,V4DaoAuthorizationLocal.Request calldata d) external {b.payDao(d);}
    function milestonePay(V4GovernancePool5SizeExperiment a,V4MilestoneLocal.Request calldata m) external {a.payMilestone(m);}
    function daoPay(V4GovernancePool6SizeExperiment b,V4DaoAuthorizationLocal.Request calldata d) external {b.payDao(d);}
}
contract V4SpecializationMember {}
interface IV4SpecializationTimeVm {function warp(uint256) external;function prank(address) external;function chainId(uint256) external;function etch(address,bytes calldata) external;}
contract V4GovernanceSpecializationBoundTest {
    IV4SpecializationTimeVm private constant vm=IV4SpecializationTimeVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant REVIEWER=address(0x234567);
    address private constant VOTER=address(0x345678);
    address private constant RECIPIENT=address(0x123456);
    function testBoundSpecializationPaymentReplayAndRollback() external {
        vm.chainId(31337);vm.warp(100 days);
        address[] memory voters=new address[](1);voters[0]=VOTER;
        uint256[] memory weights=new uint256[](1);weights[0]=1;
        V4VoteSourceLocal source=new V4VoteSourceLocal(voters,weights,1,1 days);
        V4SpecializationHarness h=new V4SpecializationHarness();
        (V4GovernancePool5SizeExperiment a,V4GovernancePool6SizeExperiment b)=h.setup(source,REVIEWER);
        require(address(a.dao())==address(0)&&address(b.milestone())==address(0),"opposite policy exists");
        V4MilestoneLocal.Request memory m=V4MilestoneLocal.Request(bytes32(uint256(1)),bytes32(uint256(2)),RECIPIENT,10,1,2,block.timestamp+10 days,bytes32(uint256(3)));
        V4DaoAuthorizationLocal.Request memory d=V4DaoAuthorizationLocal.Request(RECIPIENT,20,bytes32(uint256(4)),1,2,block.timestamp+10 days,bytes32(uint256(5)));
        bytes32 mid=a.milestone().digest(m);bytes32 did=b.dao().digest(d);
        V4MilestoneLocal policy=a.milestone();
        vm.prank(REVIEWER);policy.approve(m);
        vm.prank(VOTER);source.propose(did);
        vm.prank(VOTER);source.vote(did,true);
        vm.warp(block.timestamp+4 days);
        h.setFailure(true);
        try h.milestonePay(a,m){revert("failed transfer accepted");}catch{}
        try h.daoPay(b,d){revert("failed transfer accepted");}catch{}
        (,uint8 state)=a.milestone().approvals(mid);
        require(state==1&&a.milestone().spent()==0&&b.dao().spent()==0&&!b.dao().consumed(did),"policy rollback");
        (address mv,)=h.registry().consumed(m.evidence);(address dv,)=h.registry().consumed(d.evidence);
        require(mv==address(0)&&dv==address(0)&&h.balanceOf(RECIPIENT)==0,"registry or balance rollback");
        h.setFailure(false);h.milestonePay(a,m);h.daoPay(b,d);
        require(h.balanceOf(RECIPIENT)==30&&h.balanceOf(address(a))==990&&h.balanceOf(address(b))==980,"payment delta");
        require(a.milestone().spent()==10&&b.dao().spent()==20&&b.dao().consumed(did),"policy state");
        (mv,)=h.registry().consumed(m.evidence);(dv,)=h.registry().consumed(d.evidence);
        require(mv==address(a)&&dv==address(b),"registry state");
        try h.milestonePay(a,m){revert("replay accepted");}catch{}
        try h.daoPay(b,d){revert("replay accepted");}catch{}
        require(h.balanceOf(RECIPIENT)==30,"replay balance");
    }
}

contract V4GovernanceSpecializationDifferentialTest {
    IV4SpecializationTimeVm private constant vm=IV4SpecializationTimeVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant REVIEWER=address(0x234567);
    address private constant VOTER=address(0x345678);
    address private constant RECIPIENT=address(0x123456);
    function _vote(V4VoteSourceLocal source,bytes32 id) private {
        vm.prank(VOTER);source.propose(id);
        vm.prank(VOTER);source.vote(id,true);
    }
    struct Scenario {
        V4VoteSourceLocal source;
        V4SpecializationHarness h;
        V4GovernancePaymentLocal p;
        V4GovernancePaymentLocal q;
        V4MilestoneLocal milestone;
        V4DaoAuthorizationLocal dao;
        V4MilestoneLocal.Request m;
        V4DaoAuthorizationLocal.Request d;
        bytes32 id;
    }
    function _prepare(bool specialized) private returns(Scenario memory t) {
        vm.warp(100 days);
        address[] memory voters=new address[](1);voters[0]=VOTER;
        uint256[] memory weights=new uint256[](1);weights[0]=1;
        t.source=new V4VoteSourceLocal(voters,weights,1,1 days);
        t.h=new V4SpecializationHarness();
        if(specialized){
            (V4GovernancePool5SizeExperiment x,V4GovernancePool6SizeExperiment y)=t.h.setup(t.source,REVIEWER);
            t.p=V4GovernancePaymentLocal(address(x));t.q=V4GovernancePaymentLocal(address(y));
        }else{
            (t.p,t.q)=t.h.setupCanonical(t.source,REVIEWER);
        }
        t.milestone=t.p.milestone();t.dao=t.q.dao();
        bytes32 evidence=bytes32(uint256(42));
        t.m=V4MilestoneLocal.Request(bytes32(uint256(1)),evidence,RECIPIENT,10,1,2,block.timestamp+10 days,bytes32(uint256(3)));
        t.d=V4DaoAuthorizationLocal.Request(RECIPIENT,20,evidence,1,2,block.timestamp+10 days,bytes32(uint256(5)));
        t.id=t.dao.digest(t.d);
        vm.prank(REVIEWER);t.milestone.approve(t.m);
        _vote(t.source,t.id);
        vm.warp(block.timestamp+4 days);
    }
    function _assertRejectedReuse(Scenario memory t) private {
        try t.h.canonicalDaoPay(t.q,t.d){revert("cross pool reuse accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"unexpected error");
        }
        (address vault,bytes32 proposal)=t.h.registry().consumed(t.m.evidence);
        require(vault==address(t.p)&&proposal==t.milestone.digest(t.m),"wrong evidence owner");
        require(!t.dao.consumed(t.id)&&!t.dao.usedEvidence(t.m.evidence)&&t.dao.spent()==0,"DAO rollback");
        require(t.h.balanceOf(RECIPIENT)==10&&t.h.balanceOf(address(t.p))==990&&t.h.balanceOf(address(t.q))==1000,"cross pool balances");
    }
    function _scenario(bool specialized) private returns(bytes32) {
        Scenario memory t=_prepare(specialized);
        t.h.canonicalMilestonePay(t.p,t.m);
        _assertRejectedReuse(t);
        t.d.evidence=bytes32(uint256(43));
        _vote(t.source,t.dao.digest(t.d));
        vm.warp(block.timestamp+4 days);
        t.h.canonicalDaoPay(t.q,t.d);
        require(t.dao.spent()==20&&t.milestone.spent()==10&&t.h.balanceOf(RECIPIENT)==30,"successful recovery");
        return keccak256(abi.encode(t.h.balanceOf(address(t.p)),t.h.balanceOf(address(t.q)),t.h.balanceOf(RECIPIENT),t.milestone.spent(),t.dao.spent(),t.dao.usedEvidence(t.d.evidence)));
    }
    function testCanonicalAndSpecializedCrossPoolEvidenceEquivalence() external {
        vm.chainId(31337);
        bytes32 canonical=_scenario(false);
        require(canonical==_scenario(true),"differential state mismatch");
    }
    function _reverseScenario(bool specialized) private returns(bytes32) {
        Scenario memory t=_prepare(specialized);
        t.h.canonicalDaoPay(t.q,t.d);
        try t.h.canonicalMilestonePay(t.p,t.m){revert("reverse cross pool reuse accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"unexpected error");
        }
        (address vault,bytes32 proposal)=t.h.registry().consumed(t.m.evidence);
        require(vault==address(t.q)&&proposal==t.id,"reverse evidence owner");
        (,uint8 state)=t.milestone.approvals(t.milestone.digest(t.m));
        require(state==1&&!t.milestone.usedMilestone(t.m.milestone)&&!t.milestone.usedEvidence(t.m.evidence)&&t.milestone.spent()==0,"milestone rollback");
        require(t.h.balanceOf(RECIPIENT)==20&&t.h.balanceOf(address(t.p))==1000&&t.h.balanceOf(address(t.q))==980,"reverse balances");
        t.m.evidence=bytes32(uint256(44));
        vm.prank(REVIEWER);t.milestone.approve(t.m);
        vm.warp(block.timestamp+3 days);
        t.h.canonicalMilestonePay(t.p,t.m);
        require(t.milestone.spent()==10&&t.dao.spent()==20&&t.h.balanceOf(RECIPIENT)==30,"reverse recovery");
        return keccak256(abi.encode(t.h.balanceOf(address(t.p)),t.h.balanceOf(address(t.q)),t.h.balanceOf(RECIPIENT),t.milestone.spent(),t.dao.spent()));
    }
    function testCanonicalAndSpecializedReverseEvidenceEquivalence() external {
        vm.chainId(31337);
        bytes32 canonical=_reverseScenario(false);
        require(canonical==_reverseScenario(true),"reverse state mismatch");
    }
    function _assertBothDenied(Scenario memory t) private {
        try t.h.canonicalMilestonePay(t.p,t.m){revert("mutated dependency accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"unexpected milestone error");
        }
        try t.h.canonicalDaoPay(t.q,t.d){revert("mutated dependency accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"unexpected DAO error");
        }
        require(t.h.balanceOf(RECIPIENT)==0&&t.h.balanceOf(address(t.p))==1000&&t.h.balanceOf(address(t.q))==1000,"mutation balance");
        require(t.milestone.spent()==0&&t.dao.spent()==0,"mutation spent");
    }
    function _mutationScenario(bool specialized) private {
        Scenario memory t=_prepare(specialized);
        address registry=address(t.h.registry());
        bytes memory original=registry.code;
        vm.etch(registry,hex"00");
        _assertBothDenied(t);
        vm.etch(registry,original);
        (address restoredVault,)=t.h.registry().consumed(t.m.evidence);
        require(restoredVault==address(0),"registry mutation evidence");
        bytes memory mcode=address(t.milestone).code;
        bytes memory dcode=address(t.dao).code;
        vm.etch(address(t.milestone),hex"00");
        vm.etch(address(t.dao),hex"00");
        vm.prank(address(t.h));
        try t.p.payMilestone(t.m){revert("mutated milestone accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"unexpected milestone error");
        }
        vm.prank(address(t.h));
        try t.q.payDao(t.d){revert("mutated DAO accepted");}catch(bytes memory reason){
            require(keccak256(reason)==keccak256(abi.encodeWithSignature("Denied()")),"unexpected DAO error");
        }
        vm.etch(address(t.milestone),mcode);
        vm.etch(address(t.dao),dcode);
        require(t.milestone.spent()==0&&t.dao.spent()==0&&t.h.balanceOf(RECIPIENT)==0,"policy mutation state");
        (address vault,)=t.h.registry().consumed(t.m.evidence);
        require(vault==address(0),"policy mutation evidence");
        t.h.canonicalMilestonePay(t.p,t.m);
        require(t.h.balanceOf(RECIPIENT)==10&&t.milestone.spent()==10,"restored dependency recovery");
    }
    function testCanonicalAndSpecializedRuntimeMutationRejected() external {
        vm.chainId(31337);
        _mutationScenario(false);
        _mutationScenario(true);
    }

    function _assertUnconsumed(Scenario memory t) private view {
        (address vault,bytes32 proposal)=t.h.registry().consumed(t.m.evidence);
        require(vault==address(0)&&proposal==0,"stale context evidence consumed");
        (,uint8 state)=t.milestone.approvals(t.milestone.digest(t.m));
        require(state==1&&!t.milestone.usedEvidence(t.m.evidence)&&!t.milestone.usedMilestone(t.m.milestone),"stale milestone state");
        require(!t.dao.consumed(t.id)&&!t.dao.usedEvidence(t.d.evidence),"stale DAO state");
    }
    function _contextScenario(bool specialized) private {
        Scenario memory t=_prepare(specialized);
        t.h.setSecurityState(2,2,false,false);
        _assertBothDenied(t);_assertUnconsumed(t);
        t.h.setSecurityState(1,4,false,false);
        _assertBothDenied(t);_assertUnconsumed(t);
        t.h.setSecurityState(1,3,false,false);
        _assertBothDenied(t);_assertUnconsumed(t);
        t.h.setSecurityState(1,2,true,false);
        _assertBothDenied(t);_assertUnconsumed(t);
        t.h.setSecurityState(1,2,false,true);
        _assertBothDenied(t);_assertUnconsumed(t);
        t.h.setSecurityState(1,2,false,false);
        t.h.canonicalDaoPay(t.q,t.d);
        require(t.dao.spent()==20&&t.h.balanceOf(RECIPIENT)==20,"restored context recovery");
        (address vault,bytes32 id)=t.h.registry().consumed(t.d.evidence);
        require(vault==address(t.q)&&id==t.id,"restored evidence");
    }
    function testCanonicalAndSpecializedRejectStaleSecurityContext() external {
        vm.chainId(31337);
        _contextScenario(false);
        _contextScenario(true);
    }

}
