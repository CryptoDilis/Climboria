// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "openzeppelin-contracts/contracts/token/ERC20/utils/SafeERC20.sol";

interface IV4VestingControl {
    function vestingReleaseAllowed(address recipient) external view returns(bool);
}
/// @notice Local-only integrated fixed-beneficiary vesting; no generic withdrawal or revocation.
/// @dev Test interpretation: zero at month 12, linear seconds over next 36 x 30 days.
contract V4BoundVestingLocal {
    using SafeERC20 for IERC20;
    error Denied();
    IERC20 public immutable token;
    IV4VestingControl public immutable control;
    bytes32 public immutable controlHash;
    address public immutable beneficiary;
    uint256 public immutable reserveId;
    uint256 public immutable start;
    uint256 public immutable allocation;
    uint256 public released;
    event Released(address indexed beneficiary,uint256 amount,uint256 cumulative);
    constructor(IV4VestingControl c,address b,uint256 id){
        if(block.chainid!=31337||address(c).code.length==0||uint160(b)<=0xffff||b.code.length!=0||
           b==msg.sender||b==address(c)||(id!=7&&id!=9)||block.timestamp==0)revert Denied();
        token=IERC20(msg.sender);control=c;controlHash=address(c).codehash;
        beneficiary=b;reserveId=id;start=block.timestamp;
        allocation=id==7?88888888800000:17777777760000;
    }
    function vestedAt(uint256 t) public view returns(uint256){
        if(t<=start+360 days)return 0;
        uint256 elapsed=t-start-360 days;
        return elapsed>=1080 days?allocation:allocation*elapsed/1080 days;
    }
    function releasable() public view returns(uint256){
        uint256 v=vestedAt(block.timestamp);return v>released?v-released:0;
    }
    function release() external {
        if(block.chainid!=31337||address(control).codehash!=controlHash||
           !control.vestingReleaseAllowed(beneficiary))revert Denied();
        uint256 amount=releasable();if(amount==0)revert Denied();
        released+=amount;
        uint256 a=token.balanceOf(address(this));uint256 b=token.balanceOf(beneficiary);
        token.safeTransfer(beneficiary,amount);
        if(token.balanceOf(address(this))!=a-amount||token.balanceOf(beneficiary)!=b+amount)revert Denied();
        emit Released(beneficiary,amount,released);
    }
}
