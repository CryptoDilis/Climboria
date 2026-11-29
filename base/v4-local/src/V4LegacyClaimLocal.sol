// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "openzeppelin-contracts/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/security/ReentrancyGuard.sol";

/// @notice Synthetic local fixed-reserve compensation claims, not Solana verification.
/// @dev No actual snapshot, destination proof, mint, administrative exit, or canonical reserve integration.
contract V4LegacyClaimLocal is ReentrancyGuard {
    using SafeERC20 for IERC20;
    uint256 public constant MAX_ALLOCATION=8888888880000;
    IERC20 public immutable token;
    bytes32 public immutable tokenHash;
    bytes32 public immutable root;
    bytes32 public immutable manifest;
    uint64 public immutable cutoff;
    uint256 public immutable opensAt;
    uint256 public immutable closesAt;
    uint256 public immutable budget;
    uint256 public paid;
    mapping(bytes32=>bool) public consumed;
    struct Claim { bytes32 sourceId; uint64 acquiredSlot; address destination; uint256 amount; }
    error Forbidden();
    event Claimed(bytes32 indexed sourceId,address indexed destination,uint256 amount);
    constructor(IERC20 asset,bytes32 r,bytes32 m,uint64 boundary,uint256 start,uint256 end,uint256 cap){
        if(block.chainid!=31337||address(asset).code.length==0||r==0||m==0||boundary==0||
            start<=block.timestamp||end<=start||cap==0||cap>MAX_ALLOCATION)revert Forbidden();
        token=asset;tokenHash=address(asset).codehash;root=r;manifest=m;cutoff=boundary;
        opensAt=start;closesAt=end;budget=cap;
    }
    // Double-hashed typed leaf; contract address prevents proof reuse across deployments.
    function leafFor(address instance,address asset,bytes32 m,uint64 boundary,Claim memory x) public pure returns(bytes32){
        return keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),instance,asset,m,boundary,x))));
    }
    function claim(Claim calldata x,bytes32[] calldata proof) external nonReentrant {
        if(block.chainid!=31337||address(token).codehash!=tokenHash||block.timestamp<opensAt||block.timestamp>=closesAt||
            x.sourceId==0||x.acquiredSlot==0||x.acquiredSlot>cutoff||x.destination==address(0)||
            x.destination==address(this)||x.destination==address(token)||x.amount==0||consumed[x.sourceId]||
            x.amount>budget-paid)revert Forbidden();
        if(!MerkleProof.verifyCalldata(proof,root,leafFor(address(this),address(token),manifest,cutoff,x)))revert Forbidden();
        uint256 beforeReserve=token.balanceOf(address(this));
        if(beforeReserve<budget-paid)revert Forbidden();
        uint256 beforeRecipient=token.balanceOf(x.destination);
        consumed[x.sourceId]=true;paid+=x.amount;
        token.safeTransfer(x.destination,x.amount);
        if(token.balanceOf(address(this))!=beforeReserve-x.amount||
            token.balanceOf(x.destination)!=beforeRecipient+x.amount)revert Forbidden();
        emit Claimed(x.sourceId,x.destination,x.amount);
    }
}
