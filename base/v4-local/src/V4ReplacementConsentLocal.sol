// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";

/// @notice Local read-only proof of replacement key possession and consent.
/// @dev Not installed in the Safe guard; does not authorize or execute rotation.
/// Exact guard identity and expected terms must be independently authenticated.
contract V4ReplacementConsentLocal {
    error Denied();
    struct Terms {
        address guard;
        bytes32 guardHash;
        address wallet;
        uint256 epoch;
        uint256 serial;
        uint256 nonce;
        address previous;
        address oldOwner;
        address replacement;
        uint256 from;
        uint256 until;
    }
    function digest(Terms calldata x) public view returns(bytes32){
        return ECDSA.toEthSignedMessageHash(keccak256(abi.encode(
            "CLIMB_V4_LOCAL_REPLACEMENT_CONSENT_V1",block.chainid,address(this),x)));
    }
    function inspect(Terms calldata x,bytes calldata signature) external view returns(bytes32){
        if(block.chainid!=31337||x.guard.code.length==0||x.guard.codehash!=x.guardHash||
           x.from>block.timestamp||x.until<=block.timestamp||x.until<=x.from||
           x.until-x.from>1 days||uint160(x.replacement)<=0xffff||
           x.replacement.code.length!=0||signature.length!=65)revert Denied();
        V4LocalEpochGuard g=V4LocalEpochGuard(x.guard);
        g.validateConfig();
        Safe w=g.wallet();
        if(address(w)!=x.wallet||g.epoch()!=x.epoch||g.rotationSerial()!=x.serial||
           w.nonce()!=x.nonce||g.transactionActive()||!w.isOwner(x.oldOwner)||w.isOwner(x.replacement)||
           x.replacement==x.guard||x.replacement==x.wallet)revert Denied();
        _pending(g,w,x);
        bytes32 d=digest(x);
        if(ECDSA.recover(d,signature)!=x.replacement)revert Denied();
        return d;
    }
    function _pending(V4LocalEpochGuard g,Safe w,Terms calldata x) private view {
        (bytes32 h,address oldOwner,address newOwner,uint256 ready,uint256 expires)=g.pending();
        if(h==0||oldOwner!=x.oldOwner||newOwner!=x.replacement||
           block.timestamp<ready||block.timestamp>=expires||x.until>expires||
           h!=keccak256(abi.encodePacked(abi.encodeCall(w.swapOwner,(x.previous,x.oldOwner,x.replacement)),x.serial)))
           revert Denied();
    }
}
