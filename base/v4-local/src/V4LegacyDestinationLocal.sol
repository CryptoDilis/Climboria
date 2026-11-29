// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "openzeppelin-contracts/contracts/utils/cryptography/EIP712.sol";

/// @notice Local-only EOA destination signature experiment. No claim authority or funds.
/// @dev The caller must independently derive the expected context and verify source authorization.
contract V4LegacyDestinationLocal is EIP712 {
    uint256 public constant MAX_ALLOCATION=8888888880000;
    uint256 public constant MAX_WINDOW=10 minutes;
    bytes32 public constant INTENT_TYPEHASH=keccak256(
        "DestinationIntent(bytes32 campaign,bytes32 eligibilityCommitment,bytes32 sourceId,bytes32 sourceAuthorizationDigest,address destination,address claimContract,address asset,uint64 cutoff,uint64 acquiredSlot,uint256 amount,bytes32 nonce,uint64 issuedAt,uint64 expiresAt)"
    );
    struct Intent {
        bytes32 campaign;
        bytes32 eligibilityCommitment;
        bytes32 sourceId;
        bytes32 sourceAuthorizationDigest;
        address destination;
        address claimContract;
        address asset;
        uint64 cutoff;
        uint64 acquiredSlot;
        uint256 amount;
        bytes32 nonce;
        uint64 issuedAt;
        uint64 expiresAt;
    }
    error Forbidden();
    constructor() EIP712("CLIMB V4 Synthetic Destination","1") {
        if(block.chainid!=31337)revert Forbidden();
    }
    function digest(Intent calldata x) public view returns(bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(INTENT_TYPEHASH,x)));
    }
    function verify(Intent calldata x,bytes calldata signature) external view returns(bytes32) {
        if(block.chainid!=31337||x.campaign==0||x.eligibilityCommitment==0||x.sourceId==0||
            x.sourceAuthorizationDigest==0||x.nonce==0||x.destination==address(0)||
            x.destination.code.length!=0||x.claimContract==address(0)||x.asset==address(0)||
            x.claimContract==x.asset||x.destination==x.claimContract||x.destination==x.asset||
            x.destination==address(this)||x.claimContract==address(this)||x.asset==address(this)||
            x.cutoff==0||x.acquiredSlot==0||x.acquiredSlot>x.cutoff||
            x.amount==0||x.amount>MAX_ALLOCATION||x.issuedAt==0||x.expiresAt<=x.issuedAt||
            x.expiresAt-x.issuedAt>MAX_WINDOW||block.timestamp<x.issuedAt||block.timestamp>=x.expiresAt||
            signature.length!=65)revert Forbidden();
        bytes32 d=digest(x);
        (address signer,ECDSA.RecoverError err)=ECDSA.tryRecover(d,signature);
        if(err!=ECDSA.RecoverError.NoError||signer!=x.destination)revert Forbidden();
        return d;
    }
}
