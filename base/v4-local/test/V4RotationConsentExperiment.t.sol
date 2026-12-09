// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {BaseGuard} from "safe-contracts/base/GuardManager.sol";
// V3 baseline: e18ec20c06649a5f70d4dcaf8ccc42edad0a03b9 base/safe-custody/src/SafeEpochGuardFixture.sol.
// Chain restriction, names, and factory composition adapted for local V4 tests.

interface IConsentExperimentProxy { function masterCopy() external view returns(address); }

/// @notice TEST ONLY fork of V4LocalEpochGuard; not canonical, not a token controller, never fund.
/// Not independently reviewed, no recovery below quorum, do not fund.
contract RotationConsentExperiment is BaseGuard {
    error InvalidConfig();
    error InvalidAuthorizationWindow();
    uint256 public constant MAX_AUTHORIZATION_WINDOW=1 days;
    error Unauthorized();
    error Forbidden();
    error NotReady();
    error UnsupportedSignatureMode();
    error TransactionInProgress();
    uint256 public constant DELAY=2 days;
    uint256 public constant WINDOW=7 days;
    uint256 private constant GUARD_SLOT=0x4a204f620c8c5ccdca3fd54d003badd85ba500436a431f0cbda4f558c93c34c8;
    uint256 private constant FALLBACK_SLOT=0x6c9a6c4a39284e37ed1cf53d337577d14212a4870fb976a4366c693b939918d5;
    bytes4 private constant SWAP=bytes4(keccak256("swapOwner(address,address,address)"));
    Safe public immutable wallet;
    address public immutable singleton;
    bytes32 public immutable proxyHash;
    bytes32 public immutable singletonHash;
    uint256 public epoch=1;
    // Every scheduled rotation has a distinct signed execution payload, even after cancellation.
    uint256 public rotationSerial;
    struct Rotation { bytes32 digest; address oldOwner; address newOwner; uint256 readyAt; uint256 expiresAt; }
    Rotation public pending;
    bool private rotating;
    bool public transactionActive;
    event RotationScheduled(uint256 indexed epoch,bytes32 indexed digest,uint256 readyAt,uint256 expiresAt);
    event RotationCancelled(uint256 indexed epoch,bytes32 indexed digest);
    event AuthorizationInvalidated(uint256 indexed epoch,uint256 indexed consumedNonce);
    event Rotated(uint256 indexed epoch,address indexed oldOwner,address indexed newOwner);

    constructor(Safe account,address implementation){
        if(block.chainid!=31337||address(account).code.length==0||implementation.code.length==0||
           IConsentExperimentProxy(address(account)).masterCopy()!=implementation) revert InvalidConfig();
        wallet=account;singleton=implementation;
        proxyHash=address(account).codehash;singletonHash=implementation.codehash;
    }
    modifier onlyWallet(){_requireWallet();_;}
    function _requireWallet() private view {if(msg.sender!=address(wallet))revert Unauthorized();}
    function threshold() external view returns(uint256){validateConfig();return wallet.getThreshold();}
    function memberCount() external view returns(uint256){validateConfig();return wallet.getOwners().length;}
    function isMember(address a) external view returns(bool){validateConfig();return wallet.isOwner(a);}
    function validateConfig() public view {
        if(block.chainid!=31337||address(wallet).codehash!=proxyHash||singleton.codehash!=singletonHash||
           IConsentExperimentProxy(address(wallet)).masterCopy()!=singleton||wallet.getThreshold()!=3||
           wallet.getOwners().length!=5||abi.decode(wallet.getStorageAt(GUARD_SLOT,1),(address))!=address(this)||
           abi.decode(wallet.getStorageAt(FALLBACK_SLOT,1),(address))!=address(0)) revert InvalidConfig();
        (address[] memory modules,address next)=wallet.getModulesPaginated(address(1),1);
        if(modules.length!=0||next!=address(1))revert InvalidConfig();
    }
    function _eligibleReplacement(address oldOwner,address newOwner) private view returns(bool){
        return wallet.isOwner(oldOwner)&&!wallet.isOwner(newOwner)&&uint160(newOwner)>0xffff&&
            newOwner!=address(wallet)&&newOwner!=address(this)&&newOwner.code.length==0&&_rotationOwnerAllowed(newOwner);
    }
    function _authorizationWindow(uint256 validAfter,uint256 validUntil) internal view {
        if(validAfter>block.timestamp||validUntil<=block.timestamp||validUntil<=validAfter||validUntil-validAfter>MAX_AUTHORIZATION_WINDOW)revert InvalidAuthorizationWindow();
    }
    function scheduleRotation(uint256 expectedEpoch,address prev,address oldOwner,address newOwner,uint256 validAfter,uint256 validUntil) external onlyWallet {
        _authorizationWindow(validAfter,validUntil);
        validateConfig();
        if(expectedEpoch!=epoch||rotating||(pending.digest!=0&&block.timestamp<pending.expiresAt)||
           !_eligibleReplacement(oldOwner,newOwner))revert Forbidden();
        address[] memory owners=wallet.getOwners();bool valid;
        for(uint256 i=0;i<owners.length;i++){
            if(owners[i]==oldOwner&&prev==(i==0?address(1):owners[i-1]))valid=true;
        }
        if(!valid)revert Forbidden();
        rotationSerial++;
        bytes32 digest=keccak256(abi.encodePacked(abi.encodeWithSelector(SWAP,prev,oldOwner,newOwner),rotationSerial));
        pending=Rotation(digest,oldOwner,newOwner,block.timestamp+DELAY,block.timestamp+DELAY+WINDOW);
        _onNomination(newOwner);
        emit RotationScheduled(epoch,digest,pending.readyAt,pending.expiresAt);
    }
    function cancelRotation(uint256 expectedEpoch,uint256 expectedSerial) external onlyWallet {
        validateConfig();
        bytes32 d=pending.digest;
        if(expectedEpoch!=epoch||expectedSerial!=rotationSerial||d==0||rotating)revert Forbidden();
        delete pending;emit RotationCancelled(epoch,d);
    }
    // Quorum-only nonce consumption, before or after binding. Must win the
    // transaction ordering race; does not cancel an already executed action.
    function invalidateAuthorization(uint256 expectedEpoch,uint256 expectedNonce) external onlyWallet {
        validateConfig();
        if(!transactionActive||rotating||expectedEpoch!=epoch||expectedNonce!=wallet.nonce()-1)revert Forbidden();
        emit AuthorizationInvalidated(epoch,expectedNonce);
    }
    function checkTransaction(address to,uint256 value,bytes memory data,Enum.Operation operation,
        uint256 safeTxGas,uint256 baseGas,uint256 gasPrice,address gasToken,address payable refundReceiver,
        bytes memory signatures,address) external override onlyWallet {
        if(transactionActive)revert TransactionInProgress();
        if(value!=0||operation!=Enum.Operation.Call||safeTxGas!=0||baseGas!=0||gasPrice!=0||
           gasToken!=address(0)||refundReceiver!=address(0))revert Forbidden();
        _checkSignerModes(signatures);
        transactionActive=true;
        _checkCall(to,data);
    }
    // Safe has already verified three distinct, sorted owners. Require an actual
    // ECDSA signature for each; approved-hash and sender modes cannot prove fresh
    // key authorization, even if a delegated account later clears its code.
    // Do not reject a whole owner set merely because a non-signing owner has code.
    function _checkSignerModes(bytes memory signatures) private pure {
        if(signatures.length!=195)revert UnsupportedSignatureMode();
        for(uint256 i=0;i<3;i++){
            uint8 v=uint8(signatures[i*65+64]);
            if(v!=27&&v!=28&&v!=31&&v!=32)revert UnsupportedSignatureMode();
        }
    }
    function _onNomination(address) internal virtual {}
    function _rotationOwnerAllowed(address) internal view virtual returns(bool){return true;}
    function _policyCallAllowed(bytes4,uint256) internal view virtual returns(bool){return false;}
    function _checkCall(address to,bytes memory data) private {
        validateConfig();
        if(rotating||data.length<4)revert Forbidden();
        bytes4 selector=bytes4(data);
        if(to==address(this)){
            if((selector==this.scheduleRotation.selector&&data.length==196)||
               (selector==this.cancelRotation.selector&&data.length==68)||
               (selector==this.invalidateAuthorization.selector&&data.length==68)||_policyCallAllowed(selector,data.length))return;
            revert Forbidden();
        }
        if(to!=address(wallet)||selector!=SWAP||data.length!=261)revert Forbidden();
        // Safe swapOwner decodes its three address arguments; the appended serial is
        // additionally authenticated by the Safe transaction hash and this guard's digest.
        Rotation memory p=pending;
        if(p.digest==0||block.timestamp<p.readyAt||block.timestamp>=p.expiresAt)revert NotReady();
        _verifyConsent(data,p);
        // A scheduled address may acquire code or cease to satisfy policy during the delay.
        if(!_eligibleReplacement(p.oldOwner,p.newOwner))revert Forbidden();
        rotating=true;
    }
    function consentDigest(bytes32 prefix,uint256 nonce,uint256 from,uint256 until) public view returns(bytes32){
        return ECDSA.toEthSignedMessageHash(keccak256(abi.encode(
            "CLIMB_V4_ROTATION_CONSENT_EXPERIMENT_V1",block.chainid,address(this),address(wallet),epoch,prefix,nonce,from,until)));
    }
    function parseConsent(bytes calldata data) external pure returns(bytes32,uint256,uint256,bytes memory){
        if(data.length!=261)revert Forbidden();
        (uint256 from,uint256 until)=abi.decode(data[132:196],(uint256,uint256));
        return (keccak256(data[:132]),from,until,data[196:]);
    }
    function _verifyConsent(bytes memory data,Rotation memory p) private view {
        (bytes32 prefix,uint256 from,uint256 until,bytes memory sig)=this.parseConsent(data);
        if(prefix!=p.digest||until>p.expiresAt||wallet.nonce()==0)revert Forbidden();
        _authorizationWindow(from,until);
        if(ECDSA.recover(consentDigest(prefix,wallet.nonce()-1,from,until),sig)!=p.newOwner)revert Forbidden();
    }
    function checkAfterExecution(bytes32,bool success) external override onlyWallet {
        if(!transactionActive||!success)revert Forbidden();
        validateConfig();
        if(rotating){
            Rotation memory p=pending;
            if(wallet.isOwner(p.oldOwner)||!wallet.isOwner(p.newOwner)||p.newOwner.code.length!=0||!_rotationOwnerAllowed(p.newOwner))revert InvalidConfig();
            rotating=false;delete pending;epoch++;
            emit Rotated(epoch,p.oldOwner,p.newOwner);
        }
        transactionActive=false;
    }
}


