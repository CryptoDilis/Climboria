// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IModularFactoryLocal,IModularIdentity} from "../src/V4ModularFactoriesLocal.sol";
import {V4TransferGatedModularGenesisLocal} from "../src/V4TransferGatedModularGenesisLocal.sol";
import {V4GovernancePaymentLocal} from "../src/V4GovernancePaymentLocal.sol";
import {V4BurnAwareLegacyReserveLocal} from "../src/V4BurnAwareLegacyReserveLocal.sol";

interface IV4CombinedStageReadOnly {
    function expectedPlan() external view returns(bytes32);
    function expectedToken() external view returns(address);
    function token() external view returns(address);
    function tokenHash() external view returns(bytes32);
    function genesisManifest() external view returns(bytes32);
    function record() external view returns(bytes32);
    function controller() external view returns(address);
    function controllerHash() external view returns(bytes32);
    function reserveAddress(uint256) external view returns(address);
    function reserveHash(uint256) external view returns(bytes32);
    function validate(address,bytes32,bytes32) external view;
}

/// @notice Frozen synthetic-instance inspection only. No binding, enable, custody or release authority.
/// @dev Intended for eth_call of constructor; exact local identities from CI 47653852558.
/// A different controller/address/compiler requires separate evidence and review, not a pin override.
contract V4CombinedReadOnlyAdmissionProbe {
    error Denied();
    bytes32 public constant STAGE_HASH=0x7e93b1e9ff2224a09db92220d2c8845325d5863a590c8403eea0b47db9fd2e6e;
    bytes32 public constant TOKEN_HASH=0x2a49d2878eddbc4d35fc2da4e5e35d7192d9aac0787f870e61ba73a9d3aa149f;
    bytes32 public constant MANIFEST=0x86f3b40dd322f45da47262017d160bbea53b9534150bf27ae271d951af347eec;
    bytes32 public constant RECORD=0xd35750b8e49826280feca8bad5f72e55fee9482fde000c8ea97178276ddb7eab;
    function factoryPin(uint256 i) public pure returns(bytes32){
        if(i==0)return 0x5ce4dc99eaa35598efccc0813ffb533726ff69c3d65ba84bd2ef58cd3fe1715b;
        if(i==1)return 0xe217153b906d5928c43a30344d2aaae353a8ac6f2ae64e8623fe2bf2a32eb1ad;
        if(i==2)return 0x2731239d6b6ed3c0d62c4ea1ae973873f51309a3f35def704e5cc8976f4220e0;
        if(i==3)return 0xebc05f33ce2b7f2ab9ef07242ccf34263b0555dfa41900c0ae7091030b7ca76f;
        revert Denied();
    }
    function allocation(uint256 i) public pure returns(uint256){
        uint256[11] memory a=[uint256(106666666560000),71111111040000,53333333280000,35555555520000,
        177777777600000,159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000];
        return a[i];
    }
    constructor(address stage,bytes32 plan,IModularFactoryLocal.Config memory c){
        if(block.chainid!=31337||stage.codehash!=STAGE_HASH||plan==0)revert Denied();
        IV4CombinedStageReadOnly s=IV4CombinedStageReadOnly(stage);
        address asset=s.token();
        if(asset.codehash!=TOKEN_HASH||s.tokenHash()!=TOKEN_HASH||s.expectedToken()!=asset||
           s.expectedPlan()!=plan||s.genesisManifest()!=MANIFEST||s.record()!=RECORD||
           s.controller()!=c.controller||s.controllerHash()!=c.controller.codehash)revert Denied();
        V4TransferGatedModularGenesisLocal t=V4TransferGatedModularGenesisLocal(asset);
        _asset(t,c,stage);
        _provenance(s,t,c,stage,plan);
        s.validate(asset,plan,RECORD);
    }
    function _asset(V4TransferGatedModularGenesisLocal t,IModularFactoryLocal.Config memory c,address stage) private view {
        if(t.controller()!=c.controller||t.controllerHash()!=c.controller.codehash||
           t.marketing()!=c.marketing||t.initialSupply()!=888888888000000||t.totalSupply()!=t.initialSupply()||
           t.totalBurned()!=0||t.burnEnabled()||t.decimals()!=6||t.manifest()!=MANIFEST||
           t.balanceOf(c.marketing)!=3111111108000||t.balanceOf(stage)!=0||t.balanceOf(address(t))!=0)revert Denied();
    }
    function _provenance(IV4CombinedStageReadOnly s,V4TransferGatedModularGenesisLocal t,
        IModularFactoryLocal.Config memory c,address stage,bytes32 plan) private view {
        address[4] memory modules;bytes32[4] memory hashes;
        for(uint256 i;i<4;++i){
            modules[i]=t.factories(i);hashes[i]=factoryPin(i);
            if(modules[i].codehash!=hashes[i]||t.factoryHashes(i)!=hashes[i]||t.compiledFactoryHash(i)!=hashes[i])revert Denied();
            for(uint256 j;j<i;++j)if(modules[i]==modules[j])revert Denied();
        }
        if(keccak256(abi.encode("CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_PLAN_V1",block.chainid,stage,
           address(t),c,c.controller.codehash,modules,hashes))!=plan)revert Denied();
        bytes32 m=keccak256(abi.encode("CLIMB_V4_COMBINED_GOVERNANCE_GENESIS_EXPERIMENT_V1",block.chainid,address(t),c,modules,hashes));
        bytes32 r=keccak256(abi.encode("CLIMB_V4_LOCAL_COMBINED_GOVERNANCE_EXPERIMENT_RECORD_V1",block.chainid,stage,
            plan,address(t),TOKEN_HASH,MANIFEST,c.controller,c.controller.codehash));
        for(uint256 i;i<11;++i){
            (address a,bytes32 h,uint256 amount)=_reserve(s,t,c,i);
            m=keccak256(abi.encode(m,i,a,h,amount));r=keccak256(abi.encode(r,i,a,h,amount));
        }
        if(m!=MANIFEST||r!=RECORD)revert Denied();
    }
    function _reserve(IV4CombinedStageReadOnly s,V4TransferGatedModularGenesisLocal t,
        IModularFactoryLocal.Config memory c,uint256 i) private view returns(address a,bytes32 h,uint256 amount){
        a=t.reserves(i);h=a.codehash;amount=allocation(i);
        if(a.code.length==0||a!=s.reserveAddress(i)||h!=s.reserveHash(i)||t.reserveAmount(i)!=amount||
           t.balanceOf(a)!=amount||IModularIdentity(a).token()!=address(t))revert Denied();
        for(uint256 j;j<i;++j)if(a==t.reserves(j))revert Denied();
        uint256 role=(i==1||i==2||i==5||i==6||i==8)?IModularIdentity(a).pool():IModularIdentity(a).reserveId();
        if(role!=i)revert Denied();
        if(i==5||i==6){
            V4GovernancePaymentLocal v=V4GovernancePaymentLocal(a);
            if(address(v.control())!=c.controller||v.controlHash()!=c.controller.codehash||
               address(v.registry())!=address(0)||address(v.milestone())!=address(0)||address(v.dao())!=address(0))revert Denied();
        }
        if(i==10){
            V4BurnAwareLegacyReserveLocal l=V4BurnAwareLegacyReserveLocal(a);
            if(l.controller()!=c.controller||l.controllerHash()!=c.controller.codehash||l.commitment()!=c.legacyCommitment||
               l.active()||l.paid()!=0)revert Denied();
        }
    }
}
