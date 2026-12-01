// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4TransferGatedSafeLocal} from "../src/V4TransferGatedSafeLocal.sol";
import {V4BurnAwareWitnessPolicyFactoryLocal} from "../src/V4BurnAwareWitnessPolicyFactoryLocal.sol";
import {V4VoteSourceLocal} from "../src/V4DaoAuthorizationLocal.sol";
import {V4OwnerConsentBootstrapLocal} from "../src/V4OwnerConsentBootstrapLocal.sol";
interface VmOwnerConsentBootstrap {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
    function getNonce(address) external view returns(uint64);
    function computeCreateAddress(address,uint256) external pure returns(address);
}
contract V4OwnerConsentBootstrapLocalTest {
    VmOwnerConsentBootstrap constant vm=VmOwnerConsentBootstrap(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant REVIEWER=address(0x100003);
    uint256[5] keys=[uint256(0x12345),0x23456,0x34567,0x45679,0x56789];
    address[5] intended;
    Safe singleton;
    V4BurnAwareWitnessPolicyFactoryLocal witnessFactory;
    V4OwnerConsentBootstrapLocal factory;
    bytes initcode;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        // Keep witness keys disjoint from all five owner keys.
        keys[4]=0x78901;
        for(uint256 i;i<5;++i)intended[i]=vm.addr(keys[i]);
        singleton=new Safe();witnessFactory=new V4BurnAwareWitnessPolicyFactoryLocal();
        makeFactory(0);
    }
    function electorate() private pure returns(address[] memory voters,uint256[] memory weights){
        voters=new address[](2);voters[0]=address(0x100004);voters[1]=address(0x100005);
        weights=new uint256[](2);weights[0]=1;weights[1]=2;
    }
    function buildCode(address w,address source,uint256 mode) private returns(bytes memory){
        address[3] memory witnesses=[vm.addr(0x45678),vm.addr(0x56789),vm.addr(0x67890)];
        bytes32[4] memory context=[bytes32(uint256(11)),bytes32(uint256(12)),bytes32(uint256(13)),bytes32(uint256(14))];
        if(mode==2)context[0]=0;
        return abi.encodePacked(type(V4TransferGatedSafeLocal).creationCode,
            abi.encode(w,address(singleton),REVIEWER,source,address(witnessFactory),witnesses,context));
    }
    function makeFactory(uint256 mode) private {
        (address[] memory voters,uint256[] memory weights)=electorate();
        address substitute;
        if(mode==1)substitute=address(new V4VoteSourceLocal(voters,weights,2,1 days));
        address predicted=vm.computeCreateAddress(address(this),vm.getNonce(address(this)));
        address source=vm.computeCreateAddress(predicted,1);
        address w=vm.computeCreateAddress(predicted,2);
        address g=vm.computeCreateAddress(predicted,3);
        initcode=buildCode(w,mode==1?substitute:source,mode);
        bytes32 e=keccak256(abi.encode("CLIMB_V4_LOCAL_BOOTSTRAP_ELECTORATE_V1",voters,weights,uint256(2),uint256(1 days)));
        bytes32 p=keccak256(abi.encode("CLIMB_V4_LOCAL_OWNER_CONSENT_SAFE_BOOTSTRAP_V1",uint256(31337),predicted,
            w,g,address(singleton),address(singleton).codehash,intended,keccak256(initcode),e));
        factory=new V4OwnerConsentBootstrapLocal(p,voters,weights,2,1 days);
        require(address(factory)==predicted&&address(factory.voteSource())==source&&factory.expectedWallet()==w&&factory.expectedGuard()==g);
        require(factory.electorateHash()==e);
    }
    function signatures(uint256 from,uint256 until) private returns(bytes[5] memory out){
        bytes32 d=factory.consentDigest(from,until);
        for(uint256 i;i<5;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],d);out[i]=abi.encodePacked(r,s,v);}
    }
    function reject(uint256 from,uint256 until,bytes[5] memory sigs) private {
        bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode,from,until,sigs);
        require(factory.wallet()==address(0)&&factory.guard()==address(0)&&factory.record()==0);
        require(factory.expectedWallet().code.length==0&&factory.expectedGuard().code.length==0);
    }
    function bootstrap() private {
        bytes[5] memory sigs=signatures(START,START+1 hours);
        bytes32 h=address(singleton).codehash;address[5] memory o=intended;bytes memory code=initcode;
        vm.prank(address(0x200099));(address w,address g)=factory.deploy(address(singleton),h,o,code,START,START+1 hours,sigs);
        assertBootstrapped(w,g);
        rejectReplay(sigs);
    }
    function rejectReplay(bytes[5] memory sigs) private {
        bytes32 h=address(singleton).codehash;
        vm.expectRevert();factory.deploy(address(singleton),h,intended,initcode,START,START+1 hours,sigs);
    }
    function assertBootstrapped(address w,address g) private view {
        V4TransferGatedSafeLocal control=V4TransferGatedSafeLocal(g);control.validateConfig();
        Safe account=Safe(payable(w));address[] memory actual=account.getOwners();
        require(w==factory.expectedWallet()&&g==factory.expectedGuard()&&factory.record()!=0);
        require(account.nonce()==0&&account.getThreshold()==3&&actual.length==5);
        for(uint256 i;i<5;++i)require(actual[i]==intended[i]);
        V4VoteSourceLocal source=factory.voteSource();
        require(address(control.source())==address(source)&&address(source).codehash==factory.voteSourceHash());
        require(source.totalWeight()==3&&source.quorum()==2&&source.duration()==1 days&&source.weight(address(0x100004))==1&&source.weight(address(0x100005))==2);
    }
    function testOwnerConsentExactUnanimousPlanAndElectorate() public {bootstrap();}
    function testOwnerConsentMissingAndSwappedSignaturesDenied() public {
        bytes[5] memory sigs=signatures(START,START+1 hours);sigs[4]=hex"";
        reject(START,START+1 hours,sigs);
        sigs=signatures(START,START+1 hours);(sigs[0],sigs[1])=(sigs[1],sigs[0]);
        reject(START,START+1 hours,sigs);bootstrap();
    }
    function testOwnerConsentWrongWindowAndExpiredDenied() public {
        bytes[5] memory sigs=signatures(START,START+1 hours);
        reject(START,START+2 hours,sigs);
        sigs=signatures(START,START+2 days);reject(START,START+2 days,sigs);
        sigs=signatures(START,START+1 hours);
        vm.warp(START+1 hours);reject(START,START+1 hours,sigs);
    }
    function testOwnerConsentCrossFactoryReplayDenied() public {
        bytes[5] memory sigs=signatures(START,START+1 hours);
        makeFactory(0);reject(START,START+1 hours,sigs);bootstrap();
    }
    function testOwnerConsentSubstitutedVoteSourceDenied() public {
        makeFactory(1);reject(START,START+1 hours,signatures(START,START+1 hours));
    }
    function testOwnerConsentVoteSourceMutationDenied() public {
        address source=address(factory.voteSource());bytes memory original=source.code;
        bytes[5] memory sigs=signatures(START,START+1 hours);
        vm.etch(source,hex"60006000f3");reject(START,START+1 hours,sigs);
        vm.etch(source,original);bootstrap();
    }
    function testOwnerConsentConstructorFailureRollsBackProxyAndGuard() public {
        makeFactory(2);reject(START,START+1 hours,signatures(START,START+1 hours));
        require(address(factory.voteSource()).code.length!=0);
    }
}
