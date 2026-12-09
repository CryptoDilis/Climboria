// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {IV4CombinedStageReadOnly} from "./V4CombinedReadOnlyAdmissionProbe.sol";
import {V4CombinedSuccessorBindingVerifierExperiment} from "./V4CombinedSuccessorBindingVerifierExperiment.sol";

interface ICombinedConsentController {
    function wallet() external view returns(Safe);
    function epoch() external view returns(uint256);
    function transactionActive() external view returns(bool);
    function validateConfig() external view;
}

/// @notice Test-only candidate, not installed in a live or local token controller.
/// Consent is checked in the same transaction as the proposed one-shot genesis binding.
contract V4CombinedCompactConsentVerifierExperiment is V4CombinedSuccessorBindingVerifierExperiment {
    struct GenesisConsent {
        address stage;bytes32 plan;bytes32 record;address marketing;
        uint256 from;uint256 until;uint256 epoch;uint256 nonce;
    }
    function consentDigest(address controller,GenesisConsent calldata x) public view returns(bytes32){
        Safe w=ICombinedConsentController(controller).wallet();
        return keccak256(abi.encode("CLIMB_V4_LOCAL_OPTIMIZED_GENESIS_CONSENT_V1",block.chainid,
            controller,controller.codehash,address(w),address(w).codehash,address(this),address(this).codehash,x));
    }
    function verifyConsent(GenesisConsent calldata x,bytes32[15] calldata packed) public view {
        if(block.chainid!=31337||x.stage.codehash!=PROVENANCE_RUNTIME_HASH||
           x.from>block.timestamp||x.until<=block.timestamp||x.until<=x.from||x.until-x.from>1 days)revert InvalidStage();
        IV4CombinedStageReadOnly s=IV4CombinedStageReadOnly(x.stage);
        if(s.controller()!=msg.sender||s.controllerHash()!=msg.sender.codehash||
           s.expectedPlan()!=x.plan||s.record()!=x.record||x.record==0)revert InvalidStage();
        ICombinedConsentController c=ICombinedConsentController(msg.sender);
        c.validateConfig();
        Safe w=c.wallet();
        if(!c.transactionActive()||c.epoch()!=x.epoch||w.nonce()==0||w.nonce()-1!=x.nonce||
           w.getThreshold()!=3||w.getOwners().length!=5)revert InvalidStage();
        bytes32 id=consentDigest(msg.sender,x);address last;
        for(uint256 i;i<5;++i){
            uint256 v=uint256(packed[i*3+2]);
            if(v!=27&&v!=28)revert InvalidStage();
            (address signer,ECDSA.RecoverError err)=ECDSA.tryRecover(id,uint8(v),packed[i*3],packed[i*3+1]);
            if(err!=ECDSA.RecoverError.NoError||signer<=last||signer.code.length!=0||!w.isOwner(signer))revert InvalidStage();
            last=signer;
        }
    }
    // Preserve the original controller as msg.sender for consent validation.
    // The external self-call is read-only and verify authenticates the explicit controller.
    function verifyConsentAndStage(GenesisConsent calldata x,bytes32[15] calldata packed)
        external view returns(address asset,bytes32 h){
        verifyConsent(x,packed);
        return this.verify(x.stage,x.plan,x.record,msg.sender,x.marketing);
    }
}
