// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {V4LocalEpochGuard,V4LocalGuardBootstrap} from "./V4LocalEpochGuard.sol";
import {V4DistributionGenesisLocal,V4DistributionGenesisDeployer} from "./V4DistributionGenesisLocal.sol";
import {V4DistributionLocal} from "./V4DistributionLocal.sol";
import {V4SharedEvidenceLocal} from "./V4SharedEvidenceLocal.sol";

contract V4DistributionGuardLocal is V4LocalEpochGuard {
    V4DistributionGenesisDeployer public immutable deployer;
    bytes32 public immutable deployerHash;
    V4DistributionGenesisLocal public token;
    mapping(uint256=>V4DistributionLocal) public vaults;
    mapping(uint256=>bytes32) public vaultHash;
    V4SharedEvidenceLocal private evidenceRegistry;
    bytes32 public registryHash;
    bytes32 public tokenHash;
    bool private issuing;
    mapping(address=>uint256) public expenseContext;
    event LocalIssued(address indexed asset,address indexed reserve,address indexed marketing);
    event ContextChanged(address indexed recipient,uint256 context);
    constructor(Safe account,address implementation,V4DistributionGenesisDeployer helper) V4LocalEpochGuard(account,implementation){
        if(address(helper).code.length==0)revert InvalidConfig();
        deployer=helper;deployerHash=address(helper).codehash;
    }
    function _current(uint256 expected,uint256 afterTime,uint256 untilTime) private view {
        validateConfig();_authorizationWindow(afterTime,untilTime);
        if(!transactionActive||epoch!=expected||issuing)revert Forbidden();
    }
    function _bound() private view {
        if(address(token)==address(0)||address(token).codehash!=tokenHash||address(evidenceRegistry).codehash!=registryHash)revert InvalidConfig();
        for(uint256 i;i<3;++i){uint256 p=i==2?8:i+1;if(address(vaults[p]).codehash!=vaultHash[p])revert InvalidConfig();}
    }
    function registry() external view returns(V4SharedEvidenceLocal){_bound();return evidenceRegistry;}
    function _vault(uint256 pool) private view returns(V4DistributionLocal v){v=vaults[pool];if(address(v)==address(0))revert Forbidden();
    }
    function issueLocal(uint256 expected,address marketing,uint256 afterTime,uint256 untilTime) external onlyWallet {
        _current(expected,afterTime,untilTime);
        if(address(token)!=address(0)||wallet.isOwner(marketing)||marketing==address(wallet)||marketing==address(this)||
           marketing==singleton||marketing==address(deployer)||marketing.code.length!=0||marketing==pending.newOwner||
           address(deployer).codehash!=deployerHash)revert Forbidden();
        issuing=true;
        V4DistributionGenesisLocal t=deployer.deploy(marketing);
        if(address(deployer).codehash!=deployerHash||
           t.totalSupply()!=888888888000000||t.balanceOf(marketing)!=3111111108000||
           t.balanceOf(address(wallet))!=0||t.balanceOf(address(this))!=0||t.balanceOf(address(deployer))!=0||
           t.balanceOf(address(t))!=0)revert InvalidConfig();
        for(uint256 i;i<11;++i)if(t.balanceOf(t.reserves(i))!=t.reserveAmount(i))revert InvalidConfig();
        address[] memory members=new address[](3);
        for(uint256 i;i<3;++i){
            uint256 p=i==2?8:i+1;V4DistributionLocal v=V4DistributionLocal(t.reserves(p));
            if(address(v.control())!=address(this)||address(v.token())!=address(t)||v.pool()!=p||v.start()!=block.timestamp)revert InvalidConfig();
            members[i]=address(v);vaults[p]=v;vaultHash[p]=address(v).codehash;
        }
        V4SharedEvidenceLocal r=new V4SharedEvidenceLocal(address(t),members);
        token=t;tokenHash=address(t).codehash;evidenceRegistry=r;registryHash=address(r).codehash;issuing=false;
        emit LocalIssued(address(t),address(r),marketing);
    }
    function _roleAllowed(address a) private view returns(bool){
        if(a==address(0)||uint160(a)<=0xffff||a.code.length!=0||wallet.isOwner(a)||a==address(wallet)||
           a==address(this)||a==singleton||a==address(deployer)||a==token.marketingWallet()||a==address(token)||a==address(evidenceRegistry)||
           (pending.digest!=0&&block.timestamp<pending.expiresAt&&a==pending.newOwner))return false;
        // Reserved addresses stay excluded even if code is absent.
        for(uint256 i;i<11;++i)if(a==token.reserves(i))return false;
        return true;
    }
    function recipientAllowed(address a) external view returns(bool){
        validateConfig();_bound();
        return expenseContext[a]%2==0&&_roleAllowed(a);
    }
    function _onNomination(address a) internal override {
        // Conservative local policy: both incoming and outgoing owner require fresh release.
        _mark(a);_mark(pending.oldOwner);
    }
    function _mark(address a) private {
        uint256 c=expenseContext[a];expenseContext[a]=c+1+c%2;emit ContextChanged(a,expenseContext[a]);
    }
    function releaseRecipient(uint256 expected,address recipient,uint256 context,uint256 afterTime,uint256 untilTime) external onlyWallet{
        _current(expected,afterTime,untilTime);_bound();
        if(context%2!=1||expenseContext[recipient]!=context||!_roleAllowed(recipient))revert Forbidden();
        expenseContext[recipient]=context+1;emit ContextChanged(recipient,context+1);
    }
    function proposeDistribution(uint256 expected,uint256 pool,address recipient,uint256 amount,bytes32 evidence,uint256 month,bytes32 salt,uint256 context,uint256 afterTime,uint256 untilTime) external onlyWallet returns(bytes32){
        _current(expected,afterTime,untilTime);_bound();
        return _vault(pool).propose(recipient,amount,evidence,month,salt,context);
    }
    function cancelDistribution(uint256 expected,uint256 pool,bytes32 id,uint256 afterTime,uint256 untilTime) external onlyWallet{
        _current(expected,afterTime,untilTime);_bound();_vault(pool).cancel(id);
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){
        return !issuing&&(address(token)==address(0)||a!=token.marketingWallet());
    }
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        if(issuing)return false;
        if(address(token)==address(0))return selector==this.issueLocal.selector&&len==132;
        return (selector==this.proposeDistribution.selector&&len==324)||(selector==this.cancelDistribution.selector&&len==164)||
            (selector==this.releaseRecipient.selector&&len==164);
    }
}
contract V4DistributionFactoryLocal {
    Safe public immutable singleton;
    V4LocalGuardBootstrap public immutable bootstrap;
    V4DistributionGenesisDeployer public immutable helper;
    constructor(){
        require(block.chainid==31337);
        // Compile and create the exact helper; do not accept caller-selected code.
        singleton=new Safe();bootstrap=new V4LocalGuardBootstrap();helper=new V4DistributionGenesisDeployer();
    }
    function create(address[] calldata owners) external returns(Safe wallet,V4DistributionGuardLocal guard){
        require(block.chainid==31337&&owners.length==5);
        for(uint256 i;i<5;++i)require(owners[i].code.length==0);
        wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4DistributionGuardLocal(wallet,address(singleton),helper);
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        guard.validateConfig();
    }
}
