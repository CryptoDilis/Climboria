// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4TransferGatedModularGenesisLocal} from "./V4TransferGatedModularGenesisLocal.sol";
import {IModularFactoryLocal} from "./V4ModularFactoriesLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";

/// @notice Local one-shot exact-runtime constructor experiment; plan and token are write-once storage. No governance or release authority.
/// @dev Consumers must independently authenticate this factory's creation, exact code,
/// address and plan. Self-reported records alone are not external provenance.
contract V4TransferGatedModularProvenanceLocal {
    error Denied();
    bytes32 public expectedPlan;
    address public expectedToken;
    V4TransferGatedModularGenesisLocal public token;
    bytes32 public tokenHash;
    bytes32 public genesisManifest;
    bytes32 public record;
    address public controller;
    bytes32 public controllerHash;
    address[11] public reserveAddress;
    bytes32[11] public reserveHash;
    event Constructed(address indexed token,bytes32 indexed plan,bytes32 indexed record,bytes32 manifest);
    constructor(bytes32 plan){
        if(block.chainid!=31337||plan==0)revert Denied();
        expectedPlan=plan;
        // This factory creates exactly one child, with initial CREATE nonce 1.
        expectedToken=address(uint160(uint256(keccak256(abi.encodePacked(hex"d694",address(this),hex"01")))));
    }
    function planDigest(IModularFactoryLocal.Config memory c,address[4] memory modules,bytes32[4] memory hashes)
        public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_PLAN_V1",block.chainid,address(this),
            expectedToken,c,c.controller.codehash,modules,hashes));
    }
    function deploy(IModularFactoryLocal.Config calldata c,address[4] calldata modules,bytes32[4] calldata hashes)
        external returns(address asset){
        if(block.chainid!=31337||address(token)!=address(0)||c.controller.code.length==0||
           planDigest(c,modules,hashes)!=expectedPlan)revert Denied();
        controller=c.controller;controllerHash=c.controller.codehash;
        V4TransferGatedModularGenesisLocal t=new V4TransferGatedModularGenesisLocal(c,modules,hashes);
        asset=address(t);
        if(asset!=expectedToken||t.controller()!=c.controller||t.marketing()!=c.marketing||
           t.initialSupply()!=888888888000000||t.totalSupply()!=888888888000000||t.totalBurned()!=0||t.burnEnabled()||t.balanceOf(c.marketing)!=3111111108000||
           t.balanceOf(address(this))!=0||t.balanceOf(asset)!=0||t.manifest()==0)revert Denied();
        token=t;tokenHash=asset.codehash;genesisManifest=t.manifest();
        bytes32 h=keccak256(abi.encode("CLIMB_V4_TRANSFER_GATED_MODULAR_CONSTRUCTOR_RECORD_V1",block.chainid,address(this),
            expectedPlan,asset,tokenHash,genesisManifest,controller,controllerHash));
        for(uint256 i;i<11;++i){
            address r=t.reserves(i);
            if(r.code.length==0||t.balanceOf(r)!=t.reserveAmount(i))revert Denied();
            reserveAddress[i]=r;reserveHash[i]=r.codehash;
            h=keccak256(abi.encode(h,i,r,r.codehash,t.reserveAmount(i)));
        }
        V4BurnAwareLegacyReserveLocal legacy=V4BurnAwareLegacyReserveLocal(t.reserves(10));
        if(legacy.controller()!=controller||legacy.controllerHash()!=controllerHash||legacy.commitment()!=c.legacyCommitment||legacy.active())revert Denied();
        record=h;
        emit Constructed(asset,expectedPlan,h,genesisManifest);
    }
    // Code/identity check after construction, not a current balance or finality assertion.
    function validate(address expectedAsset,bytes32 plan,bytes32 expectedRecord) external view {
        if(block.chainid!=31337||address(token)==address(0)||expectedAsset!=expectedToken||
           address(token)!=expectedAsset||plan!=expectedPlan||expectedRecord==0||record!=expectedRecord||
           expectedAsset.codehash!=tokenHash||controller.codehash!=controllerHash||
           token.manifest()!=genesisManifest||token.controller()!=controller)revert Denied();
        for(uint256 i;i<11;++i)
            if(token.reserves(i)!=reserveAddress[i]||reserveAddress[i].codehash!=reserveHash[i])revert Denied();
        for(uint256 i;i<4;++i)
            if(token.factories(i).codehash!=token.factoryHashes(i)||
               token.factoryHashes(i)!=token.compiledFactoryHash(i))revert Denied();
    }
}
