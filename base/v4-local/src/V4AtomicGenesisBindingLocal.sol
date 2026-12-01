// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4TransferGatedSafeLocal} from "./V4TransferGatedSafeLocal.sol";
import {V4TransferGatedModularProvenanceLocal} from "./V4TransferGatedModularProvenanceLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "./V4TransferGatedModularGenesisLocal.sol";
import {IModularFactoryLocal} from "./V4ModularFactoriesLocal.sol";

/// @notice Stateless local relayer for an already committed, empty genesis stage.
/// @dev Does not select signers, custody assets or grant execution authority.
/// The signed record must be predicted for the actual constructor timestamp.
/// This is not atomic creation of the Safe, stage and entire ecosystem.
contract V4AtomicGenesisBindingLocal {
    error Denied();
    bytes32 public constant STAGE_RUNTIME_HASH = 0xbbb7d0f791727cb14f472eae8851b29da87862602f2eec103a781a4f5a85e199;
    function execute(V4TransferGatedSafeLocal.GenesisBinding calldata binding,
        IModularFactoryLocal.Config calldata cfg,address[4] calldata modules,bytes32[4] calldata hashes,
        bytes calldata signatures) external returns(address asset){
        if(block.chainid!=31337||binding.stage.codehash!=STAGE_RUNTIME_HASH||binding.record==0||
           binding.marketing!=cfg.marketing||signatures.length!=195)revert Denied();
        V4TransferGatedModularProvenanceLocal stage=V4TransferGatedModularProvenanceLocal(binding.stage);
        V4TransferGatedSafeLocal control=V4TransferGatedSafeLocal(cfg.controller);
        control.validateConfig();
        if(address(stage.token())!=address(0)||stage.record()!=0||stage.expectedPlan()!=binding.plan||
           address(control.token())!=address(0))revert Denied();
        asset=stage.deploy(cfg,modules,hashes);
        if(asset!=stage.expectedToken()||stage.record()!=binding.record)revert Denied();
        _bind(control,binding,signatures);
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        if(address(control.token())!=asset||!t.burnEnabled()||t.totalBurned()!=0||
           t.totalSupply()!=t.initialSupply()||control.genesisManifest()!=binding.record)revert Denied();
    }
    function _bind(V4TransferGatedSafeLocal control,V4TransferGatedSafeLocal.GenesisBinding calldata binding,
        bytes calldata signatures) private {
        Safe wallet=control.wallet();
        if(!wallet.execTransaction(address(control),0,abi.encodeCall(control.bindGenesis,(binding)),
           Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures))revert Denied();
    }
}
