// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "openzeppelin-contracts/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/security/ReentrancyGuard.sol";
import {V4LegacyClaimLocal} from "./V4LegacyClaimLocal.sol";

interface IBurnAwareGenesisIdentityLocal {
    function reserves(uint256) external view returns(address);
    function initialSupply() external view returns(uint256);
    function totalBurned() external view returns(uint256);
}

/// @notice Burn-accounting-aware local-only reserve 10 candidate. Never fund with public assets.
/// @dev Fixed terms, controller-only activation; seal identifier remains opaque, NOT Ed25519 verification.
contract V4BurnAwareLegacyReserveLocal is ReentrancyGuard {
    using SafeERC20 for IERC20;
    uint256 public constant reserveId=10;
    uint256 public constant ALLOCATION=8888888880000;
    uint256 public constant SUPPLY=888888888000000;
    IERC20 public immutable token;
    address public immutable controller;
    bytes32 public immutable controllerHash;
    bytes32 public immutable commitment;
    bytes32 public tokenHash;
    struct Terms {bytes32 root;bytes32 manifest;bytes32 sealId;uint64 cutoff;uint256 opensAt;uint256 closesAt;uint256 budget;}
    Terms public terms;
    bool public active;
    uint256 public paid;
    mapping(bytes32=>bool) public consumed;
    error Denied();
    event Activated(bytes32 indexed commitment,bytes32 indexed sealId);
    event Claimed(bytes32 indexed sourceId,address indexed destination,uint256 amount);
    constructor(address control,bytes32 expected){
        if(block.chainid!=31337||expected==0||control.code.length==0||control==msg.sender)revert Denied();
        token=IERC20(msg.sender);commitment=expected;controller=control;controllerHash=control.codehash;
    }
    function digest(address reserve,address asset,Terms memory t) public pure returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_SYNTHETIC_BURN_AWARE_RESERVE_V1",uint256(31337),reserve,asset,t));
    }
    function checkTerms(Terms calldata t) public view {
        if(block.chainid!=31337||active||t.root==0||t.manifest==0||t.sealId==0||t.cutoff==0||
            t.opensAt<=block.timestamp||t.closesAt<=t.opensAt||t.budget==0||t.budget>ALLOCATION||
            digest(address(this),address(token),t)!=commitment||address(token).code.length==0||
            IBurnAwareGenesisIdentityLocal(address(token)).reserves(10)!=address(this)||
            !_supplyReconciled()||token.balanceOf(address(this))<ALLOCATION||
            controller.codehash!=controllerHash)revert Denied();
    }
    // This is accounting, not a token provenance oracle: the future controller must
    // authenticate the exact token and reserve runtimes before permitting activation.
    function _supplyReconciled() private view returns(bool){
        IBurnAwareGenesisIdentityLocal asset=IBurnAwareGenesisIdentityLocal(address(token));
        uint256 burned=asset.totalBurned();
        return asset.initialSupply()==SUPPLY&&burned<=SUPPLY&&token.totalSupply()==SUPPLY-burned;
    }
    function activate(Terms calldata t) external {
        if(msg.sender!=controller)revert Denied();
        checkTerms(t);
        tokenHash=address(token).codehash;
        terms=t;active=true;emit Activated(commitment,t.sealId);
    }
    function claim(V4LegacyClaimLocal.Claim calldata x,bytes32[] calldata proof) external nonReentrant {
        Terms memory t=terms;
        if(block.chainid!=31337||!active||address(token).codehash!=tokenHash||!_supplyReconciled()||
           block.timestamp<t.opensAt||block.timestamp>=t.closesAt||x.sourceId==0||x.acquiredSlot==0||
           x.acquiredSlot>t.cutoff||x.destination==address(0)||x.destination==address(this)||
           x.destination==address(token)||x.amount==0||consumed[x.sourceId]||x.amount>t.budget-paid)revert Denied();
        // Match the existing offline Merkle format, but the actual reserve is the claim instance.
        bytes32 leaf=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),address(this),address(token),t.manifest,t.cutoff,x))));
        if(!MerkleProof.verifyCalldata(proof,t.root,leaf))revert Denied();
        uint256 beforeReserve=token.balanceOf(address(this));
        if(beforeReserve<ALLOCATION-paid)revert Denied();
        uint256 beforeRecipient=token.balanceOf(x.destination);
        consumed[x.sourceId]=true;paid+=x.amount;
        token.safeTransfer(x.destination,x.amount);
        if(token.balanceOf(address(this))!=beforeReserve-x.amount||token.balanceOf(x.destination)!=beforeRecipient+x.amount)revert Denied();
        emit Claimed(x.sourceId,x.destination,x.amount);
    }
}

