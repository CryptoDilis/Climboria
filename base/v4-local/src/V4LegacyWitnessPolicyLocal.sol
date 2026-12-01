// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4GovernedModularSafeLocal} from "./V4GovernedModularSafeLocal.sol";
import {V4LegacyGovernedReserveLocal} from "./V4LegacyGovernedReserveLocal.sol";
import {V4LegacyWitnessAttestationLocal} from "./V4LegacyWitnessAttestationLocal.sol";

/// @notice One-shot local witness policy bootstrap, NOT an activation authority.
/// @dev A future controller must itself create and pin this exact instance before genesis,
/// bind it atomically, and require verification on activation. The current controller does not.
contract V4LegacyWitnessPolicyLocal {
    error Denied();
    V4GovernedModularSafeLocal public immutable controller;
    bytes32 public immutable policyHash;
    V4LegacyWitnessAttestationLocal public attestation;
    bytes32 public attestationHash;
    bytes32 public controllerHash;
    constructor(V4GovernedModularSafeLocal c,bytes32 expected) {
        if(block.chainid!=31337||address(c)==address(0)||expected==0)revert Denied();
        controller=c;policyHash=expected;
    }
    function commitment(address[3] memory keys,bytes32[4] memory context) public view returns(bytes32) {
        return keccak256(abi.encode("CLIMB_V4_LOCAL_WITNESS_POLICY_V1",uint256(31337),address(controller),keys,context));
    }
    function bind(address[3] calldata keys,bytes32[4] calldata context) external {
        if(block.chainid!=31337||msg.sender!=address(controller)||address(controller).code.length==0||
           address(attestation)!=address(0)||commitment(keys,context)!=policyHash)revert Denied();
        V4LegacyWitnessAttestationLocal a=new V4LegacyWitnessAttestationLocal(controller,keys,context);
        controllerHash=address(controller).codehash;
        attestation=a;attestationHash=address(a).codehash;
    }
    function verify(V4LegacyGovernedReserveLocal.Terms calldata t,bytes[3] calldata signatures) external view returns(bool) {
        if(block.chainid!=31337||address(attestation)==address(0)||address(controller).codehash!=controllerHash||
           address(attestation).codehash!=attestationHash)revert Denied();
        if(!attestation.verify(t,signatures))revert Denied();
        return true;
    }
}
