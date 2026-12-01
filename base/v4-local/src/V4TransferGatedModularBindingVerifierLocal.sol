// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4TransferGatedModularProvenanceLocal} from "./V4TransferGatedModularProvenanceLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "./V4TransferGatedModularGenesisLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {V4CanonicalStakePrincipalLocal,V4CanonicalStakeRewardsLocal,IV4CanonicalStakeControl} from "./V4CanonicalStakingLocal.sol";
import {V4DistributionLocal} from "./V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "./V4GovernancePaymentLocal.sol";
import {V4SharedEvidenceLocal} from "./V4SharedEvidenceLocal.sol";
import {V4BoundVestingLocal} from "./V4BoundVestingLocal.sol";
import {V4VoteSourceLocal} from "./V4DaoAuthorizationLocal.sol";
interface ITransferGatedModularReserveIdentityLocal {
    function token() external view returns(address);
    function reserveId() external view returns(uint256);
}

/// @notice Stateless local verifier; exact compiled stage runtime, not creation provenance.
/// @dev The guard creates this exact verifier and pins its runtime in its constructor.
contract V4TransferGatedModularBindingVerifierLocal {
    error InvalidStage();
    // Exact compiler runtime from #1320 run 46587337374; both clean builds must reproduce it.
    bytes32 public constant PROVENANCE_RUNTIME_HASH = 0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199;
    function verify(address stage,bytes32 plan,bytes32 record,address controller,address marketing)
        external view returns(address asset,bytes32 h)
    {
        if(block.chainid!=31337||stage.codehash!=PROVENANCE_RUNTIME_HASH)revert InvalidStage();
        V4TransferGatedModularProvenanceLocal s=V4TransferGatedModularProvenanceLocal(stage);
        asset=address(s.token());h=asset.codehash;
        if(s.controller()!=controller||V4TransferGatedModularGenesisLocal(asset).marketing()!=marketing)revert InvalidStage();
        s.validate(asset,plan,record);
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        if(t.initialSupply()!=888888888000000||t.totalSupply()!=t.initialSupply()||t.totalBurned()!=0||
           t.burnEnabled()||t.controllerHash()!=controller.codehash)revert InvalidStage();
    }

    struct Roles {address controller;address marketing;address reviewer;Safe wallet;V4VoteSourceLocal source;}
    function allocation(uint256 i) public pure returns(uint256){
        if(i>=11)revert InvalidStage();
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
            177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function verifyReserve(address stage,address asset,address controller,uint256 i) external view returns(address a,bytes32 h){
        if(block.chainid!=31337||i>=11||stage.codehash!=PROVENANCE_RUNTIME_HASH||
           controller.code.length==0)revert InvalidStage();
        V4TransferGatedModularProvenanceLocal s=V4TransferGatedModularProvenanceLocal(stage);
        if(address(s.token())!=asset||s.controller()!=controller||s.tokenHash()!=asset.codehash)revert InvalidStage();
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        a=t.reserves(i);h=a.codehash;
        if(a.code.length==0||s.reserveAddress(i)!=a||s.reserveHash(i)!=h||t.balanceOf(a)!=allocation(i))revert InvalidStage();
        for(uint256 j;j<i;++j)if(a==t.reserves(j))revert InvalidStage();
        if(i==5||i==6){
            V4GovernancePaymentLocal v=V4GovernancePaymentLocal(a);
            if(address(v.control())!=controller||address(v.token())!=asset||v.pool()!=i)revert InvalidStage();
        }else if(i==1||i==2||i==8){
            V4DistributionLocal v=V4DistributionLocal(a);
            if(address(v.control())!=controller||address(v.token())!=asset||v.pool()!=i)revert InvalidStage();
        }else{
            if(ITransferGatedModularReserveIdentityLocal(a).token()!=asset||ITransferGatedModularReserveIdentityLocal(a).reserveId()!=i)revert InvalidStage();
        }
    }
    function verifyVesting(address a,uint256 p,Roles calldata r) external view returns(address b){
        if(block.chainid!=31337||(p!=7&&p!=9))revert InvalidStage();
        V4BoundVestingLocal v=V4BoundVestingLocal(a);b=v.beneficiary();
        if(address(v.control())!=r.controller||v.controlHash()!=r.controller.codehash||v.allocation()!=allocation(p)||
           v.reserveId()!=p||v.start()==0||v.start()>block.timestamp||uint160(b)<=0xffff||b.code.length!=0||
           r.wallet.isOwner(b)||b==r.marketing||b==r.reviewer||r.source.weight(b)!=0)revert InvalidStage();
    }

    function verifyLegacy(address a,address controller) external view {
        V4BurnAwareLegacyReserveLocal x=V4BurnAwareLegacyReserveLocal(a);
        if(block.chainid!=31337||x.active()||x.paid()!=0||x.tokenHash()!=0||x.commitment()==0||
           x.controller()!=controller||x.controllerHash()!=controller.codehash)revert InvalidStage();
    }
    // Construct the exact registry from authenticated provenance, not a caller-selected member list.
    // The helper retains no authority; only the provenance controller can request its registry.
    function createRegistry(address stage,address asset) external returns(V4SharedEvidenceLocal registry){
        if(block.chainid!=31337||stage.codehash!=PROVENANCE_RUNTIME_HASH)revert InvalidStage();
        V4TransferGatedModularProvenanceLocal p=V4TransferGatedModularProvenanceLocal(stage);
        if(p.controller()!=msg.sender||p.controllerHash()!=msg.sender.codehash||
           address(p.token())!=asset||p.tokenHash()!=asset.codehash||p.record()==0)revert InvalidStage();
        uint256[5] memory ids=[uint256(1),2,5,6,8];
        address[] memory members=new address[](5);
        for(uint256 i;i<5;++i){
            uint256 id=ids[i];address a=p.reserveAddress(id);
            if(a.code.length==0||a.codehash!=p.reserveHash(id)||
               V4TransferGatedModularGenesisLocal(asset).reserves(id)!=a)revert InvalidStage();
            members[i]=a;
        }
        registry=new V4SharedEvidenceLocal(asset,members);
    }
    // Creates exact compiled principal only; no retained authority or custody.
    function createStakePrincipal(address reserve,address asset,address controller) external returns(V4CanonicalStakePrincipalLocal p){
        V4CanonicalStakeRewardsLocal r=V4CanonicalStakeRewardsLocal(reserve);
        if(block.chainid!=31337||msg.sender!=controller||address(r.control())!=controller||
           r.controlHash()!=controller.codehash||address(r.token())!=asset||r.reserveId()!=0||
           r.ALLOCATION()!=allocation(0)||address(r.principal())!=address(0))revert InvalidStage();
        p=new V4CanonicalStakePrincipalLocal(IERC20(asset),r.start(),IV4CanonicalStakeControl(controller));
    }
}
