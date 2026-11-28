// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {Enum} from "safe-contracts/common/Enum.sol";
import {V4LocalGuardBootstrap} from "../src/V4LocalEpochGuard.sol";
import {V4DistributionGenesisDeployer,V4DistributionGenesisLocal} from "../src/V4DistributionGenesisLocal.sol";
import {V4DistributionGuardLocal} from "../src/V4DistributionGuardLocal.sol";
import {V4StagedFactoryLocal} from "../src/V4StagedFactoryLocal.sol";
interface VmStaged {
    function chainId(uint256) external;
    function warp(uint256) external;
    function addr(uint256) external returns(address);
    function sign(uint256,bytes32) external returns(uint8,bytes32,bytes32);
    function expectRevert() external;
    function etch(address,bytes calldata) external;
}
contract V4StagedFactoryLocalTest {
    VmStaged constant vm=VmStaged(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant MARKETING=address(0x100001);
    uint256 constant START=100 days;
    uint256[3] keys=[uint256(0x12345),uint256(0x23456),uint256(0x34567)];
    V4StagedFactoryLocal.Pins pins;
    V4StagedFactoryLocal factory;
    Safe private testWallet;
    V4DistributionGuardLocal private testGuard;
    function setUp() public {
        vm.chainId(31337);vm.warp(START);
        for(uint256 i;i<3;++i)for(uint256 j=i+1;j<3;++j)if(vm.addr(keys[i])>vm.addr(keys[j]))(keys[j],keys[i])=(keys[i],keys[j]);
        // Local references created from pinned source dependencies, not production attestation.
        Safe singleton=new Safe();
        V4LocalGuardBootstrap bootstrap=new V4LocalGuardBootstrap();
        V4DistributionGenesisDeployer helper=new V4DistributionGenesisDeployer();
        pins=V4StagedFactoryLocal.Pins(address(singleton),address(bootstrap),address(helper),address(singleton).codehash,
            keccak256(type(V4LocalGuardBootstrap).runtimeCode),keccak256(type(V4DistributionGenesisDeployer).runtimeCode));
        factory=new V4StagedFactoryLocal(pins);
    }
    function owners() private returns(address[] memory a){
        a=new address[](5);for(uint256 i;i<3;++i)a[i]=vm.addr(keys[i]);a[3]=address(0x104);a[4]=address(0x105);
    }
    function signatures(bytes memory data,uint256 count) private returns(bytes memory sigs){
        bytes32 h=testWallet.getTransactionHash(address(testGuard),0,data,Enum.Operation.Call,0,0,0,address(0),address(0),testWallet.nonce());
        for(uint256 i;i<count;++i){(uint8 v,bytes32 r,bytes32 s)=vm.sign(keys[i],h);sigs=abi.encodePacked(sigs,r,s,v);}
    }
    function execute(bytes memory data,bytes memory sigs) private returns(bool){
        return testWallet.execTransaction(address(testGuard),0,data,Enum.Operation.Call,0,0,0,address(0),payable(address(0)),sigs);
    }
    function testActualSafeQuorumAndSealedGenesis() public {
        (testWallet,testGuard)=factory.create(owners());
        Safe wallet=testWallet;V4DistributionGuardLocal guard=testGuard;guard.validateConfig();
        require(wallet.getThreshold()==3&&guard.deployerHash()==pins.helperHash);
        bytes memory data=abi.encodeCall(guard.issueLocal,(1,MARKETING,START,START+1 hours));
        bytes memory two=signatures(data,2);
        vm.expectRevert();execute(data,two);
        require(wallet.nonce()==0&&address(guard.token())==address(0));
        require(execute(data,signatures(data,3)));
        V4DistributionGenesisLocal token=guard.token();
        require(token.totalSupply()==888888888000000&&token.balanceOf(MARKETING)==3111111108000);
        for(uint256 i;i<11;++i){
            require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
            if(i!=1&&i!=2&&i!=8)require(address(guard.vaults(i))==address(0));
        }
        require(guard.registry().memberCount()==3);
    }
    function testRejectIncorrectExpectedHashes() public {
        V4StagedFactoryLocal.Pins memory p=pins;p.singletonHash=bytes32(uint256(1));
        vm.expectRevert();new V4StagedFactoryLocal(p);
        p=pins;p.bootstrapHash=bytes32(0);vm.expectRevert();new V4StagedFactoryLocal(p);
        p=pins;p.helperHash=bytes32(uint256(1));vm.expectRevert();new V4StagedFactoryLocal(p);
    }
    function testRejectAddressSubstitutionWithOriginalPins() public {
        V4StagedFactoryLocal.Pins memory p=pins;p.helper=p.bootstrap;
        vm.expectRevert();new V4StagedFactoryLocal(p);
        p=pins;p.helper=address(this);vm.expectRevert();new V4StagedFactoryLocal(p);
        p=pins;p.bootstrap=address(0x100010);vm.expectRevert();new V4StagedFactoryLocal(p);
    }
    function testAllStageRuntimeChangesFailClosed() public {
        address[] memory a=owners();
        address[3] memory stages=[pins.singleton,pins.bootstrap,pins.helper];
        for(uint256 i;i<3;++i){
            bytes memory original=stages[i].code;vm.etch(stages[i],hex"60006000f3");
            vm.expectRevert();factory.create(a);
            vm.etch(stages[i],original);factory.validatePins();
        }
        (,V4DistributionGuardLocal guard)=factory.create(a);guard.validateConfig();
    }
    function testManifestBindsStageAddressesAndHashes() public {
        bytes32 expected=keccak256(abi.encode(block.chainid,pins));
        require(factory.manifestDigest()==expected);
        V4StagedFactoryLocal.Pins memory p=pins;
        p.helper=address(new V4DistributionGenesisDeployer());
        V4StagedFactoryLocal other=new V4StagedFactoryLocal(p);
        require(other.manifestDigest()!=expected);
        // A same-code alternate address needs its own reviewed manifest; not automatically trusted.
    }
    function testInvalidOwnersAndPublicChains() public {
        address[] memory a=owners();a[4]=a[0];vm.expectRevert();factory.create(a);
        a=owners();a[4]=address(this);vm.expectRevert();factory.create(a);
        a=owners();a[4]=address(1);vm.expectRevert();factory.create(a);
        a=owners();vm.chainId(8453);vm.expectRevert();factory.create(a);
        vm.expectRevert();new V4StagedFactoryLocal(pins);
        vm.chainId(84532);vm.expectRevert();factory.create(a);
    }
}
