// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4GovernedModularSafeLocal} from "./V4GovernedModularSafeLocal.sol";
import {V4BurnAwareWitnessPolicyLocal} from "./V4BurnAwareWitnessPolicyLocal.sol";

/// @notice Local-only stateless constructor helper; never a policy or activation authority.
/// @dev The caller (including a controller under construction) is the sole future binder.
/// A future controller must pin the exact factory runtime BEFORE calling create and pin
/// the returned instance, its runtime, and the expected policy commitment. A caller's
/// arbitrary instance is not a canonical policy. No caller-supplied controller argument.
contract V4BurnAwareWitnessPolicyFactoryLocal {
    error Denied();
    function create(bytes32 expected) external returns(V4BurnAwareWitnessPolicyLocal policy) {
        if(block.chainid!=31337||expected==0)revert Denied();
        policy=new V4BurnAwareWitnessPolicyLocal(V4GovernedModularSafeLocal(msg.sender),expected);
    }
}
