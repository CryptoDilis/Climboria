// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {V4ClosedReserveFixture} from "./V4GenesisLocalFixture.sol";
import {V4DistributionLocal,IV4DistributionControl} from "./V4DistributionLocal.sol";
import {V4GovernancePaymentLocal} from "./V4GovernancePaymentLocal.sol";
import {V4BoundVestingLocal,IV4VestingControl} from "./V4BoundVestingLocal.sol";
import {V4CanonicalStakeRewardsLocal,IV4CanonicalStakeControl} from "./V4CanonicalStakingLocal.sol";
import {V4LegacyDirectReserveLocal} from "./V4LegacyDirectReserveLocal.sol";

interface IModularIdentity {
    function token() external view returns(address);
    function reserveId() external view returns(uint256);
    function pool() external view returns(uint256);
}
interface IModularFactoryLocal {
    struct Config {
        address controller;address marketing;address team;address advisor;
        address[3] signers;bytes32 legacyCommitment;
    }
    function create(uint256 id,Config calldata c) external returns(address);
}
abstract contract V4ModularFactoryBoundary {
    error Denied();
    modifier constructorContext(){
        // Only meaningful when executed by delegatecall in a local constructor.
        if(block.chainid!=31337||address(this).code.length!=0)revert Denied();
        _;
    }
}
contract V4ModularStakeFactoryLocal is IModularFactoryLocal,V4ModularFactoryBoundary {
    function create(uint256 id,Config calldata c) external constructorContext returns(address){
        if(id!=0)revert Denied();
        return address(new V4CanonicalStakeRewardsLocal(IV4CanonicalStakeControl(c.controller)));
    }
}
contract V4ModularDistributionFactoryLocal is IModularFactoryLocal,V4ModularFactoryBoundary {
    function create(uint256 id,Config calldata c) external constructorContext returns(address){
        if(id==1||id==2||id==8)return address(new V4DistributionLocal(IV4DistributionControl(c.controller),id));
        if(id==7||id==9)return address(new V4BoundVestingLocal(IV4VestingControl(c.controller),id==7?c.team:c.advisor,id));
        revert Denied();
    }
}
contract V4ModularGovernanceFactoryLocal is IModularFactoryLocal,V4ModularFactoryBoundary {
    function create(uint256 id,Config calldata c) external constructorContext returns(address){
        if(id!=5&&id!=6)revert Denied();
        return address(new V4GovernancePaymentLocal(IV4DistributionControl(c.controller),id));
    }
}
contract V4ModularLegacyFactoryLocal is IModularFactoryLocal,V4ModularFactoryBoundary {
    function create(uint256 id,Config calldata c) external constructorContext returns(address){
        if(id==3||id==4)return address(new V4ClosedReserveFixture(id));
        if(id==10)return address(new V4LegacyDirectReserveLocal(c.signers,c.legacyCommitment));
        revert Denied();
    }
}
/// @notice Local modular construction experiment, NOT canonical Safe-compatible yet.
/// @dev Constructor-only delegatecalls to separately deployed, externally pinned factory code.
/// Supplied hashes are not an independent trust root; malicious pinned code can corrupt storage.
/// Production provenance and independent factory approval are explicitly outside this fixture.
contract V4ModularGenesisLocal is ERC20 {
    error Denied();
    address[11] public reserves;
    address[4] public factories;
    bytes32[4] public factoryHashes;
    bytes32 public manifest;
    address public immutable controller;
    address public immutable marketing;
    constructor(IModularFactoryLocal.Config memory c,address[4] memory modules,bytes32[4] memory hashes)
        ERC20("Modular CLIMB synthetic","MODLOCAL"){
        if(block.chainid!=31337||c.controller.code.length==0||c.legacyCommitment==0||
           uint160(c.marketing)<=0xffff||c.marketing.code.length!=0||c.marketing==msg.sender||
           c.team==c.advisor||c.team==c.marketing||c.advisor==c.marketing)revert Denied();
        for(uint256 i;i<3;++i)if(c.signers[i]==c.marketing||c.signers[i]==c.team||
            c.signers[i]==c.advisor||c.signers[i]==c.controller)revert Denied();
        controller=c.controller;marketing=c.marketing;
        for(uint256 i;i<4;++i){
            if(modules[i].code.length==0||modules[i].codehash!=hashes[i])revert Denied();
            for(uint256 j;j<i;++j)if(modules[j]==modules[i])revert Denied();
            factories[i]=modules[i];factoryHashes[i]=hashes[i];
        }
        bytes32 h=keccak256(abi.encode("CLIMB_V4_MODULAR_GENESIS_LOCAL_V1",block.chainid,address(this),c,modules,hashes));
        for(uint256 i;i<11;++i){
            address r=_create(i,c,modules[_module(i)],hashes[_module(i)]);
            if(r==c.marketing||r==c.controller||r==c.team||r==c.advisor||r==address(this))revert Denied();
            for(uint256 j;j<i;++j)if(reserves[j]==r)revert Denied();
            reserves[i]=r;_mint(r,reserveAmount(i));
            h=keccak256(abi.encode(h,i,r,r.codehash,reserveAmount(i)));
        }
        _mint(c.marketing,3111111108000);
        if(totalSupply()!=888888888000000)revert Denied();
        manifest=h;
    }
    function _module(uint256 i) private pure returns(uint256){
        return i==0?0:(i==1||i==2||i==7||i==8||i==9)?1:(i==5||i==6)?2:3;
    }
    function _create(uint256 i,IModularFactoryLocal.Config memory c,address module,bytes32 expected) private returns(address r){
        if(module.codehash!=expected)revert Denied();
        (bool ok,bytes memory data)=module.delegatecall(abi.encodeCall(IModularFactoryLocal.create,(i,c)));
        if(!ok||data.length!=32)revert Denied();
        r=abi.decode(data,(address));
        if(r.code.length==0||IModularIdentity(r).token()!=address(this))revert Denied();
        uint256 id=(i==1||i==2||i==5||i==6||i==8)?IModularIdentity(r).pool():IModularIdentity(r).reserveId();
        if(id!=i)revert Denied();
    }
    function reserveAmount(uint256 i) public pure returns(uint256){
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
            177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function decimals() public pure override returns(uint8){return 6;}
}
