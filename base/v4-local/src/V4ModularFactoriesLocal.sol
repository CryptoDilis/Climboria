// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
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
