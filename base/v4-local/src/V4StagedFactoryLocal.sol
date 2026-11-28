// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {V4LocalGuardBootstrap} from "./V4LocalEpochGuard.sol";
import {V4DistributionGenesisDeployer} from "./V4DistributionGenesisLocal.sol";
import {V4DistributionGuardLocal} from "./V4DistributionGuardLocal.sol";

/// @notice Local-only staged deployment candidate. No new reserve release authority.
/// @dev The expected pins MUST originate from an independently verified manifest.
/// A caller can deploy a different factory with self-selected hashes; this contract
/// cannot authenticate that factory or the manifest. Do not treat it as production provenance.
contract V4StagedFactoryLocal {
    error InvalidPins();
    struct Pins {
        address singleton;
        address bootstrap;
        address helper;
        bytes32 singletonHash;
        bytes32 bootstrapHash;
        bytes32 helperHash;
    }
    address public immutable singleton;
    address public immutable bootstrap;
    address public immutable helper;
    bytes32 public immutable singletonHash;
    bytes32 public immutable bootstrapHash;
    bytes32 public immutable helperHash;
    bytes32 public immutable manifestDigest;
    event Created(address indexed wallet,address indexed guard,bytes32 indexed manifest);
    constructor(Pins memory p){
        if(p.singleton==p.bootstrap||p.singleton==p.helper||p.bootstrap==p.helper)revert InvalidPins();
        singleton=p.singleton;bootstrap=p.bootstrap;helper=p.helper;
        singletonHash=p.singletonHash;bootstrapHash=p.bootstrapHash;helperHash=p.helperHash;
        manifestDigest=keccak256(abi.encode(block.chainid,p));
        validatePins();
    }
    function _match(address a,bytes32 h) private view returns(bool){
        return a.code.length!=0&&h!=0&&a.codehash==h;
    }
    function validatePins() public view {
        if(block.chainid!=31337||!_match(singleton,singletonHash)||!_match(bootstrap,bootstrapHash)||!_match(helper,helperHash))revert InvalidPins();
    }
    function create(address[] calldata owners) external returns(Safe wallet,V4DistributionGuardLocal guard){
        validatePins();
        if(owners.length!=5)revert InvalidPins();
        for(uint256 i;i<5;++i){
            if(owners[i]==address(0)||owners[i]==address(1)||owners[i].code.length!=0)revert InvalidPins();
            for(uint256 j;j<i;++j)if(owners[i]==owners[j])revert InvalidPins();
        }
        wallet=Safe(payable(address(new SafeProxy(singleton))));
        guard=new V4DistributionGuardLocal(wallet,singleton,V4DistributionGenesisDeployer(helper));
        wallet.setup(owners,3,bootstrap,abi.encodeCall(V4LocalGuardBootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        validatePins();guard.validateConfig();
        if(keccak256(abi.encode(wallet.getOwners()))!=keccak256(abi.encode(owners))||
           guard.deployerHash()!=helperHash||guard.singletonHash()!=singletonHash)revert InvalidPins();
        emit Created(address(wallet),address(guard),manifestDigest);
    }
}
