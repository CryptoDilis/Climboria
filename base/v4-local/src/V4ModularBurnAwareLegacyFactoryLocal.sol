// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IModularFactoryLocal,V4ModularFactoryBoundary} from "./V4ModularFactoriesLocal.sol";
import {V4ClosedReserveFixture} from "./V4GenesisLocalFixture.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";

/// @notice Separate constructor-only governed reserve factory. No EOA activation.
contract V4ModularBurnAwareLegacyFactoryLocal is IModularFactoryLocal,V4ModularFactoryBoundary {
    function create(uint256 id,Config calldata c) external constructorContext returns(address){
        if(c.signers[0]!=address(0)||c.signers[1]!=address(0)||c.signers[2]!=address(0))revert Denied();
        if(id==3||id==4)return address(new V4ClosedReserveFixture(id));
        if(id==10)return address(new V4BurnAwareLegacyReserveLocal(c.controller,c.legacyCommitment));
        revert Denied();
    }
}
