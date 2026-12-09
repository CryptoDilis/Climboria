// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {IV4CombinedStageReadOnly} from "./V4CombinedReadOnlyAdmissionProbe.sol";

interface IV4CombinedConsentGuard {
    function wallet() external view returns(Safe);
    function epoch() external view returns(uint256);
    function token() external view returns(address);
    function transactionActive() external view returns(bool);
    function validateConfig() external view;
}

/// @notice Local-only read-only consent experiment for the frozen combined candidate.
/// @dev Not Safe execution, not a binding permission, not a reusable production trust root.
/// All five current synthetic owners must sign a distinct domain for this exact state.
contract V4CombinedSuccessorConsentProbe {
    error Denied();
    bytes32 private constant STAGE_HASH=0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e;
    bytes32 private constant TOKEN_HASH=0x2a49d2878eddbc4d35fc2da4e5e35d7192d9aac0787f870e61ba73a9d3aa149f;
    bytes32 private constant RECORD=0xd35750b8e49826280feca8bad5f72e55fee9482fde000c8ea97178276ddb7eab;
    struct Consent {
        address stage; bytes32 plan; bytes32 record;
        uint256 epoch; uint256 nonce; uint256 validAfter; uint256 validUntil;
    }
    constructor(Consent memory x,bytes[] memory signatures){
        if(block.chainid!=31337||x.stage.codehash!=STAGE_HASH||x.plan==0||x.record!=RECORD||
           x.validAfter>block.timestamp||x.validUntil<=block.timestamp||x.validUntil<=x.validAfter||
           x.validUntil-x.validAfter>1 days||signatures.length!=5)revert Denied();
        IV4CombinedStageReadOnly s=IV4CombinedStageReadOnly(x.stage);
        address asset=s.token();
        if(asset.codehash!=TOKEN_HASH||s.tokenHash()!=TOKEN_HASH||s.expectedPlan()!=x.plan||s.record()!=RECORD||
           s.controller().code.length==0||s.controller().codehash!=s.controllerHash())revert Denied();
        s.validate(asset,x.plan,x.record);
        IV4CombinedConsentGuard g=IV4CombinedConsentGuard(s.controller());
        g.validateConfig();
        Safe w=g.wallet();
        if(g.epoch()!=x.epoch||w.nonce()!=x.nonce||g.token()!=address(0)||g.transactionActive()||
           w.getThreshold()!=3||w.getOwners().length!=5)revert Denied();
        bytes32 digest=keccak256(abi.encode("CLIMB_V4_LOCAL_COMBINED_SUCCESSOR_CONSENT_PROBE_V1",
            block.chainid,x,address(g),address(g).codehash,address(w),address(w).codehash,asset,asset.codehash));
        address last;
        for(uint256 i;i<5;++i){
            if(signatures[i].length!=65)revert Denied();
            (address signer,ECDSA.RecoverError err)=ECDSA.tryRecover(digest,signatures[i]);
            if(err!=ECDSA.RecoverError.NoError||signer<=last||signer.code.length!=0||!w.isOwner(signer))revert Denied();
            last=signer;
        }
    }
}
