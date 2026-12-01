// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {V4LocalGuardBootstrap} from "./V4LocalEpochGuard.sol";
import {V4VoteSourceLocal} from "./V4DaoAuthorizationLocal.sol";
import {V4TransferGatedSafeLocal} from "./V4TransferGatedSafeLocal.sol";

/// @notice Local atomic proxy creation, guard construction and exact owner initialization.
/// @dev Exact compiler creation prefix and dependency runtimes pinned from #1330.
/// Unanimous fixture owner consent and internally constructed immutable electorate.
/// Human custody, independently approved owner identities and electorate remain external gates.
contract V4OwnerConsentBootstrapLocal {
    error Denied();
    uint256 public constant GUARD_CREATION_BYTES = 48152;
    uint256 public constant GUARD_ARGS_BYTES = 384;
    bytes32 public constant GUARD_CREATION_HASH = 0xea268c800e2aab784bbe37f2a6d87b9735b2d1c817b6630a52f1a0ff04ead9c9;
    bytes32 public constant SINGLETON_RUNTIME_HASH = 0x891f6017fe9003aa4d371e38f67793d90081292cd07b49ce03b0751975d28eb2;
    bytes32 public constant PROXY_RUNTIME_HASH = 0xfc93f1e38869f2d54332e80a5ed7ff0b0f5d557a0ae6c6f29de4f89865f806bb;
    bytes32 public constant INSTALLER_RUNTIME_HASH = 0x365b0623769892444e56b7c214996db2c22eb6b0f2e48ea224a5c17a40e45bf3;
    struct GuardArgs {address wallet;address singleton;address reviewer;address source;address witnessFactory;address[3] witnesses;bytes32[4] context;}
    bytes32 public immutable plan;
    V4VoteSourceLocal public immutable voteSource;
    bytes32 public immutable voteSourceHash;
    bytes32 public immutable electorateHash;
    uint256 public constant MAX_VOTERS=64;
    uint256 public constant MAX_CONSENT_WINDOW=1 days;
    address public immutable expectedWallet;
    address public immutable expectedGuard;
    address public wallet;
    address public guard;
    bytes32 public record;
    event Bootstrapped(address indexed wallet,address indexed guard,bytes32 indexed record);
    constructor(bytes32 p,address[] memory voters,uint256[] memory weights,uint256 quorum,uint256 period){
        if(block.chainid!=31337||p==0||voters.length==0||voters.length>MAX_VOTERS||voters.length!=weights.length)revert Denied();
        plan=p;
        electorateHash=keccak256(abi.encode("CLIMB_V4_LOCAL_BOOTSTRAP_ELECTORATE_V1",voters,weights,quorum,period));
        V4VoteSourceLocal v=new V4VoteSourceLocal(voters,weights,quorum,period);
        if(address(v)!=_child(1))revert Denied();
        voteSource=v;voteSourceHash=address(v).codehash;
        expectedWallet=_child(2);
        expectedGuard=_child(3);
    }
    function _child(uint8 n) private view returns(address){
        return address(uint160(uint256(keccak256(abi.encodePacked(hex"d694",address(this),n)))));
    }
    function digest(address singleton,bytes32 singletonHash,address[5] calldata owners,bytes32 initHash) public view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_OWNER_CONSENT_SAFE_BOOTSTRAP_V1",block.chainid,address(this),
            expectedWallet,expectedGuard,singleton,singletonHash,owners,initHash,electorateHash));
    }
    function consentDigest(uint256 from,uint256 until) public view returns(bytes32){
        return ECDSA.toEthSignedMessageHash(keccak256(abi.encode("CLIMB_V4_LOCAL_UNANIMOUS_BOOTSTRAP_CONSENT_V1",
            block.chainid,address(this),plan,electorateHash,address(voteSource),voteSourceHash,from,until)));
    }
    function deploy(address singleton,bytes32 singletonHash,address[5] calldata intended,bytes calldata initcode,
        uint256 from,uint256 until,bytes[5] calldata signatures) external returns(address w,address g){
        if(block.chainid!=31337||from>block.timestamp||until<=block.timestamp||until<=from||
           until-from>MAX_CONSENT_WINDOW||address(voteSource).codehash!=voteSourceHash)revert Denied();
        bytes32 d=consentDigest(from,until);
        for(uint256 i;i<5;++i){
            if(signatures[i].length!=65||ECDSA.recover(d,signatures[i])!=intended[i])revert Denied();
        }
        return _deploy(singleton,singletonHash,intended,initcode);
    }
    function _deploy(address singleton,bytes32 singletonHash,address[5] calldata intended,bytes calldata initcode)
        private returns(address w,address g){
        if(block.chainid!=31337||wallet!=address(0)||record!=0||singleton.code.length==0||singleton.codehash!=singletonHash||singletonHash!=SINGLETON_RUNTIME_HASH||
           initcode.length!=GUARD_CREATION_BYTES+GUARD_ARGS_BYTES||digest(singleton,singletonHash,intended,keccak256(initcode))!=plan)revert Denied();
        _admitGuard(singleton,intended,initcode);
        address[] memory owners=_owners(singleton,intended);
        w=address(new SafeProxy(singleton));
        if(w!=expectedWallet||w.codehash!=PROXY_RUNTIME_HASH)revert Denied();
        // Set before constructor execution to block reentrant deployment;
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
    function _admitGuard(address singleton,address[5] calldata intended,bytes calldata initcode) private view {
        if(keccak256(initcode[:GUARD_CREATION_BYTES])!=GUARD_CREATION_HASH)revert Denied();
        bytes calldata suffix=initcode[GUARD_CREATION_BYTES:];
        GuardArgs memory a=abi.decode(suffix,(GuardArgs));
        if(keccak256(suffix)!=keccak256(abi.encode(a))||a.wallet!=expectedWallet||a.singleton!=singleton||
           a.source!=address(voteSource)||a.source.codehash!=voteSourceHash||a.reviewer==address(this)||a.reviewer==expectedWallet||a.reviewer==expectedGuard)revert Denied();
        for(uint256 i;i<5;++i){
            if(intended[i]==a.reviewer||V4VoteSourceLocal(a.source).weight(intended[i])!=0)revert Denied();
            for(uint256 j;j<3;++j)if(intended[i]==a.witnesses[j])revert Denied();
        }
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
        if(address(bootstrap).codehash!=INSTALLER_RUNTIME_HASH)revert Denied();
        Safe account=Safe(payable(w));
        account.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(g)),address(0),address(0),0,payable(address(0)));
        control.validateConfig();
        address[] memory actual=account.getOwners();
        if(actual.length!=5||account.nonce()!=0||account.getThreshold()!=3)revert Denied();
        for(uint256 i;i<5;++i)if(actual[i]!=owners[i]||!account.isOwner(owners[i]))revert Denied();
    }
    function _record(bytes32 singletonHash,address[5] calldata intended) private view returns(bytes32){
        return keccak256(abi.encode("CLIMB_V4_LOCAL_OWNER_CONSENT_SAFE_RECORD_V1",plan,wallet,wallet.codehash,guard,guard.codehash,singletonHash,intended));
    }
}
