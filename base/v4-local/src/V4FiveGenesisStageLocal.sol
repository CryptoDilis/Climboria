// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {V4ClosedReserveFixture} from "./V4GenesisLocalFixture.sol";
import {V4DistributionLocal,IV4DistributionControl} from "./V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "./V4GovernancePaymentLocal.sol";
import {V4BoundVestingLocal,IV4VestingControl} from "./V4BoundVestingLocal.sol";
import {V4CanonicalStakeRewardsLocal,IV4CanonicalStakeControl} from "./V4CanonicalStakingLocal.sol";

// Local synthetic issuance, not approved production token.
contract FiveVaultGenesisFixture is ERC20 {
    address[11] public reserves;
    constructor(IV4DistributionControl c,address marketing,address team,address advisor) ERC20("Five vault synthetic","FIVELOCAL"){
        require(block.chainid==31337&&uint160(marketing)>0xffff&&marketing.code.length==0);
        require(team!=advisor&&team!=marketing&&advisor!=marketing);
        for(uint256 i;i<11;++i){
            address r;
            if(i==0)r=address(new V4CanonicalStakeRewardsLocal(IV4CanonicalStakeControl(address(c))));
            else if(i==1||i==2||i==8)r=address(new V4DistributionLocal(c,i));
            else if(i==5||i==6)r=address(new V4GovernancePaymentLocal(c,i));
            else if(i==7||i==9)r=address(new V4BoundVestingLocal(IV4VestingControl(address(c)),i==7?team:advisor,i));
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

/// @notice Single constructor-only stage; no runtime deploy, upgrade, or transfer path.
/// @dev Runtime equality is not proof of constructor execution. Verify creation transaction
/// and independently reproduced artifacts/configuration before trusting a canonical stage.
contract V4FiveGenesisStageLocal {
    error InvalidStage();
    address public controller;
    bytes32 public controllerHash;
    address public marketing;
    FiveVaultGenesisFixture public token;
    bytes32 public manifest;
    constructor(IV4DistributionControl c,address m,address team,address advisor){
        if(block.chainid!=31337||address(c).code.length==0||m==address(c))revert InvalidStage();
        controller=address(c);controllerHash=address(c).codehash;marketing=m;
        token=new FiveVaultGenesisFixture(c,m,team,advisor);
        manifest=_digest();
    }
    function _digest() private view returns(bytes32 h){
        if(block.chainid!=31337||controller.codehash!=controllerHash||
            address(token).codehash!=keccak256(type(FiveVaultGenesisFixture).runtimeCode))revert InvalidStage();
        h=keccak256(abi.encode(block.chainid,address(this),controller,controllerHash,marketing,address(token),address(token).codehash));
        for(uint256 i;i<11;++i){
            address a=token.reserves(i);
            if(a.code.length==0)revert InvalidStage();
            h=keccak256(abi.encode(h,i,a,a.codehash));
        }
    }
    function validate(bytes32 expected) external view {
        if(expected==0||expected!=manifest||_digest()!=expected)revert InvalidStage();
    }
}
