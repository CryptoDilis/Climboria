// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {V4LocalGuardBootstrap} from "./V4LocalEpochGuard.sol";
import {V4TransferGatedSafeLocal} from "./V4TransferGatedSafeLocal.sol";

/// @notice Local atomic proxy creation, guard construction and exact owner initialization.
/// @dev The plan must be independently authenticated before use. A hash of caller-selected
/// initcode is not a canonical bytecode oracle. No token deployment or custody authority.
contract V4AtomicSafeBootstrapLocal {
    error Denied();
    bytes32 public immutable plan;
    address public immutable expectedWallet;
    address public immutable expectedGuard;
    address public wallet;
    address public guard;
    bytes32 public record;
    event Bootstrapped(address indexed wallet,address indexed guard,bytes32 indexed record);
    constructor(bytes32 p){
        if(block.chainid!=31337||p==0)revert Denied();
        plan=p;
        expectedWallet=_child(1);
        expectedGuard=_child(2);
    }
    function _child(uint8 n) private view returns(address){
        return address(uint160(uint256(keccak256(abi.encodePacked(hex"d694",address(this),n)))));
    }
    function digest(address singleton,bytes32 singletonHash,address[5] calldata owners,bytes32 initHash) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_ATOMIC_SAFE_BOOTSTRAP_V1",block.chainid,address(this),
            expectedWallet,expectedGuard,singleton,singletonHash,owners,initHash));
    }
    function deploy(address singleton,bytes32 singletonHash,address[5] calldata intended,bytes calldata initcode)
        external returns(address w,address g){
        if(block.chainid!=31337||wallet!=address(0)||record!=0||singleton.code.length==0||singleton.codehash!=singletonHash||
           initcode.length==0||initcode.length>49152||digest(singleton,singletonHash,intended,keccak256(initcode))!=plan)revert Denied();
        address[] memory owners=_owners(singleton,intended);
        w=address(new SafeProxy(singleton));
        if(w!=expectedWallet)revert Denied();
        // Set before untrusted constructor execution to block reentrant deployment;
        // any failure rolls back the proxy, nonce and this state.
        wallet=w;
        bytes memory code=initcode;
        assembly { g := create(0,add(code,32),mload(code)) }
        if(g!=expectedGuard||g.code.length==0)revert Denied();
        _initialize(w,g,singleton,owners);
        guard=g;
        record=_record(singletonHash,intended);
        emit Bootstrapped(w,g,record);
    }
    function _owners(address singleton,address[5] calldata intended) private view returns(address[] memory owners){
        owners=new address[](5);
        for(uint256 i;i<5;++i){
            address a=intended[i];
            if(uint160(a)<=0xffff||a.code.length!=0||a==expectedWallet||a==expectedGuard||a==address(this)||a==singleton)revert Denied();
            for(uint256 j;j<i;++j)if(a==intended[j])revert Denied();
            owners[i]=a;
        }
    }
    function _initialize(address w,address g,address singleton,address[] memory owners) private {
        V4TransferGatedSafeLocal control=V4TransferGatedSafeLocal(g);
        if(address(control.wallet())!=w||control.singleton()!=singleton||control.epoch()!=1||
           address(control.token())!=address(0))revert Denied();
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        Safe account=Safe(payable(w));
        account.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(g)),address(0),address(0),0,payable(address(0)));
        control.validateConfig();
        address[] memory actual=account.getOwners();
        if(actual.length!=5||account.nonce()!=0||account.getThreshold()!=3)revert Denied();
        for(uint256 i;i<5;++i)if(actual[i]!=owners[i]||!account.isOwner(owners[i]))revert Denied();
    }
    function _record(bytes32 singletonHash,address[5] calldata intended) private view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_ATOMIC_SAFE_RECORD_V1",plan,wallet,wallet.codehash,guard,guard.codehash,singletonHash,intended));
    }
}