interface VmConsentExperiment {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4RotationConsentExperimentTest {
    VmConsentExperiment constant vm=VmConsentExperiment(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    uint256 constant NEXT_KEY=0x89012;
    uint256[3] keys=[uint256(0x12345),0x23456,0x34567];
    Safe wallet;
    RotationConsentExperiment guard;
    address oldOwner=address(0x100004);
    address next;
    address previous;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        Safe singleton=new Safe();
        wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);
        previous=owners[2];owners[3]=oldOwner;owners[4]=address(0x100005);next=vm.addr(NEXT_KEY);
        guard=new RotationConsentExperiment(wallet,address(singleton));
        V4LocalGuardBootstrap installer=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(installer),abi.encodeCall(installer.install,(address(guard))),
            address(0),address(0),0,payable(address(0)));
        guard.validateConfig();
    }
    function sign(uint256 key,bytes32 d) private returns(bytes memory){
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(key,d);return abi.encodePacked(r,s,v);
    }
    function quorum(address to,bytes memory data,uint256 count) private returns(bytes memory out){
        uint256[3] memory k=keys;
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)
            if(vm.addr(k[i])>vm.addr(k[j]))(k[i],k[j])=(k[j],k[i]);
        bytes32 d=wallet.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<count;++i)out=abi.encodePacked(out,sign(k[i],d));
    }
    function execute(address to,bytes memory data) private {
        bytes memory q=quorum(to,data,3);
        require(wallet.execTransaction(to,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),q));
    }
    function reject(address to,bytes memory data,uint256 count) private {
        bytes memory q=quorum(to,data,count);
        uint256 n=wallet.nonce();uint256 e=guard.epoch();(bytes32 h,,,,)=guard.pending();
        vm.expectRevert();wallet.execTransaction(to,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),q);
        (bytes32 afterHash,,,,)=guard.pending();
        require(wallet.nonce()==n&&guard.epoch()==e&&h==afterHash&&!guard.transactionActive());
        require(wallet.isOwner(oldOwner)&&!wallet.isOwner(next));
        guard.validateConfig();
    }
    function nominate() private {
        execute(address(guard),abi.encodeCall(guard.scheduleRotation,(guard.epoch(),previous,oldOwner,next,block.timestamp,block.timestamp+1 hours)));
    }
    function prefix() private view returns(bytes memory){
        return abi.encodePacked(abi.encodeCall(wallet.swapOwner,(previous,oldOwner,next)),guard.rotationSerial());
    }
    function proof(uint256 nonce,uint256 key) private returns(bytes memory){
        bytes memory p=prefix();uint256 from=block.timestamp;uint256 until=from+1 hours;
        return abi.encodePacked(p,from,until,sign(key,guard.consentDigest(keccak256(p),nonce,from,until)));
    }
    function finish() private {
        execute(address(wallet),proof(wallet.nonce(),NEXT_KEY));
        require(wallet.isOwner(next)&&!wallet.isOwner(oldOwner)&&guard.epoch()==2&&!guard.transactionActive());
        (bytes32 h,,,,)=guard.pending();require(h==0);guard.validateConfig();
    }
    function testExperimentRequiresDelayAndConsentAndExistingQuorum() public {
        nominate();
        reject(address(wallet),proof(wallet.nonce(),NEXT_KEY),3);
        vm.warp(START+2 days);
        reject(address(wallet),prefix(),3);
        reject(address(wallet),proof(wallet.nonce(),NEXT_KEY),2);
        reject(address(wallet),proof(wallet.nonce(),keys[0]),3);
        finish();
    }
    function testExperimentNonceInvalidationRequiresFreshConsent() public {
        nominate();vm.warp(START+2 days);
        bytes memory stale=proof(wallet.nonce(),NEXT_KEY);
        execute(address(guard),abi.encodeCall(guard.invalidateAuthorization,(guard.epoch(),wallet.nonce())));
        reject(address(wallet),stale,3);
        finish();
    }
    function testExperimentCancelledSerialCannotBeReused() public {
        nominate();vm.warp(START+2 days);
        bytes memory stale=proof(wallet.nonce(),NEXT_KEY);
        execute(address(guard),abi.encodeCall(guard.cancelRotation,(guard.epoch(),guard.rotationSerial())));
        reject(address(wallet),stale,3);
        nominate();vm.warp(START+4 days);
        reject(address(wallet),stale,3);
        finish();
    }
    function testExperimentRejectsExpiredRotationAndExtraBytes() public {
        nominate();vm.warp(START+2 days);
        reject(address(wallet),abi.encodePacked(proof(wallet.nonce(),NEXT_KEY),bytes1(0)),3);
        vm.warp(START+9 days);
        reject(address(wallet),proof(wallet.nonce(),NEXT_KEY),3);
        nominate();vm.warp(START+11 days);
        finish();
    }

    function foreignProof(uint256 chain,address verifier,address account,uint256 e) private returns(bytes memory){
        bytes memory p=prefix();uint256 from=block.timestamp;uint256 until=from+1 hours;
        bytes32 d=ECDSA.toEthSignedMessageHash(keccak256(abi.encode(
            "CLIMB_V4_ROTATION_CONSENT_EXPERIMENT_V1",chain,verifier,account,e,keccak256(p),wallet.nonce(),from,until)));
        return abi.encodePacked(p,from,until,sign(NEXT_KEY,d));
    }
    function testExperimentRejectsCrossDomainConsent() public {
        nominate();vm.warp(START+2 days);
        reject(address(wallet),foreignProof(8453,address(guard),address(wallet),guard.epoch()),3);
        reject(address(wallet),foreignProof(31337,address(0x200001),address(wallet),guard.epoch()),3);
        reject(address(wallet),foreignProof(31337,address(guard),address(0x200002),guard.epoch()),3);
        reject(address(wallet),foreignProof(31337,address(guard),address(wallet),guard.epoch()+1),3);
        finish();
    }
    function nominationFor(address candidate) private view returns(bytes memory){
        return abi.encodeCall(guard.scheduleRotation,(guard.epoch(),previous,oldOwner,candidate,block.timestamp,block.timestamp+1 hours));
    }
    function testExperimentRejectsIneligibleReplacementAtNominationAndExecution() public {
        reject(address(guard),nominationFor(address(0)),3);
        reject(address(guard),nominationFor(address(0xffff)),3);
        reject(address(guard),nominationFor(previous),3);
        reject(address(guard),nominationFor(address(wallet)),3);
        reject(address(guard),nominationFor(address(guard)),3);
        vm.etch(next,hex"60006000f3");
        reject(address(guard),nominationFor(next),3);
        vm.etch(next,hex"");
        nominate();vm.warp(START+2 days);
        bytes memory good=proof(wallet.nonce(),NEXT_KEY);
        vm.etch(next,hex"60006000f3");
        reject(address(wallet),good,3);
        vm.etch(next,hex"");
        finish();
    }
    function testExperimentRejectsNonRotationSafeSelfCalls() public {
        reject(address(wallet),abi.encodeWithSignature("changeThreshold(uint256)",uint256(2)),3);
        reject(address(wallet),abi.encodeWithSignature("setGuard(address)",address(0)),3);
        reject(address(wallet),abi.encodeWithSignature("enableModule(address)",next),3);
        reject(address(wallet),abi.encodeWithSignature("setFallbackHandler(address)",next),3);
        nominate();vm.warp(START+2 days);finish();
    }
}
