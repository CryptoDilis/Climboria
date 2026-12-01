// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {V4GovernedModularSafeLocal} from "./V4GovernedModularSafeLocal.sol";
import {V4BurnAwareModularGenesisLocal} from "./V4BurnAwareModularGenesisLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";

interface IV4BurnAwareWitnessEligibilityLocal { function witnessAllowed(address) external view returns(bool); }

/// @notice Local attestation using a distinct witness eligibility interface.
/// @dev Separate ECDSA witness keys attest off-chain findings; this does NOT verify Ed25519
/// or Solana history. Independently authenticated witness custody/context are prerequisites.
contract V4BurnAwareWitnessAttestationLocal {
    error Denied();
    bytes32 public constant DOMAIN_TYPEHASH=keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 public constant ATTESTATION_TYPEHASH=keccak256("LegacyAttestation(bytes32 contextHash,bytes32 commitment,bytes32 sealId,address controller,address asset,address reserve)");
    V4GovernedModularSafeLocal public immutable controller;
    V4BurnAwareLegacyReserveLocal public immutable reserve;
    address public immutable asset;
    bytes32 public immutable controllerHash;
    bytes32 public immutable assetHash;
    bytes32 public immutable reserveHash;
    bytes32 public immutable commitment;
    bytes32 public immutable contextHash;
    bytes32 public immutable domainSeparator;
    address[3] public witnesses;
    constructor(V4GovernedModularSafeLocal c,address[3] memory keys,bytes32[4] memory context){
        if(block.chainid!=31337||address(c).code.length==0)revert Denied();
        c.validateConfig();
        controller=c;controllerHash=address(c).codehash;
        address a=address(c.token());address r=c.reserveAddress(10);
        if(a.code.length==0||r.code.length==0||a.codehash!=c.tokenHash()||r.codehash!=c.reserveHash(10))revert Denied();
        V4BurnAwareLegacyReserveLocal x=V4BurnAwareLegacyReserveLocal(r);
        if(x.controller()!=address(c)||x.controllerHash()!=address(c).codehash||address(x.token())!=a||x.active()||x.paid()!=0||x.commitment()==0)revert Denied();
        V4BurnAwareModularGenesisLocal t=V4BurnAwareModularGenesisLocal(a);
        if(t.initialSupply()!=888888888000000||t.totalSupply()!=t.initialSupply()||t.totalBurned()!=0||t.burnEnabled())revert Denied();
        asset=a;assetHash=a.codehash;reserve=x;reserveHash=r.codehash;commitment=x.commitment();
        // Ordered source domain, campaign, eligibility commitment, reservation checkpoint.
        for(uint256 i;i<4;++i)if(context[i]==0)revert Denied();
        contextHash=keccak256(abi.encode("CLIMB_V4_LOCAL_WITNESS_CONTEXT_V1",context));
        for(uint256 i;i<3;++i){
            if(!IV4BurnAwareWitnessEligibilityLocal(address(c)).witnessAllowed(keys[i]))revert Denied();
            for(uint256 k;k<i;++k)if(keys[i]==keys[k])revert Denied();
            witnesses[i]=keys[i];
        }
        domainSeparator=keccak256(abi.encode(DOMAIN_TYPEHASH,keccak256("CLIMB V4 Local Burn Aware Witness"),keccak256("1"),uint256(31337),address(this)));
    }
    function digest(bytes32 sealId) public view returns(bytes32){
        if(sealId==0)revert Denied();
        return ECDSA.toTypedDataHash(domainSeparator,keccak256(abi.encode(ATTESTATION_TYPEHASH,contextHash,commitment,sealId,address(controller),asset,address(reserve))));
    }
    function verify(V4BurnAwareLegacyReserveLocal.Terms calldata t,bytes[3] calldata signatures) external view returns(bool){
        if(block.chainid!=31337||address(controller).codehash!=controllerHash||asset.codehash!=assetHash||
           address(reserve).codehash!=reserveHash||address(controller.token())!=asset||controller.reserveAddress(10)!=address(reserve)||
           controller.reserveHash(10)!=reserveHash||reserve.commitment()!=commitment)revert Denied();
        // Exact terms including root, manifest, seal, cutoff, budget and claim window must match genesis.
        reserve.checkTerms(t);
        bytes32 d=digest(t.sealId);
        for(uint256 i;i<3;++i){
            address w=witnesses[i];
            if(!IV4BurnAwareWitnessEligibilityLocal(address(controller)).witnessAllowed(w)||signatures[i].length!=65||ECDSA.recover(d,signatures[i])!=w)revert Denied();
        }
        return true;
    }
}
