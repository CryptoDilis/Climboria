// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {SafeProxy} from "safe-contracts/proxies/SafeProxy.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4LegacyActivationSafeLocal} from "../src/V4LegacyActivationSafeLocal.sol";
import {V4LegacyGovernedReserveLocal,V4LegacyGovernedGenesisLocal} from "../src/V4LegacyGovernedReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
interface VmGoverned {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function prank(address) external;
    function expectRevert() external;
    function etch(address,bytes calldata) external;
    function computeCreateAddress(address,uint256) external pure returns(address);
    function getNonce(address) external view returns(uint64);
}
contract V4LegacyActivationSafeLocalTest {
    VmGoverned constant vm=VmGoverned(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 constant START=100 days;
    address constant MARKETING=address(0x20001);
    address constant A=address(0x20002);
    address constant B=address(0x20003);
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    Safe wallet;V4LegacyActivationSafeLocal guard;V4LegacyGovernedGenesisLocal token;V4LegacyGovernedReserveLocal reserve;
    V4LegacyGovernedReserveLocal.Terms terms;
    V4LegacyClaimLocal.Claim a;V4LegacyClaimLocal.Claim b;
    bytes32[] pa;bytes32[] pb;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[i],keys[j])=(keys[j],keys[i]);
        Safe singleton=new Safe();wallet=Safe(payable(address(new SafeProxy(address(singleton)))));
        guard=new V4LegacyActivationSafeLocal(wallet,address(singleton));
        address[] memory owners=new address[](5);
        for(uint256 i;i<3;++i)owners[i]=vm.addr(keys[i]);owners[3]=address(0x104);owners[4]=address(0x105);
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        wallet.setup(owners,3,address(bootstrap),abi.encodeCall(bootstrap.install,(address(guard))),address(0),address(0),0,payable(address(0)));
        construct();
    }
    function construct() private {
        address asset=vm.computeCreateAddress(address(guard),vm.getNonce(address(guard)));
        address r=vm.computeCreateAddress(asset,11);
        a=V4LegacyClaimLocal.Claim(bytes32(uint256(1)),99,A,60);
        b=V4LegacyClaimLocal.Claim(bytes32(uint256(2)),100,B,40);
        bytes32 la=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,asset,bytes32(uint256(7)),uint64(100),a))));
        bytes32 lb=keccak256(abi.encodePacked(keccak256(abi.encode(uint256(31337),r,asset,bytes32(uint256(7)),uint64(100),b))));
        terms=V4LegacyGovernedReserveLocal.Terms(la<lb?keccak256(abi.encodePacked(la,lb)):keccak256(abi.encodePacked(lb,la)),
            bytes32(uint256(7)),bytes32(uint256(8)),100,START+10 days,START+20 days,100);
        bytes32 commit=keccak256(abi.encode("CLIMB_V4_SYNTHETIC_GOVERNED_RESERVE_V1",uint256(31337),r,asset,terms));
        bytes memory data=abi.encodeCall(guard.createGenesis,(MARKETING,commit,asset,START,START+1 hours));
        reject(address(guard),data,2);quorum(data);
        token=guard.token();reserve=guard.reserve();
        require(address(token)==asset&&address(reserve)==r);
        pa.push(lb);pb.push(la);
    }
    function sigs(address to,bytes memory data,uint256 n) private returns(bytes memory out){
        bytes32 h=wallet.getTransactionHash(to,0,data,Enum.Operation.Call,0,0,0,address(0),address(0),wallet.nonce());
        for(uint256 i;i<n;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);out=abi.encodePacked(out,r,s,v);}
    }
    function exec(address to,bytes memory data,bytes memory signatures) private returns(bool){
        return wallet.execTransaction(to,0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),signatures);
    }
    function quorum(bytes memory data) private {require(exec(address(guard),data,sigs(address(guard),data,3)));}
    function reject(address to,bytes memory data,uint256 n) private {bytes memory signatures=sigs(to,data,n);vm.expectRevert();exec(to,data,signatures);}
    function scheduleData() private view returns(bytes memory){return abi.encodeCall(guard.scheduleLegacy,(terms,guard.epoch(),block.timestamp,block.timestamp+1 hours));}
    function activateData() private view returns(bytes memory){return abi.encodeCall(guard.activateLegacy,(terms,guard.epoch(),block.timestamp,block.timestamp+1 hours));}
    function testGovernedTwoQuorumsDelayAndExactPayout() public {
        reject(address(guard),activateData(),3);reject(address(guard),scheduleData(),2);
        quorum(scheduleData());reject(address(guard),activateData(),3);
        vm.warp(START+2 days-1);reject(address(guard),activateData(),3);
        vm.warp(START+2 days);reject(address(guard),activateData(),2);quorum(activateData());
        require(reserve.active()&&guard.state()==3);reject(address(guard),activateData(),3);
        vm.expectRevert();reserve.claim(a,pa);vm.warp(START+10 days);
        reserve.claim(a,pa);vm.expectRevert();reserve.claim(a,pa);reserve.claim(b,pb);
        require(reserve.paid()==100&&token.balanceOf(A)==60&&token.balanceOf(B)==40&&token.balanceOf(address(reserve))==8888888880000-100);
        require(token.totalSupply()==888888888000000);
    }
    function testGovernedNoIndependentEoaOrDirectSafeActivation() public {
        vm.prank(A);vm.expectRevert();reserve.activate(terms);
        reject(address(reserve),abi.encodeCall(reserve.activate,(terms)),3);
        (bool ok,)=address(reserve).call(abi.encodeWithSignature("approve((bytes32,bytes32,bytes32,uint64,uint256,uint256,uint256))",terms));
        require(!ok&&!reserve.active());
        quorum(scheduleData());vm.warp(START+2 days);
        vm.expectRevert();reserve.activate(terms);
        reject(address(reserve),abi.encodeCall(reserve.activate,(terms)),3);
        require(!reserve.active());quorum(activateData());
    }
    function testGovernedWrongTermsAndTerminalCancellation() public {
        V4LegacyGovernedReserveLocal.Terms memory changed=terms;changed.sealId=bytes32(uint256(99));
        reject(address(guard),abi.encodeCall(guard.scheduleLegacy,(changed,1,START,START+1 hours)),3);
        quorum(scheduleData());vm.warp(START+2 days);
        reject(address(guard),abi.encodeCall(guard.activateLegacy,(changed,1,block.timestamp,block.timestamp+1 hours)),3);
        quorum(abi.encodeCall(guard.cancelLegacy,(1,block.timestamp,block.timestamp+1 hours)));
        reject(address(guard),activateData(),3);reject(address(guard),scheduleData(),3);
        require(guard.state()==2&&!reserve.active());
    }
    function testGovernedCodeMutationAndDonationCannotIncreaseCap() public {
        quorum(scheduleData());vm.prank(MARKETING);token.transfer(address(reserve),100);
        vm.warp(START+2 days);bytes memory code=address(reserve).code;
        vm.etch(address(reserve),hex"60006000f3");reject(address(guard),activateData(),3);
        vm.etch(address(reserve),code);quorum(activateData());
        vm.warp(START+10 days);reserve.claim(a,pa);reserve.claim(b,pb);
        require(reserve.paid()==100&&token.balanceOf(address(reserve))==8888888880000);
    }
    function testGovernedRotationInvalidatesOldSchedule() public {
        quorum(scheduleData());address[] memory owners=wallet.getOwners();address replacement=address(0x20007);
        quorum(abi.encodeWithSignature("scheduleRotation(uint256,address,address,address,uint256,uint256)",1,owners[3],owners[4],replacement,START,START+1 hours));
        bytes memory swap=abi.encodePacked(abi.encodeWithSignature("swapOwner(address,address,address)",owners[3],owners[4],replacement),uint256(1));
        vm.warp(START+2 days);require(exec(address(wallet),swap,sigs(address(wallet),swap,3)));
        require(guard.epoch()==2);reject(address(guard),activateData(),3);
        quorum(scheduleData());vm.warp(START+4 days);quorum(activateData());
        require(reserve.active());
    }
    function testGovernedExpiryAndNoSecondGenesis() public {
        quorum(scheduleData());vm.warp(START+9 days);
        reject(address(guard),activateData(),3);reject(address(guard),scheduleData(),3);
        reject(address(guard),abi.encodeCall(guard.createGenesis,(MARKETING,bytes32(uint256(1)),address(token),block.timestamp,block.timestamp+1 hours)),3);
        require(!reserve.active()&&token.balanceOf(address(reserve))==8888888880000);
    }
}
