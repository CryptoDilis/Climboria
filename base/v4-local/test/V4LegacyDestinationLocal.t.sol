// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4LegacyDestinationLocal} from "../src/V4LegacyDestinationLocal.sol";
interface VmLegacyDestination {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4LegacyDestinationLocalTest {
    VmLegacyDestination constant vm=VmLegacyDestination(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant KEY=0xA11CE;
    uint64 constant START=100 days;
    uint256 constant CURVE_N=0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141;
    V4LegacyDestinationLocal verifier;
    function setUp() public {vm.chainId(31337);vm.warp(START);verifier=new V4LegacyDestinationLocal();}
    function intent() private returns(V4LegacyDestinationLocal.Intent memory x) {
        x=V4LegacyDestinationLocal.Intent(bytes32(uint256(1)),bytes32(uint256(2)),bytes32(uint256(3)),
            bytes32(uint256(4)),vm.addr(KEY),address(0x10001),address(0x10002),100,99,60,
            bytes32(uint256(5)),START,START+300);
    }
    function signFor(V4LegacyDestinationLocal.Intent memory x,uint256 key) private returns(bytes memory){
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(key,verifier.digest(x));return abi.encodePacked(r,s,v);
    }
    function reject(V4LegacyDestinationLocal.Intent memory x,bytes memory sig) private {
        vm.expectRevert();verifier.verify(x,sig);
    }
    function testDestinationValidSignatureAndTypedDomain() public {
        V4LegacyDestinationLocal.Intent memory x=intent();
        bytes32 domain=keccak256(abi.encode(
            keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
            keccak256("CLIMB V4 Synthetic Destination"),keccak256("1"),uint256(31337),address(verifier)));
        bytes32 expected=keccak256(abi.encodePacked(hex"1901",domain,
            keccak256(abi.encode(verifier.INTENT_TYPEHASH(),x))));
        require(verifier.digest(x)==expected&&verifier.verify(x,signFor(x,KEY))==expected);
    }
    function testDestinationWrongSignerAndTamperedSignature() public {
        V4LegacyDestinationLocal.Intent memory x=intent();
        reject(x,signFor(x,0xB0B));
        bytes memory sig=signFor(x,KEY);sig[0]=bytes1(uint8(sig[0])^1);
        reject(x,sig);reject(x,hex"01");
    }
    function testDestinationEveryContextFieldBound() public {
        V4LegacyDestinationLocal.Intent memory x=intent();
        bytes memory sig=signFor(x,KEY);
        x.campaign=bytes32(uint256(11));reject(x,sig);x=intent();
        x.eligibilityCommitment=bytes32(uint256(12));reject(x,sig);x=intent();
        x.sourceId=bytes32(uint256(13));reject(x,sig);x=intent();
        x.sourceAuthorizationDigest=bytes32(uint256(14));reject(x,sig);x=intent();
        x.destination=vm.addr(0xB0B);reject(x,sig);x=intent();
        x.claimContract=address(0x10003);reject(x,sig);x=intent();
        x.asset=address(0x10004);reject(x,sig);x=intent();
        x.cutoff=101;reject(x,sig);x=intent();
        x.acquiredSlot=98;reject(x,sig);x=intent();
        x.amount=61;reject(x,sig);x=intent();
        x.nonce=bytes32(uint256(15));reject(x,sig);x=intent();
        x.issuedAt=START-1;reject(x,sig);x=intent();
        x.expiresAt=START+301;reject(x,sig);
    }
    function testDestinationWindowBoundaries() public {
        V4LegacyDestinationLocal.Intent memory x=intent();bytes memory sig=signFor(x,KEY);
        vm.warp(START-1);reject(x,sig);vm.warp(START);verifier.verify(x,sig);
        vm.warp(START+299);verifier.verify(x,sig);vm.warp(START+300);reject(x,sig);
        x=intent();x.expiresAt=START+601;reject(x,signFor(x,KEY));
    }
    function testDestinationCrossVerifierAndPublicChainDenied() public {
        V4LegacyDestinationLocal.Intent memory x=intent();bytes memory sig=signFor(x,KEY);
        V4LegacyDestinationLocal other=new V4LegacyDestinationLocal();
        vm.expectRevert();other.verify(x,sig);
        vm.chainId(8453);reject(x,sig);
        vm.expectRevert();new V4LegacyDestinationLocal();
        vm.chainId(31337);verifier.verify(x,sig);
    }
    function testDestinationInvalidTermsEvenWithValidSignature() public {
        V4LegacyDestinationLocal.Intent memory x=intent();
        x.amount=verifier.MAX_ALLOCATION()+1;reject(x,signFor(x,KEY));x=intent();
        x.acquiredSlot=101;reject(x,signFor(x,KEY));x=intent();
        x.sourceAuthorizationDigest=0;reject(x,signFor(x,KEY));x=intent();
        x.claimContract=x.destination;reject(x,signFor(x,KEY));x=intent();
        x.nonce=0;reject(x,signFor(x,KEY));
    }
    function testDestinationContractAccountRejected() public {
        V4LegacyDestinationLocal.Intent memory x=intent();bytes memory sig=signFor(x,KEY);
        vm.etch(x.destination,hex"60006000f3");reject(x,sig);
        vm.etch(x.destination,hex"");verifier.verify(x,sig);
    }
    function testDestinationHighSMalleabilityDenied() public {
        V4LegacyDestinationLocal.Intent memory x=intent();
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(KEY,verifier.digest(x));
        bytes memory high=abi.encodePacked(r,bytes32(CURVE_N-uint256(s)),uint8(v==27?28:27));
        reject(x,high);verifier.verify(x,abi.encodePacked(r,s,v));
    }
}
