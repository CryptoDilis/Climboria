// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {V4ClosedReserveFixture} from "../src/V4GenesisLocalFixture.sol";
import {V4DistributionLocal,IV4DistributionControl} from "../src/V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "../src/V4SharedEvidenceLocal.sol";
import {V4MilestoneLocal} from "../src/V4MilestoneLocal.sol";
import {V4VoteSourceLocal,V4DaoAuthorizationLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
interface VmFive {
    function chainId(uint256) external;
    function warp(uint256) external;
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
// Synthetic genesis ONLY. Uses test-controller, not actual Safe or operational custody.
contract FiveVaultGenesisFixture is ERC20 {
    address[11] public reserves;
    constructor(IV4DistributionControl c,address marketing) ERC20("Five vault synthetic","FIVELOCAL"){
        require(block.chainid==31337&&uint160(marketing)>0xffff&&marketing.code.length==0);
        for(uint256 i;i<11;++i){
            address r;
            if(i==1||i==2||i==8)r=address(new V4DistributionLocal(c,i));
            else if(i==5||i==6)r=address(new V4GovernancePaymentLocal(c,i));
            else r=address(new V4ClosedReserveFixture(i));
            reserves[i]=r;_mint(r,reserveAmount(i));
        }
        _mint(marketing,3111111108000);require(totalSupply()==888888888000000);
    }
    function reserveAmount(uint256 i) public pure returns(uint256){
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
            177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function decimals() public pure override returns(uint8){return 6;}
}
contract V4FiveVaultLocalTest is IV4DistributionControl {
    VmFive constant vm=VmFive(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x100001);
    address constant PAYEE=address(0x100002);
    address constant REVIEWER=address(0x100003);
    address constant A=address(0x100004);
    address constant B=address(0x100005);
    uint256 public override epoch=1;
    mapping(address=>uint256) public override expenseContext;
    V4SharedEvidenceLocal public override registry;
    FiveVaultGenesisFixture token;
    V4GovernancePaymentLocal m;V4GovernancePaymentLocal d;
    V4MilestoneLocal milestone;V4DaoAuthorizationLocal dao;
    V4VoteSourceLocal source;
    V4DistributionLocal tournament;
    function validateConfig() external view override {
        require(block.chainid==31337&&address(registry)!=address(0));
    }
    function recipientAllowed(address a) external view override returns(bool){
        return a==PAYEE&&expenseContext[a]%2==0;
    }
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        token=new FiveVaultGenesisFixture(this,MARKETING);
        address[] memory members=new address[](5);
        members[0]=token.reserves(1);members[1]=token.reserves(2);members[2]=token.reserves(5);
        members[3]=token.reserves(6);members[4]=token.reserves(8);
        registry=new V4SharedEvidenceLocal(address(token),members);
        address[] memory voters=new address[](2);voters[0]=A;voters[1]=B;
        uint256[] memory weights=new uint256[](2);weights[0]=1;weights[1]=1;
        source=new V4VoteSourceLocal(voters,weights,2,1 days);
        m=V4GovernancePaymentLocal(members[2]);d=V4GovernancePaymentLocal(members[3]);
        m.bind(REVIEWER,source,1000);d.bind(REVIEWER,source,1000);
        milestone=m.milestone();dao=d.dao();tournament=V4DistributionLocal(members[0]);
    }
    function mreq(uint256 n,uint256 amount) private pure returns(V4MilestoneLocal.Request memory){
        return V4MilestoneLocal.Request(bytes32(n+100),bytes32(n),PAYEE,amount,1,0,START+10 days,bytes32(n+200));
    }
    function dreq(uint256 n,uint256 amount) private pure returns(V4DaoAuthorizationLocal.Request memory){
        return V4DaoAuthorizationLocal.Request(PAYEE,amount,bytes32(n),1,0,START+10 days,bytes32(n+300));
    }
    function approve(V4MilestoneLocal.Request memory x) private {vm.prank(REVIEWER);milestone.approve(x);}
    function vote(V4DaoAuthorizationLocal.Request memory x) private {
        bytes32 id=dao.digest(x);vm.prank(A);source.propose(id);
        vm.prank(A);source.vote(id,true);vm.prank(B);source.vote(id,true);
    }
    function testExactGenesisAndFixedFiveMembers() public view {
        require(token.totalSupply()==888888888000000&&registry.memberCount()==5&&registry.token()==address(token));
        for(uint256 i;i<11;++i){
            address r=token.reserves(i);require(token.balanceOf(r)==token.reserveAmount(i));
            bool member=i==1||i==2||i==5||i==6||i==8;
            require(member?registry.memberHash(r)==r.codehash:registry.memberHash(r)==0);
        }
        require(token.balanceOf(MARKETING)==3111111108000);
    }
    function testIndependentGovernancePaymentsAndExactBalances() public {
        V4MilestoneLocal.Request memory x=mreq(1,10);V4DaoAuthorizationLocal.Request memory y=dreq(2,20);
        approve(x);vote(y);vm.warp(START+3 days);m.payMilestone(x);d.payDao(y);
        require(token.balanceOf(PAYEE)==30&&milestone.spent()==10&&dao.spent()==20);
        require(token.balanceOf(address(m))==token.reserveAmount(5)-10&&token.balanceOf(address(d))==token.reserveAmount(6)-20);
        (address a,bytes32 id)=registry.consumed(x.evidence);require(a==address(m)&&id==milestone.digest(x));
        (a,id)=registry.consumed(y.evidence);require(a==address(d)&&id==dao.digest(y));
    }
    function testCrossDistributionEvidenceBlocksGovernancePayment() public {
        V4MilestoneLocal.Request memory x=mreq(1,10);approve(x);
        bytes32 id=tournament.propose(PAYEE,5,x.evidence,0,bytes32(uint256(999)),0);
        vm.warp(START+3 days);tournament.execute(id);
        vm.expectRevert();m.payMilestone(x);
        require(milestone.spent()==0&&!milestone.usedMilestone(x.milestone)&&token.balanceOf(PAYEE)==5);
    }
    function testGovernanceFirstBlocksExistingDistribution() public {
        V4DaoAuthorizationLocal.Request memory y=dreq(1,20);vote(y);
        bytes32 id=tournament.propose(PAYEE,5,y.evidence,0,bytes32(uint256(999)),0);
        vm.warp(START+3 days);d.payDao(y);
        vm.expectRevert();tournament.execute(id);
        (uint256 spent,)=tournament.snapshot();require(spent==0&&token.balanceOf(PAYEE)==20);
    }
    function testInsufficientBalanceRollsBackMilestoneAndRegistry() public {
        V4MilestoneLocal.Request memory x=mreq(1,10);approve(x);
        uint256 amount=token.balanceOf(address(m));
        vm.prank(address(m));require(token.transfer(address(this),amount));
        vm.warp(START+3 days);vm.expectRevert();m.payMilestone(x);
        (address a,)=registry.consumed(x.evidence);
        require(a==address(0)&&milestone.spent()==0&&!milestone.usedMilestone(x.milestone));
        require(token.transfer(address(m),amount));m.payMilestone(x);require(token.balanceOf(PAYEE)==10);
    }
    function testInsufficientBalanceRollsBackDaoAndRegistry() public {
        V4DaoAuthorizationLocal.Request memory y=dreq(2,20);vote(y);
        uint256 amount=token.balanceOf(address(d));
        vm.prank(address(d));require(token.transfer(address(this),amount));
        vm.warp(START+3 days);vm.expectRevert();d.payDao(y);
        (address a,)=registry.consumed(y.evidence);
        require(a==address(0)&&dao.spent()==0&&!dao.consumed(dao.digest(y)));
        require(token.transfer(address(d),amount));d.payDao(y);require(token.balanceOf(PAYEE)==20);
    }
    function testControllerEpochContextAndRebindDenied() public {
        V4MilestoneLocal.Request memory x=mreq(1,10);approve(x);vm.warp(START+3 days);
        vm.prank(PAYEE);vm.expectRevert();m.payMilestone(x);
        vm.expectRevert();m.bind(REVIEWER,source,1000);
        epoch=2;vm.expectRevert();m.payMilestone(x);epoch=1;
        expenseContext[PAYEE]=1;vm.expectRevert();m.payMilestone(x);
        expenseContext[PAYEE]=0;vm.chainId(8453);vm.expectRevert();m.payMilestone(x);
        vm.chainId(31337);m.payMilestone(x);require(token.balanceOf(PAYEE)==10);
    }
    function testPinnedPolicyRegistryAndTokenFaults() public {
        V4MilestoneLocal.Request memory x=mreq(1,10);approve(x);vm.warp(START+3 days);
        address[3] memory targets=[address(milestone),address(registry),address(token)];
        for(uint256 i;i<3;++i){
            bytes memory original=targets[i].code;vm.etch(targets[i],hex"60006000f3");
            vm.expectRevert();m.payMilestone(x);vm.etch(targets[i],original);
        }
        require(milestone.spent()==0);m.payMilestone(x);
    }
    function testFuzz_OnlyOneGovernanceVaultPaysSharedEvidence(uint256 raw,bool daoFirst) public {
        uint256 amount=1+raw%1000;
        V4MilestoneLocal.Request memory x=mreq(1,amount);approve(x);
        V4DaoAuthorizationLocal.Request memory y=dreq(1,amount);vote(y);vm.warp(START+3 days);
        if(daoFirst){d.payDao(y);vm.expectRevert();m.payMilestone(x);}
        else{m.payMilestone(x);vm.expectRevert();d.payDao(y);}
        require(token.balanceOf(PAYEE)==amount&&milestone.spent()+dao.spent()==amount);
        require(token.balanceOf(address(m))+token.balanceOf(address(d))+amount==token.reserveAmount(5)+token.reserveAmount(6));
    }
}
