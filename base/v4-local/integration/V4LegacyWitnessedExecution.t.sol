// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {V4LegacyClaimLocal} from "../src/V4LegacyClaimLocal.sol";

interface VmWitnessExecution {
    function chainId(uint256) external;
    function warp(uint256) external;
    function etch(address,bytes calldata) external;
    function setNonce(address,uint64) external;
    function computeCreateAddress(address,uint256) external pure returns(address);
    function envString(string calldata) external view returns(string memory);
    function parseJsonBytes32(string calldata,string calldata) external pure returns(bytes32);
    function parseJsonAddress(string calldata,string calldata) external pure returns(address);
    function parseJsonUint(string calldata,string calldata) external pure returns(uint256);
    function parseJsonBytes32Array(string calldata,string calldata) external pure returns(bytes32[] memory);
    function expectRevert() external;
    function prank(address) external;
}
contract WitnessAsset is ERC20 {
    constructor(uint256 amount) ERC20("Witness synthetic asset","LOCAL") {
        require(block.chainid==31337);_mint(msg.sender,amount);
    }
}
contract WitnessFactory {
    function token(uint256 amount) external returns(WitnessAsset t) {
        require(block.chainid==31337);
        t=new WitnessAsset(amount);
    }
    function claim(WitnessAsset t,bytes32 root,bytes32 manifest,uint64 cutoff,uint256 budget)
        external returns(V4LegacyClaimLocal c) {
        require(block.chainid==31337);
        c=new V4LegacyClaimLocal(t,root,manifest,cutoff,block.timestamp+1,block.timestamp+100,budget);
        require(t.transfer(address(c),budget));
    }
}
/// @dev Only selected from the Node integration test, never part of default suite.
contract V4LegacyWitnessedExecutionTest {
    VmWitnessExecution constant vm=VmWitnessExecution(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant FACTORY=address(0xf123);
    function claimRow(string memory j,string memory p) private pure returns(V4LegacyClaimLocal.Claim memory x,bytes32[] memory proof){
        x=V4LegacyClaimLocal.Claim(vm.parseJsonBytes32(j,string.concat(p,".sourceId")),
            uint64(vm.parseJsonUint(j,string.concat(p,".acquiredSlot"))),
            vm.parseJsonAddress(j,string.concat(p,".destination")),
            vm.parseJsonUint(j,string.concat(p,".amountRaw")));
        proof=vm.parseJsonBytes32Array(j,string.concat(p,".proof"));
    }
    function deploy(string memory j) private returns(WitnessAsset t,V4LegacyClaimLocal c){
        vm.chainId(31337);vm.warp(100 days);
        WitnessFactory template=new WitnessFactory();
        vm.etch(FACTORY,address(template).code);vm.setNonce(FACTORY,1);
        require(vm.computeCreateAddress(FACTORY,1)==vm.parseJsonAddress(j,".asset"));
        require(vm.computeCreateAddress(FACTORY,2)==vm.parseJsonAddress(j,".instance"));
        uint256 budget=vm.parseJsonUint(j,".budget");require(budget==100);
        t=WitnessFactory(FACTORY).token(budget);
        c=WitnessFactory(FACTORY).claim(t,vm.parseJsonBytes32(j,".root"),vm.parseJsonBytes32(j,".manifest"),
            uint64(vm.parseJsonUint(j,".cutoff")),budget);
        require(address(t)==vm.parseJsonAddress(j,".asset")&&address(c)==vm.parseJsonAddress(j,".instance"));
        require(c.budget()==budget&&t.balanceOf(address(c))==budget&&t.totalSupply()==budget);
    }
    function testWitnessedLocalExecution() public {
        string memory j=vm.envString("V4_WITNESSED_VECTOR");
        (WitnessAsset t,V4LegacyClaimLocal c)=deploy(j);
        (V4LegacyClaimLocal.Claim memory a,bytes32[] memory pa)=claimRow(j,".a");
        (V4LegacyClaimLocal.Claim memory b,bytes32[] memory pb)=claimRow(j,".b");
        require(a.sourceId!=b.sourceId&&a.destination!=b.destination&&a.amount+b.amount==100);
        vm.expectRevert();c.claim(a,pa);
        vm.warp(100 days+1);
        // Cannot alter signed destination or use the other proof.
        address original=a.destination;a.destination=b.destination;
        vm.expectRevert();c.claim(a,pa);a.destination=original;
        vm.expectRevert();c.claim(a,pb);
        require(c.paid()==0&&!c.consumed(a.sourceId)&&!c.consumed(b.sourceId));
        vm.prank(b.destination);c.claim(a,pa);
        vm.expectRevert();c.claim(a,pa);
        c.claim(b,pb);
        require(c.paid()==100&&c.consumed(a.sourceId)&&c.consumed(b.sourceId));
        require(t.balanceOf(a.destination)==a.amount&&t.balanceOf(b.destination)==b.amount);
        require(t.balanceOf(address(c))==0&&t.totalSupply()==100);
    }
}
