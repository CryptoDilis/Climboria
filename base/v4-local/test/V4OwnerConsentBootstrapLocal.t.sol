// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4ReplacementConsentLocal} from "../src/V4ReplacementConsentLocal.sol";
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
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
    // Simulated unavailable keys are never passed to the surviving quorum helper.
    function recoverySignatures(Safe account,address to,bytes memory data,uint256[3] memory available,uint256 n)
        private returns(bytes memory out){
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)
            if(vm.addr(available[i])>vm.addr(available[j]))(available[i],available[j])=(available[j],available[i]);
        bytes32 digest=recoveryDigest(account,to,data);
        for(uint256 i;i<n;++i){
            (uint8 v,bytes32 r,bytes32 s)=vm.sign(available[i],digest);out=abi.encodePacked(out,r,s,v);
        }
    }
    function recoveryDigest(Safe account,address to,bytes memory data) private view returns(bytes32){
        return account.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),account.nonce());
    }
    function submit(Safe account,address to,bytes memory data,bytes memory sigs) private {
        require(account.execTransaction(to,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs));
    }
    function surviving() private view returns(uint256[3] memory){
        return [keys[0],keys[1],keys[2]];
    }
    function replacement(Safe account,address oldOwner) private view returns(address prev){
        address[] memory owners=account.getOwners();
        for(uint256 i;i<owners.length;++i)if(owners[i]==oldOwner)return i==0?address(1):owners[i-1];
        revert("old owner absent");
    }
    function nominate(Safe account,V4TransferGatedSafeLocal control,address oldOwner,address next) private {
        bytes memory data=abi.encodeCall(control.scheduleRotation,(control.epoch(),replacement(account,oldOwner),
            oldOwner,next,block.timestamp,block.timestamp+1 hours));
        submit(account,address(control),data,recoverySignatures(account,address(control),data,surviving(),3));
    }
    function rotationData(Safe account,V4TransferGatedSafeLocal control,address oldOwner,address next) private view returns(bytes memory){
        return abi.encodePacked(abi.encodeCall(account.swapOwner,(replacement(account,oldOwner),oldOwner,next)),control.rotationSerial());
    }
    function replaceLost(Safe account,V4TransferGatedSafeLocal control,address oldOwner,address next) private {
        uint256 oldEpoch=control.epoch();
        nominate(account,control,oldOwner,next);
        bytes memory data=rotationData(account,control,oldOwner,next);
        bytes memory sigs=recoverySignatures(account,address(account),data,surviving(),3);
        vm.expectRevert();account.execTransaction(address(account),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        vm.warp(block.timestamp+2 days);
        submit(account,address(account),data,recoverySignatures(account,address(account),data,surviving(),3));
        require(control.epoch()==oldEpoch+1&&!account.isOwner(oldOwner)&&account.isOwner(next));
        control.validateConfig();
    }
    function testRecoveryTwoUnavailableOwnersWithSurvivingQuorum() public {
        bootstrap();
        Safe account=Safe(payable(factory.wallet()));
        V4TransferGatedSafeLocal control=V4TransferGatedSafeLocal(factory.guard());
        address newA=vm.addr(0x89012);address newB=vm.addr(0x90123);
        replaceLost(account,control,intended[3],newA);
        replaceLost(account,control,intended[4],newB);
        require(account.nonce()==4&&control.epoch()==3&&account.getThreshold()==3);
        require(address(control.token())==address(0));
        // A former owner cannot authorize even a fresh nonce after removal.
        bytes memory data=abi.encodeCall(control.invalidateAuthorization,(control.epoch(),account.nonce()));
        uint256[3] memory removed=[keys[0],keys[1],keys[3]];
        bytes memory bad=recoverySignatures(account,address(control),data,removed,3);
        vm.expectRevert();account.execTransaction(address(control),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),bad);
        uint256[3] memory refreshed=[keys[0],uint256(0x89012),uint256(0x90123)];
        submit(account,address(control),data,recoverySignatures(account,address(control),data,refreshed,3));
        require(account.nonce()==5&&control.epoch()==3);
    }
    function testRecoveryBelowQuorumCannotRotateOrInvalidate() public {
        bootstrap();
        Safe account=Safe(payable(factory.wallet()));
        V4TransferGatedSafeLocal control=V4TransferGatedSafeLocal(factory.guard());
        bytes memory data=abi.encodeCall(control.scheduleRotation,(control.epoch(),replacement(account,intended[3]),
            intended[3],vm.addr(0x89012),START,START+1 hours));
        bytes memory sigs=recoverySignatures(account,address(control),data,surviving(),2);
        vm.expectRevert();account.execTransaction(address(control),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        data=abi.encodeCall(control.invalidateAuthorization,(control.epoch(),account.nonce()));
        sigs=recoverySignatures(account,address(control),data,surviving(),2);
        vm.expectRevert();account.execTransaction(address(control),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        (bytes32 pending,,,,)=control.pending();
        require(pending==0&&control.epoch()==1&&account.nonce()==0&&account.getThreshold()==3);
    }
    function testRecoveryExpiredRotationRequiresFreshNomination() public {
        bootstrap();
        Safe account=Safe(payable(factory.wallet()));
        V4TransferGatedSafeLocal control=V4TransferGatedSafeLocal(factory.guard());
        address next=vm.addr(0x89012);
        nominate(account,control,intended[3],next);
        bytes memory old=rotationData(account,control,intended[3],next);
        vm.warp(START+9 days);
        bytes memory sigs=recoverySignatures(account,address(account),old,surviving(),3);
        vm.expectRevert();account.execTransaction(address(account),0,old,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        require(control.epoch()==1&&account.nonce()==1);
        nominate(account,control,intended[3],next);
        vm.warp(block.timestamp+2 days);
        sigs=recoverySignatures(account,address(account),old,surviving(),3);
        vm.expectRevert();account.execTransaction(address(account),0,old,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        bytes memory fresh=rotationData(account,control,intended[3],next);
        submit(account,address(account),fresh,recoverySignatures(account,address(account),fresh,surviving(),3));
        require(control.epoch()==2&&account.nonce()==3&&account.isOwner(next));
    }
    V4ReplacementConsentLocal consent;
    Safe recoveryWallet;
    V4TransferGatedSafeLocal recoveryGuard;
    function consentFixture() private {
        bootstrap();
        recoveryWallet=Safe(payable(factory.wallet()));
        recoveryGuard=V4TransferGatedSafeLocal(factory.guard());
        consent=new V4ReplacementConsentLocal();
        nominate(recoveryWallet,recoveryGuard,intended[3],vm.addr(0x89012));
    }
    function consentTerms() private view returns(V4ReplacementConsentLocal.Terms memory x){
        x.guard=address(recoveryGuard);x.guardHash=x.guard.codehash;
        x.wallet=address(recoveryWallet);x.epoch=recoveryGuard.epoch();
        x.serial=recoveryGuard.rotationSerial();x.nonce=recoveryWallet.nonce();
        x.previous=replacement(recoveryWallet,intended[3]);x.oldOwner=intended[3];
        (, ,x.replacement,,)=recoveryGuard.pending();
        x.from=block.timestamp;x.until=block.timestamp+1 hours;
    }
    function consentSig(V4ReplacementConsentLocal a,V4ReplacementConsentLocal.Terms memory x,uint256 key) private returns(bytes memory){
        (uint8 v,bytes32 r,bytes32 s)=vm.sign(key,a.digest(x));return abi.encodePacked(r,s,v);
    }
    function testReplacementConsentExactReadyNominationAndExecution() public {
        consentFixture();vm.warp(START+2 days);
        V4ReplacementConsentLocal.Terms memory x=consentTerms();
        bytes memory sig=consentSig(consent,x,0x89012);
        require(consent.inspect(x,sig)==consent.digest(x));
        require(recoveryWallet.nonce()==1&&recoveryGuard.epoch()==1);
        bytes memory data=rotationData(recoveryWallet,recoveryGuard,x.oldOwner,x.replacement);
        submit(recoveryWallet,address(recoveryWallet),data,recoverySignatures(recoveryWallet,address(recoveryWallet),data,surviving(),3));
        require(recoveryWallet.isOwner(x.replacement)&&recoveryGuard.epoch()==2);
        vm.expectRevert();consent.inspect(x,sig);
    }
    function testReplacementConsentRejectsWrongKeyAndVerifierReplay() public {
        consentFixture();vm.warp(START+2 days);
        V4ReplacementConsentLocal.Terms memory x=consentTerms();
        bytes memory bad=consentSig(consent,x,keys[0]);
        vm.expectRevert();consent.inspect(x,bad);
        vm.expectRevert();consent.inspect(x,hex"");
        bytes memory good=consentSig(consent,x,0x89012);
        V4ReplacementConsentLocal other=new V4ReplacementConsentLocal();
        vm.expectRevert();other.inspect(x,good);
        require(consent.inspect(x,good)!=0);
    }
    function testReplacementConsentRejectsPrematureExpiredAndAlteredTerms() public {
        consentFixture();
        V4ReplacementConsentLocal.Terms memory x=consentTerms();
        bytes memory sig=consentSig(consent,x,0x89012);
        vm.expectRevert();consent.inspect(x,sig);
        vm.warp(START+2 days);
        x=consentTerms();sig=consentSig(consent,x,0x89012);
        x.serial+=1;bytes memory bad=consentSig(consent,x,0x89012);
        vm.expectRevert();consent.inspect(x,bad);
        x=consentTerms();x.previous=address(1);bad=consentSig(consent,x,0x89012);
        vm.expectRevert();consent.inspect(x,bad);
        x=consentTerms();x.guardHash=bytes32(uint256(1));bad=consentSig(consent,x,0x89012);
        vm.expectRevert();consent.inspect(x,bad);
        x=consentTerms();vm.warp(x.until);
        vm.expectRevert();consent.inspect(x,sig);
    }
    function testReplacementConsentRejectsStaleNonceAndCodeMutation() public {
        consentFixture();vm.warp(START+2 days);
        V4ReplacementConsentLocal.Terms memory x=consentTerms();
        bytes memory sig=consentSig(consent,x,0x89012);
        vm.etch(x.replacement,hex"60006000f3");vm.expectRevert();consent.inspect(x,sig);
        vm.etch(x.replacement,hex"");
        bytes memory data=abi.encodeCall(recoveryGuard.invalidateAuthorization,(recoveryGuard.epoch(),recoveryWallet.nonce()));
        submit(recoveryWallet,address(recoveryGuard),data,recoverySignatures(recoveryWallet,address(recoveryGuard),data,surviving(),3));
        vm.expectRevert();consent.inspect(x,sig);
        x=consentTerms();sig=consentSig(consent,x,0x89012);
        require(consent.inspect(x,sig)!=0);
        vm.chainId(8453);vm.expectRevert();consent.inspect(x,sig);
        vm.chainId(31337);require(consent.inspect(x,sig)!=0);
    }

    // ABI characterization only: the unguarded Safe is a local test fixture,
    // never a candidate custody architecture. The suffix has no authority.
    function testReplacementConsentExtendedSwapAbiOnPinnedSafe() public {
        Safe account=Safe(payable(address(new SafeProxy(address(singleton)))));
        address[] memory owners=new address[](5);
        for(uint256 i;i<5;++i)owners[i]=intended[i];
        account.setup(owners,3,address(0),hex"",address(0),address(0),0,payable(address(0)));
        address next=vm.addr(0x89012);
        bytes memory prefix=abi.encodePacked(abi.encodeCall(account.swapOwner,
            (replacement(account,intended[3]),intended[3],next)),uint256(1));
        // Synthetic 129-byte suffix: two uint256 timestamps and 65 signature bytes.
        // Not verified consent, only a test of ABI dispatch and signed calldata.
        bytes memory data=abi.encodePacked(prefix,START,START+1 hours,new bytes(65));
        require(prefix.length==132&&data.length==261);
        bytes memory sigs=recoverySignatures(account,address(account),data,surviving(),3);
        bytes memory changed=abi.encodePacked(prefix,START,START+2 hours,new bytes(65));
        vm.expectRevert();account.execTransaction(address(account),0,changed,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
        require(account.nonce()==0&&account.isOwner(intended[3])&&!account.isOwner(next));
        submit(account,address(account),data,sigs);
        require(account.nonce()==1&&account.getThreshold()==3&&account.getOwners().length==5);
        require(!account.isOwner(intended[3])&&account.isOwner(next));
    }
    function testReplacementConsentExtendedSwapDeniedByCanonicalGuard() public {
        consentFixture();vm.warp(START+2 days);
        V4ReplacementConsentLocal.Terms memory x=consentTerms();
        bytes memory sig=consentSig(consent,x,0x89012);
        require(consent.inspect(x,sig)!=0);
        bytes memory canonical=rotationData(recoveryWallet,recoveryGuard,x.oldOwner,x.replacement);
        bytes memory extended=abi.encodePacked(canonical,x.from,x.until,sig);
        require(canonical.length==132&&extended.length==261);
        bytes memory quorum=recoverySignatures(recoveryWallet,address(recoveryWallet),extended,surviving(),3);
        vm.expectRevert();recoveryWallet.execTransaction(address(recoveryWallet),0,extended,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),quorum);
        require(recoveryWallet.nonce()==1&&recoveryGuard.epoch()==1&&!recoveryGuard.transactionActive());
        require(recoveryWallet.isOwner(x.oldOwner)&&!recoveryWallet.isOwner(x.replacement));
        require(consent.inspect(x,sig)!=0);
        submit(recoveryWallet,address(recoveryWallet),canonical,recoverySignatures(recoveryWallet,address(recoveryWallet),canonical,surviving(),3));
        require(recoveryWallet.nonce()==2&&recoveryGuard.epoch()==2&&recoveryWallet.isOwner(x.replacement));
    }
}
