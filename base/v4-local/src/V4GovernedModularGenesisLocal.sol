// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {ERC20} from "openzeppelin-contracts/contracts/token/ERC20/ERC20.sol";
import {IModularIdentity,IModularFactoryLocal} from "./V4ModularFactoriesLocal.sol";
import {V4ModularGovernedLegacyFactoryLocal} from "./V4ModularGovernedLegacyFactoryLocal.sol";
import {V4LegacyGovernedReserveLocal} from "./V4LegacyGovernedReserveLocal.sol";

/// @notice Local governed modular construction candidate; not yet bound to modular Safe.
/// @dev Three unchanged literal pins and a constructor-computed exact governed factory hash.
/// No deployer-chosen trust root; independent external approval remains absent.
contract V4GovernedModularGenesisLocal is ERC20 {
    error Denied();
    address[11] public reserves;
    address[4] public factories;
    bytes32[4] public factoryHashes;
    bytes32 public manifest;
    address public immutable controller;
    address public immutable marketing;
    bytes32 public immutable governedFactoryHash;
    constructor(IModularFactoryLocal.Config memory c,address[4] memory modules,bytes32[4] memory hashes)
        ERC20("Governed modular CLIMB synthetic","GOVMODLOCAL"){
        if(block.chainid!=31337||c.controller.code.length==0||c.legacyCommitment==0||
           uint160(c.marketing)<=0xffff||c.marketing.code.length!=0||c.marketing==msg.sender||
           c.team==c.advisor||c.team==c.marketing||c.advisor==c.marketing)revert Denied();
        for(uint256 i;i<3;++i)if(c.signers[i]!=address(0))revert Denied();
        controller=c.controller;marketing=c.marketing;
        bytes32 governedHash=keccak256(type(V4ModularGovernedLegacyFactoryLocal).runtimeCode);
        governedFactoryHash=governedHash;
        for(uint256 i;i<4;++i){
            if(hashes[i]!=_expected(i,governedHash)||modules[i].code.length==0||modules[i].codehash!=hashes[i])revert Denied();
            for(uint256 j;j<i;++j)if(modules[j]==modules[i])revert Denied();
            factories[i]=modules[i];factoryHashes[i]=hashes[i];
        }
        bytes32 h=keccak256(abi.encode("CLIMB_V4_GOVERNED_MODULAR_GENESIS_LOCAL_V1",block.chainid,address(this),c,modules,hashes));
        for(uint256 i;i<11;++i){
            address r=_create(i,c,modules[_module(i)],hashes[_module(i)],governedHash);
            if(r==c.marketing||r==c.controller||r==c.team||r==c.advisor||r==address(this))revert Denied();
            for(uint256 j;j<i;++j)if(reserves[j]==r)revert Denied();
            reserves[i]=r;_mint(r,reserveAmount(i));
            h=keccak256(abi.encode(h,i,r,r.codehash,reserveAmount(i)));
        }
        V4LegacyGovernedReserveLocal legacy=V4LegacyGovernedReserveLocal(reserves[10]);
        if(legacy.controller()!=c.controller||legacy.controllerHash()!=c.controller.codehash||legacy.commitment()!=c.legacyCommitment||legacy.active())revert Denied();
        _mint(c.marketing,3111111108000);
        if(totalSupply()!=888888888000000)revert Denied();
        manifest=h;
    }
    function compiledFactoryHash(uint256 i) public view returns(bytes32){return _expected(i,governedFactoryHash);}
    function _expected(uint256 i,bytes32 governedHash) private pure returns(bytes32){
        if(i==0)return 0x5ce4dc99eaa35598efccc0813ffb533726ff69c3d65ba84bd2ef58cd3fe1715b;
        if(i==1)return 0xe217153b906d5928c43a30344d2aaae353a8ac6f2ae64e8623fe2bf2a32eb1ad;
        if(i==2)return 0xab0ca4dc0a836c3add84c0da378e76278b894a4a500e529d81db649a39fe0459;
        if(i==3)return governedHash;
        revert Denied();
    }
    function _module(uint256 i) private pure returns(uint256){
        return i==0?0:(i==1||i==2||i==7||i==8||i==9)?1:(i==5||i==6)?2:3;
    }
    function _create(uint256 i,IModularFactoryLocal.Config memory c,address module,bytes32 expected,bytes32 governedHash) private returns(address r){
        if(expected!=_expected(_module(i),governedHash)||module.codehash!=expected)revert Denied();
        (bool ok,bytes memory data)=module.delegatecall(abi.encodeCall(IModularFactoryLocal.create,(i,c)));
        if(!ok||data.length!=32)revert Denied();
        r=abi.decode(data,(address));
        if(r.code.length==0||IModularIdentity(r).token()!=address(this))revert Denied();
        uint256 id=(i==1||i==2||i==5||i==6||i==8)?IModularIdentity(r).pool():IModularIdentity(r).reserveId();
        if(id!=i)revert Denied();
    }
    function reserveAmount(uint256 i) public pure returns(uint256){
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
            177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    function decimals() public pure override returns(uint8){return 6;}
}
