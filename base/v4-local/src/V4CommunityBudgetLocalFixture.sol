// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.19;

/// @notice Local accounting primitive only. Not staking, claims, custody, or a release vault.
/// @dev Conservative test assumptions: 48 fixed 30-day periods from TGE, equal pro-rata
/// installments with integer remainder distribution, unused credits expire, no future-reserve
/// release until governance is separately designed. Not approved final economic terms.
library V4CommunityBudget {
    error InvalidBudget();
    uint256 internal constant PERIOD=30 days;
    uint256 internal constant MONTHS=48;
    uint256 internal constant TOTAL=266666666400000;
    struct State {
        uint256 month;
        uint256[4] spent;
        uint256[4] monthlySpent;
    }
    function allocation(uint256 pool) internal pure returns(uint256) {
        if(pool==0)return 106666666560000;
        if(pool==1)return 71111111040000;
        if(pool==2)return 53333333280000;
        if(pool==3)return 35555555520000;
        revert InvalidBudget();
    }
    function scheduledCap(uint256 pool,uint256 month) internal pure returns(uint256){
        uint256 a=allocation(pool);
        if(month>=MONTHS)return 0;
        return a*(month+1)/MONTHS-a*month/MONTHS;
    }
    function advance(State memory s,uint256 month) internal pure returns(State memory){
        if(month<s.month)revert InvalidBudget();
        if(month>s.month){
            s.month=month;
            for(uint256 i;i<4;++i)s.monthlySpent[i]=0;
        }
        return s;
    }
    function available(State memory s,uint256 pool) internal pure returns(uint256){
        uint256 a=allocation(pool);
        // Future program funds stay sealed; staking is accounting-only in this model.
        if(pool==3||s.month>=MONTHS)return 0;
        uint256 monthLeft=scheduledCap(pool,s.month)-s.monthlySpent[pool];
        uint256 lifeLeft=a-s.spent[pool];
        return monthLeft<lifeLeft?monthLeft:lifeLeft;
    }
    function consume(State memory s,uint256 pool,uint256 month,uint256 amount) internal pure returns(State memory){
        s=advance(s,month);
        if(amount==0||amount>available(s,pool))revert InvalidBudget();
        s.monthlySpent[pool]+=amount;s.spent[pool]+=amount;
        return s;
    }
}

/// @notice Local-only budget harness. Controller is NOT a Safe; no payment capability.
/// @dev No automatic distribution, principal staking, reward rate, claim, mint, or pool transfer.
contract V4CommunityBudgetLocalFixture {
    using V4CommunityBudget for V4CommunityBudget.State;
    error InvalidContext();
    uint256 public immutable start;
    address public immutable controller;
    V4CommunityBudget.State private state;
    constructor(uint256 tge){
        if(block.chainid!=31337||tge==0||tge!=block.timestamp)revert InvalidContext();
        start=tge;controller=msg.sender;
    }
    function monthNow() public view returns(uint256){
        if(block.timestamp<start)revert InvalidContext();
        return (block.timestamp-start)/V4CommunityBudget.PERIOD;
    }
    function allocation(uint256 pool) external pure returns(uint256){return V4CommunityBudget.allocation(pool);}
    function scheduledCap(uint256 pool,uint256 month) external pure returns(uint256){return V4CommunityBudget.scheduledCap(pool,month);}
    function snapshot(uint256 pool) external view returns(uint256 month,uint256 spent,uint256 monthlySpent,uint256 capacity){
        V4CommunityBudget.State memory s=state.advance(monthNow());
        capacity=s.available(pool);
        return(s.month,s.spent[pool],s.monthlySpent[pool],capacity);
    }
    function recordSpend(uint256 pool,uint256 amount) external {
        if(block.chainid!=31337||msg.sender!=controller)revert InvalidContext();
        state=state.consume(pool,monthNow(),amount);
    }
}
