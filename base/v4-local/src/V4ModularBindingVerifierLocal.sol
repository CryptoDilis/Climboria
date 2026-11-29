// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4ModularExactProvenanceLocal} from "./V4ModularExactProvenanceLocal.sol";
import {V4ModularGenesisLocal} from "./V4ModularGenesisLocal.sol";
import {V4LegacyDirectReserveLocal} from "./V4LegacyDirectReserveLocal.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {V4CanonicalStakePrincipalLocal,V4CanonicalStakeRewardsLocal,IV4CanonicalStakeControl} from "./V4CanonicalStakingLocal.sol";
import {V4DistributionLocal} from "./V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "./V4GovernancePaymentLocal.sol";
import {V4BoundVestingLocal} from "./V4BoundVestingLocal.sol";
import {V4VoteSourceLocal} from "./V4DaoAuthorizationLocal.sol";
interface IModularReserveIdentityLocal {
    function token() external view returns(address);
    function reserveId() external view returns(uint256);
}

/// @notice Stateless local verifier; exact compiled stage runtime, not creation provenance.
/// @dev The guard creates this exact verifier and pins its runtime in its constructor.
contract V4ModularBindingVerifierLocal {
    error InvalidStage();
    // Exact compiler runtime from #1269 run 46243041901; both clean builds must reproduce it.
    bytes32 public constant PROVENANCE_RUNTIME_HASH = 0x0e17de41e648fc753feade69965018a2ef5d2646a1735d44ec5905620220627a;
    function verify(address stage,bytes32 plan,bytes32 record,address controller,address marketing)
        external view returns(address asset,bytes32 h)
    {
        if(block.chainid!=31337||stage.codehash!=PROVENANCE_RUNTIME_HASH)revert InvalidStage();
        V4ModularExactProvenanceLocal s=V4ModularExactProvenanceLocal(stage);
        asset=address(s.token());h=asset.codehash;
        if(s.controller()!=controller||V4ModularGenesisLocal(asset).marketing()!=marketing)revert InvalidStage();
        s.validate(asset,plan,record);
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
        V4ModularExactProvenanceLocal s=V4ModularExactProvenanceLocal(stage);
        if(address(s.token())!=asset||s.controller()!=controller||s.tokenHash()!=asset.codehash)revert InvalidStage();
        V4ModularGenesisLocal t=V4ModularGenesisLocal(asset);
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
            if(IModularReserveIdentityLocal(a).token()!=asset||IModularReserveIdentityLocal(a).reserveId()!=i)revert InvalidStage();
        }
    }
    function verifyVesting(address a,uint256 p,Roles calldata r) external view returns(address b){
        if(block.chainid!=31337||(p!=7&&p!=9))revert InvalidStage();
        V4BoundVestingLocal v=V4BoundVestingLocal(a);b=v.beneficiary();
        if(address(v.control())!=r.controller||v.controlHash()!=r.controller.codehash||v.allocation()!=allocation(p)||
           v.reserveId()!=p||v.start()==0||v.start()>block.timestamp||uint160(b)<=0xffff||b.code.length!=0||
           r.wallet.isOwner(b)||b==r.marketing||b==r.reviewer||r.source.weight(b)!=0)revert InvalidStage();
    }

    function verifyLegacyRoles(address a,Roles calldata r,address team,address advisor) external view returns(address[3] memory signers){
        V4LegacyDirectReserveLocal x=V4LegacyDirectReserveLocal(a);
        if(block.chainid!=31337||x.active()||x.approvals()!=0||x.paid()!=0||x.commitment()==0)revert InvalidStage();
        signers=[x.signerA(),x.signerB(),x.signerC()];
        for(uint256 i;i<3;++i){
            address b=signers[i];
            if(uint160(b)<=0xffff||b.code.length!=0||r.wallet.isOwner(b)||b==r.marketing||b==r.reviewer||
               b==team||b==advisor||r.source.weight(b)!=0)revert InvalidStage();
            for(uint256 j;j<i;++j)if(b==signers[j])revert InvalidStage();
        }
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
