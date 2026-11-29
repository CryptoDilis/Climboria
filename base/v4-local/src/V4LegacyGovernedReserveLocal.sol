// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";
import {MerkleProof} from "openzeppelin-contracts/contracts/utils/cryptography/MerkleProof.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/security/ReentrancyGuard.sol";
import {V4ClosedReserveFixture,V4GenesisLocalFixture} from "./V4GenesisLocalFixture.sol";
import {V4LegacyClaimLocal} from "./V4LegacyClaimLocal.sol";

interface IGovernedGenesisIdentity {
    function reserves(uint256) external view returns(address);
    function totalSupply() external view returns(uint256);
}

/// @notice Alternative local-only reserve 10 candidate. Never fund with public assets.
/// @dev Fixed terms, controller-only activation; seal identifier remains opaque, NOT Ed25519 verification.
contract V4LegacyGovernedReserveLocal is ReentrancyGuard {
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
        return keccak256(abi.encode("CLIMB_V4_SYNTHETIC_GOVERNED_RESERVE_V1",uint256(31337),reserve,asset,t));
    }
    function checkTerms(Terms calldata t) public view {
        if(block.chainid!=31337||active||t.root==0||t.manifest==0||t.sealId==0||t.cutoff==0||
            t.opensAt<=block.timestamp||t.closesAt<=t.opensAt||t.budget==0||t.budget>ALLOCATION||
            digest(address(this),address(token),t)!=commitment||address(token).code.length==0||
            IGovernedGenesisIdentity(address(token)).reserves(10)!=address(this)||
            token.totalSupply()!=SUPPLY||token.balanceOf(address(this))<ALLOCATION||
            controller.codehash!=controllerHash)revert Denied();
    }
    function activate(Terms calldata t) external {
        if(msg.sender!=controller)revert Denied();
        checkTerms(t);
        tokenHash=address(token).codehash;
        terms=t;active=true;emit Activated(commitment,t.sealId);
    }
    function claim(V4LegacyClaimLocal.Claim calldata x,bytes32[] calldata proof) external nonReentrant {
        Terms memory t=terms;
        if(block.chainid!=31337||!active||address(token).codehash!=tokenHash||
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

/// @notice Separate synthetic genesis experiment; existing five-vault stage remains unchanged.
/// @dev Only reserve 10 differs from the original sealed fixture. Not an authorized genesis replacement.
contract V4LegacyGovernedGenesisLocal is ERC20 {
    address[11] public reserves;
    constructor(address marketing,bytes32 commitment)
        ERC20("CLIMB synthetic governed reserve","GOVLOCAL") {
        require(block.chainid==31337&&uint160(marketing)>0xffff&&marketing.code.length==0&&marketing!=msg.sender);
        for(uint256 i;i<11;++i){
            address r=i==10?address(new V4LegacyGovernedReserveLocal(msg.sender,commitment)):address(new V4ClosedReserveFixture(i));
            require(r!=marketing&&r!=msg.sender&&r!=address(this));
            reserves[i]=r;_mint(r,reserveAmount(i));
        }
        _mint(marketing,3111111108000);require(totalSupply()==888888888000000);
    }
    function reserveAmount(uint256 i) public pure returns(uint256){
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
            177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function decimals() public pure override returns(uint8){return 6;}
}
