// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {V4GovernedModularSafeLocal} from "./V4GovernedModularSafeLocal.sol";
import {V4BurnAwareWitnessPolicyLocal} from "./V4BurnAwareWitnessPolicyLocal.sol";
import {V4BurnAwareWitnessAttestationLocal,IV4BurnAwareWitnessEligibilityLocal} from "./V4BurnAwareWitnessAttestationLocal.sol";
import {V4BurnAwareModularGenesisLocal} from "./V4BurnAwareModularGenesisLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "./V4BurnAwareLegacyReserveLocal.sol";

/// @notice Local-only fresh authorization verifier. The controller creates and pins this helper.
/// @dev Distinct typed digest binds the original attestation's complete context and terms,
/// current Safe epoch, exact scheduled readiness and exact second-quorum authorization window.
contract V4BurnAwareEpochWitnessVerifierLocal {
    error Denied();
    bytes32 public constant TYPEHASH=keccak256("LegacyActivationAuthorization(bytes32 attestationDigest,uint256 epoch,uint256 readyAt,uint256 validAfter,uint256 validUntil)");
    function digest(V4BurnAwareWitnessAttestationLocal a,bytes32 seal,uint256 epoch,uint256 ready,uint256 from,uint256 until) public view returns(bytes32){
        return ECDSA.toTypedDataHash(a.domainSeparator(),keccak256(abi.encode(TYPEHASH,a.digest(seal),epoch,ready,from,until)));
    }
    function verify(V4BurnAwareWitnessPolicyLocal p,V4BurnAwareLegacyReserveLocal.Terms calldata t,uint256 from,uint256 until,bytes32[9] calldata packed) external view returns(bool){
        V4GovernedModularSafeLocal c=p.controller();
        V4BurnAwareWitnessAttestationLocal a=p.attestation();
        if(block.chainid!=31337||msg.sender!=address(c)||address(c).codehash!=p.controllerHash()||
           address(a)==address(0)||address(a).codehash!=p.attestationHash()||address(a.controller())!=address(c)||
           a.controllerHash()!=address(c).codehash)revert Denied();
        _validateTerms(c,a,t);
        bytes32 d=_scheduledDigest(c,a,t.sealId,from,until);
        _verifySignatures(c,a,d,packed);
        return true;
    }
    function _validateTerms(V4GovernedModularSafeLocal c,V4BurnAwareWitnessAttestationLocal a,V4BurnAwareLegacyReserveLocal.Terms calldata t) private view {
        c.validateConfig();
        if(!c.transactionActive())revert Denied();
        V4BurnAwareLegacyReserveLocal reserve=a.reserve();
        address asset=a.asset();
        if(asset.codehash!=a.assetHash()||address(reserve).codehash!=a.reserveHash()||
           address(c.token())!=asset||c.tokenHash()!=a.assetHash()||c.reserveAddress(10)!=address(reserve)||
           c.reserveHash(10)!=a.reserveHash()||reserve.commitment()!=a.commitment())revert Denied();
        if(!V4BurnAwareModularGenesisLocal(asset).burnEnabled())revert Denied();
        reserve.checkTerms(t);
    }
    function _scheduledDigest(V4GovernedModularSafeLocal c,V4BurnAwareWitnessAttestationLocal a,bytes32 seal,uint256 from,uint256 until) private view returns(bytes32){
        (uint256 epoch,uint256 ready,uint8 state)=c.legacySchedule();
        if(state!=1||epoch!=c.epoch()||from<ready||from>block.timestamp||until<=block.timestamp||
           until<=from||until-from>c.MAX_AUTHORIZATION_WINDOW()||until>ready+c.WINDOW())revert Denied();
        return digest(a,seal,epoch,ready,from,until);
    }
    function _verifySignatures(V4GovernedModularSafeLocal c,V4BurnAwareWitnessAttestationLocal a,bytes32 d,bytes32[9] calldata packed) private view {
        for(uint256 i;i<3;++i){
            address w=a.witnesses(i);uint256 v=uint256(packed[i*3+2]);
            if((v!=27&&v!=28)||!IV4BurnAwareWitnessEligibilityLocal(address(c)).witnessAllowed(w)||ECDSA.recover(d,uint8(v),packed[i*3],packed[i*3+1])!=w)revert Denied();
        }
    }
}
