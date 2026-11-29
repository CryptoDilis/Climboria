// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {Safe} from "safe-contracts/Safe.sol";
import {V4LocalEpochGuard} from "./V4LocalEpochGuard.sol";
import {V4LegacyGovernedReserveLocal,V4LegacyGovernedGenesisLocal} from "./V4LegacyGovernedReserveLocal.sol";

/// @notice Separate local activation-only Safe experiment; no sibling vault authority.
/// @dev Two separate 3-of-5 signed transactions, delay, epoch binding and terminal cancellation.
/// The seal is opaque; this is not historical eligibility or independent witness verification.
contract V4LegacyActivationSafeLocal is V4LocalEpochGuard {
    V4LegacyGovernedGenesisLocal public token;
    V4LegacyGovernedReserveLocal public reserve;
    bytes32 public tokenHash;
    bytes32 public reserveHash;
    address public marketing;
    uint256 public scheduledEpoch;
    uint256 public readyAt;
    uint256 public expiresAt;
    uint8 public state;
    event LegacyScheduled(bytes32 indexed commitment,uint256 epoch,uint256 readyAt,uint256 expiresAt);
    event LegacyCancelled(bytes32 indexed commitment);
    event LegacyActivated(bytes32 indexed commitment);
    constructor(Safe w,address implementation) V4LocalEpochGuard(w,implementation){}
    function _signed(uint256 from,uint256 until) private view {
        validateConfig();_authorizationWindow(from,until);
        if(!transactionActive)revert Forbidden();
    }
    function _pins() private view {
        if(address(token)==address(0)||address(token).codehash!=tokenHash||address(reserve).codehash!=reserveHash||
           token.reserves(10)!=address(reserve)||address(reserve.token())!=address(token)||
           reserve.controller()!=address(this)||reserve.controllerHash()!=address(this).codehash)revert InvalidConfig();
    }
    function createGenesis(address m,bytes32 commitment,address expectedToken,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);
        if(address(token)!=address(0)||pending.digest!=0||wallet.isOwner(m))revert Forbidden();
        V4LegacyGovernedGenesisLocal t=new V4LegacyGovernedGenesisLocal(m,commitment);
        if(address(t)!=expectedToken||t.totalSupply()!=888888888000000||t.balanceOf(m)!=3111111108000)revert InvalidConfig();
        token=t;tokenHash=address(t).codehash;marketing=m;
        reserve=V4LegacyGovernedReserveLocal(t.reserves(10));reserveHash=address(reserve).codehash;
        _pins();
    }
    function scheduleLegacy(V4LegacyGovernedReserveLocal.Terms calldata t,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_pins();reserve.checkTerms(t);
        if(expected!=epoch||state>=2||(state==1&&scheduledEpoch==epoch&&block.timestamp<expiresAt)||
           t.opensAt<=block.timestamp+DELAY||pending.digest!=0)revert Forbidden();
        scheduledEpoch=epoch;readyAt=block.timestamp+DELAY;expiresAt=readyAt+WINDOW;
        state=1;emit LegacyScheduled(reserve.commitment(),epoch,readyAt,expiresAt);
    }
    function cancelLegacy(uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_pins();
        if(expected!=epoch||state!=1)revert Forbidden();
        state=2;emit LegacyCancelled(reserve.commitment());
    }
    function activateLegacy(V4LegacyGovernedReserveLocal.Terms calldata t,uint256 expected,uint256 from,uint256 until) external onlyWallet {
        _signed(from,until);_pins();
        if(state!=1||expected!=epoch||scheduledEpoch!=epoch||block.timestamp<readyAt||
           block.timestamp>=expiresAt||pending.digest!=0)revert Forbidden();
        state=3;reserve.activate(t);emit LegacyActivated(reserve.commitment());
    }
    function _rotationOwnerAllowed(address a) internal view override returns(bool){return a!=marketing;}
    function _policyCallAllowed(bytes4 selector,uint256 len) internal view override returns(bool){
        if(address(token)==address(0))return selector==this.createGenesis.selector&&len==164;
        return ((selector==this.scheduleLegacy.selector||selector==this.activateLegacy.selector)&&len==324)||
            (selector==this.cancelLegacy.selector&&len==100);
    }
}
