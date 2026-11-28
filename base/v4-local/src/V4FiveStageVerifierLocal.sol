// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4FiveGenesisStageLocal} from "./V4FiveGenesisStageLocal.sol";

/// @notice Stateless local verifier; exact compiled stage runtime, not creation provenance.
/// @dev The guard creates this exact verifier and pins its runtime in its constructor.
contract V4FiveStageVerifierLocal {
    error InvalidStage();
    function verify(address stage,bytes32 expected,address controller,address marketing)
        external view returns(address asset,bytes32 h)
    {
        if(block.chainid!=31337||stage.codehash!=keccak256(type(V4FiveGenesisStageLocal).runtimeCode))revert InvalidStage();
        V4FiveGenesisStageLocal s=V4FiveGenesisStageLocal(stage);
        if(s.controller()!=controller||s.marketing()!=marketing)revert InvalidStage();
        s.validate(expected);asset=address(s.token());h=asset.codehash;
    }
}
