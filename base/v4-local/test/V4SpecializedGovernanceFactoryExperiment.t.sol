// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;

import {IModularFactoryLocal,IModularIdentity,V4ModularFactoryBoundary} from "../src/V4ModularFactoriesLocal.sol";
import {IV4DistributionControl} from "../src/V4DistributionLocal.sol";
import {V4GovernancePool5SizeExperiment,V4GovernancePool6SizeExperiment} from "./V4GovernanceSpecializationIsolation.t.sol";

/// @notice Test-only alternate governance module. Never admitted by canonical token pins.
contract V4SpecializedGovernanceFactoryExperiment is IModularFactoryLocal,V4ModularFactoryBoundary {
    function create(uint256 id,Config calldata c) external constructorContext returns(address){
        if(id==5)return address(new V4GovernancePool5SizeExperiment(IV4DistributionControl(c.controller),id));
        if(id==6)return address(new V4GovernancePool6SizeExperiment(IV4DistributionControl(c.controller),id));
        revert Denied();
    }
}

/// @notice Constructor-context probe only: no supply, transfer, release or binding authority.
/// @dev expected is a test-provided identity, not a production trust root.
contract V4SpecializedFactoryConstructorProbe {
    error Denied();
    address public immutable reserve;
    constructor(address module,bytes32 expected,uint256 id,IModularFactoryLocal.Config memory c){
        if(block.chainid!=31337||module.code.length==0||module.codehash!=expected)revert Denied();
        (bool ok,bytes memory data)=module.delegatecall(abi.encodeCall(IModularFactoryLocal.create,(id,c)));
        if(!ok||data.length!=32)revert Denied();
        address r=abi.decode(data,(address));
        if(r.code.length==0||IModularIdentity(r).token()!=address(this)||IModularIdentity(r).pool()!=id)revert Denied();
        reserve=r;
    }
}
interface IV4FactoryExperimentVm {function chainId(uint256) external;function etch(address,bytes calldata) external;}
contract V4SpecializedGovernanceFactoryExperimentTest {
    IV4FactoryExperimentVm private constant vm=IV4FactoryExperimentVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 private constant CANONICAL_GOVERNANCE_HASH=0xab0ca4dc0a836c3add84c0da378e76278b894a4a500e529d81db649a39fe0459;
    function _config() private view returns(IModularFactoryLocal.Config memory c){c.controller=address(this);}
    function testSpecializedFactoryConstructorBoundaryAndIdentity() external {
        vm.chainId(31337);
        V4SpecializedGovernanceFactoryExperiment factory=new V4SpecializedGovernanceFactoryExperiment();
        bytes32 expected=keccak256(type(V4SpecializedGovernanceFactoryExperiment).runtimeCode);
        require(address(factory).codehash==expected&&expected!=CANONICAL_GOVERNANCE_HASH,"alternate identity");
        require(address(factory).code.length<=24576,"factory runtime limit");
        IModularFactoryLocal.Config memory c=_config();
        V4SpecializedFactoryConstructorProbe a=new V4SpecializedFactoryConstructorProbe(address(factory),expected,5,c);
        V4SpecializedFactoryConstructorProbe b=new V4SpecializedFactoryConstructorProbe(address(factory),expected,6,c);
        V4GovernancePool5SizeExperiment p=V4GovernancePool5SizeExperiment(a.reserve());
        V4GovernancePool6SizeExperiment q=V4GovernancePool6SizeExperiment(b.reserve());
        require(address(p)!=address(q)&&p.pool()==5&&q.pool()==6,"role identity");
        require(address(p.token())==address(a)&&address(q.token())==address(b),"constructor token identity");
        require(address(p.control())==address(this)&&address(q.control())==address(this),"controller identity");
        require(p.controlHash()==address(this).codehash&&q.controlHash()==address(this).codehash,"controller pin");
        try factory.create(5,c){revert("direct factory accepted");}catch{}
        try factory.create(6,c){revert("direct factory accepted");}catch{}
        try new V4SpecializedFactoryConstructorProbe(address(factory),expected,4,c){revert("wrong role accepted");}catch{}
        try new V4SpecializedFactoryConstructorProbe(address(factory),CANONICAL_GOVERNANCE_HASH,5,c){revert("canonical hash accepted");}catch{}
        vm.etch(address(factory),hex"00");
        try new V4SpecializedFactoryConstructorProbe(address(factory),expected,6,c){revert("mutated module accepted");}catch{}
    }
}
