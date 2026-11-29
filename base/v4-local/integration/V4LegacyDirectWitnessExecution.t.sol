// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {V4LegacyDirectReserveLocal,V4LegacyGenesisCandidateLocal} from "../src/V4LegacyDirectReserveLocal.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";
import {VmWitnessExecution} from "./V4LegacyWitnessedExecution.t.sol";

contract DirectWitnessFactory {
    function genesis(address marketing,address[3] calldata signers,bytes32 commitment)
        external returns(V4LegacyGenesisCandidateLocal){
        require(block.chainid==31337);
        return new V4LegacyGenesisCandidateLocal(marketing,signers,commitment);
    }
}
contract V4LegacyDirectWitnessExecutionTest {
    VmWitnessExecution constant vm=VmWitnessExecution(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant FACTORY=address(0xf124);
    address constant MARKETING=address(0x30001);
    address constant S1=address(0x30002);
    address constant S2=address(0x30003);
    address constant S3=address(0x30004);
    uint256 constant START=100 days;
    uint256 constant CAP=8888888880000;
    V4LegacyGenesisCandidateLocal token;
    V4LegacyDirectReserveLocal reserve;
    function claimRow(string memory j,string memory p) private pure returns(V4LegacyClaimLocal.Claim memory x,bytes32[] memory proof){
        x=V4LegacyClaimLocal.Claim(vm.parseJsonBytes32(j,string.concat(p,".sourceId")),
            uint64(vm.parseJsonUint(j,string.concat(p,".acquiredSlot"))),
            vm.parseJsonAddress(j,string.concat(p,".destination")),
            vm.parseJsonUint(j,string.concat(p,".amountRaw")));
        proof=vm.parseJsonBytes32Array(j,string.concat(p,".proof"));
    }
    function deploy(string memory j) private returns(V4LegacyDirectReserveLocal.Terms memory t){
        vm.chainId(31337);vm.warp(START);
        DirectWitnessFactory template=new DirectWitnessFactory();
        vm.etch(FACTORY,address(template).code);vm.setNonce(FACTORY,1);
        address asset=vm.computeCreateAddress(FACTORY,1);
        address instance=vm.computeCreateAddress(asset,11);
        require(asset==vm.parseJsonAddress(j,".asset")&&instance==vm.parseJsonAddress(j,".instance"));
        t=V4LegacyDirectReserveLocal.Terms(vm.parseJsonBytes32(j,".root"),vm.parseJsonBytes32(j,".manifest"),
            vm.parseJsonBytes32(j,".sealId"),uint64(vm.parseJsonUint(j,".cutoff")),
            START+1,START+100,vm.parseJsonUint(j,".budget"));
        require(t.budget==100);
        bytes32 commitment=keccak256(abi.encode("CLIMB_V4_SYNTHETIC_DIRECT_RESERVE_V1",uint256(31337),instance,asset,t));
        address[3] memory signers=[S1,S2,S3];
        token=DirectWitnessFactory(FACTORY).genesis(MARKETING,signers,commitment);
        reserve=V4LegacyDirectReserveLocal(token.reserves(10));
        require(address(token)==asset&&address(reserve)==instance&&token.balanceOf(instance)==CAP);
    }
    function activate(V4LegacyDirectReserveLocal.Terms memory t) private {
        vm.prank(S1);reserve.approve(t);
        vm.prank(S2);reserve.approve(t);
        vm.expectRevert();reserve.activate(t);
        V4LegacyDirectReserveLocal.Terms memory changed=V4LegacyDirectReserveLocal.Terms(
            t.root,t.manifest,bytes32(uint256(t.sealId)^1),t.cutoff,t.opensAt,t.closesAt,t.budget);
        vm.prank(S3);vm.expectRevert();reserve.approve(changed);
        vm.prank(S3);reserve.approve(t);reserve.activate(t);
    }
    function testDirectWitnessExecution() public {
        string memory j=vm.envString("V4_DIRECT_WITNESSED_VECTOR");
        V4LegacyDirectReserveLocal.Terms memory t=deploy(j);
        (V4LegacyClaimLocal.Claim memory a,bytes32[] memory pa)=claimRow(j,".a");
        (V4LegacyClaimLocal.Claim memory b,bytes32[] memory pb)=claimRow(j,".b");
        require(a.amount+b.amount==100&&a.destination!=b.destination&&a.sourceId!=b.sourceId);
        vm.expectRevert();reserve.claim(a,pa);
        activate(t);vm.warp(START+1);
        vm.expectRevert();reserve.claim(a,pb);
        vm.prank(b.destination);reserve.claim(a,pa);
        vm.expectRevert();reserve.claim(a,pa);
        reserve.claim(b,pb);
        require(reserve.paid()==100&&reserve.consumed(a.sourceId)&&reserve.consumed(b.sourceId));
        require(token.balanceOf(a.destination)==a.amount&&token.balanceOf(b.destination)==b.amount);
        require(token.balanceOf(address(reserve))==CAP-100&&token.totalSupply()==888888888000000);
        for(uint256 i;i<10;++i)require(token.balanceOf(token.reserves(i))==token.reserveAmount(i));
        require(token.balanceOf(MARKETING)==3111111108000);
    }
}
