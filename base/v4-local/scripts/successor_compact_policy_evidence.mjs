// Offline semantic projection of the exact synthetic governance/staking fixture.
// No chain inclusion, human custody or production authorization is implied.
export function verifyPolicyEvidence(x,c,H){
 const {need,equal,word,codeHash,call,lower,rawWord,asAddress,dynamicBytes}=H;
 const [b,br,gr,ar,hr,rotation,rr,g,gov,staking,sr,vesting,vr]=c.map(v=>JSON.parse(v.toString('utf8')));
 const genesis=b.genesisExecution,a=b.bindingExecution,asset=genesis.token,reserves=genesis.reserveAddresses;
 const {milestone,dao,registry,principal}=a.ancillaryAddresses;
 const deployer=lower(br[0].transaction.from),relayer=lower(br[8].transaction.from);
 const boot=br[8].transaction.input,init=dynamicBytes(boot,7).data;
 const suffix='0x00000000'+init.slice(-896),reviewer=asAddress(rawWord(suffix,2)),source=asAddress(rawWord(suffix,3));
 const voter0='0x0000000000000000000000000000000000100004',voter1='0x0000000000000000000000000000000000100005';
 const zero=word(0),one=word(1),abi=(...args)=>'0x'+args.map(v=>word(BigInt(v)).slice(2)).join('');
 const hash=(...args)=>codeHash(abi(...args));
 const tag=s=>codeHash('0x'+Buffer.from('CLIMB_V4_LOCAL_COMPACT_GOVERNANCE_'+s).toString('hex'));
 const M='(bytes32,bytes32,address,uint256,uint256,uint256,uint256,bytes32)',D='(address,uint256,bytes32,uint256,uint256,uint256,bytes32)';
 const exec=call('execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)');
 const date=block=>Number(BigInt(block.timestamp));
 const scheduleSig='schedule(uint256,bytes32,uint256,uint256,uint256)';
 const sum=xs=>xs.reduce((a,b)=>a+b,0);
 let prev=rr[rr.length-1].block;
 function phase(report,rows,name,scope,count,denials,hashField){
  need(report?.schema==='climb-v4-local-compact-'+name+'-execution-v1'&&report.scope===scope&&
   report.authorization===false&&report.releaseStatus===x.releaseStatus&&report.receiptsSha256===x[hashField]&&
   report.transactionCount===count&&report.expectedReverts===denials&&Array.isArray(rows)&&rows.length===count);
 }
 function runner(rows,initial,stateKey,withPrincipal){
  let i=0,last=initial,denied=0;
  const time=()=>date(prev);
  function step(label,sender,target,data,ok=true,safe=false,at=time()+1,change=null){
   const row=rows[i++],tx=row?.transaction,rc=row?.receipt,block=row?.block,e=row?.expectedTransaction;
   need(row&&tx&&rc&&block&&e&&row.label===label&&rc.status===(ok?'0x1':'0x0')&&
    row.submittedHash===rc.transactionHash&&row.submittedHash===tx.hash&&rc.blockHash===block.hash&&
    tx.blockHash===block.hash&&rc.blockNumber===block.number&&tx.blockNumber===block.number&&
    block.transactions.includes(row.submittedHash)&&block.parentHash===prev.hash&&BigInt(block.number)===BigInt(prev.number)+1n&&
    date(block)===at&&at>time()&&at<=time()+9*86400);
   need(lower(tx.from)===sender&&lower(e.from)===sender&&lower(tx.to)===(safe?b.wallet:target)&&
    lower(e.to)===lower(tx.to)&&tx.input===e.data&&BigInt(tx.nonce)===BigInt(e.nonce)&&
    BigInt(tx.value)===0n&&BigInt(e.value)===0n&&BigInt(tx.gas)===28000000n&&BigInt(e.gas)===28000000n&&
    BigInt(rc.gasUsed)>0n&&BigInt(rc.gasUsed)<=BigInt(tx.gas)&&row.inputKeccak===codeHash(tx.input)&&row.inputBytes===(tx.input.length-2)/2);
   if(safe){
    need(tx.input.startsWith(exec)&&asAddress(rawWord(tx.input,0))===target&&[1,3,4,5,6,7,8].every(k=>rawWord(tx.input,k)===zero));
    const inner=dynamicBytes(tx.input,2),sigs=dynamicBytes(tx.input,9);
    need(inner.offset===320&&inner.data===data&&sigs.offset===352+Math.ceil(inner.length/32)*32&&
     sigs.length===195&&sigs.padEnd===tx.input.length);
    for(let j=0;j<3;j++)need(['1b','1c'].includes(sigs.data.slice(130*j+130,130*j+132)));
   }else need(tx.input===data);
   const {before,after}=row[stateKey];
   need(equal(before,last));
   const expected=JSON.parse(JSON.stringify(last));
   if(ok){if(safe)expected.nonce++;if(change)change(expected,at);}
   else{denied++;need(rc.contractAddress===null&&rc.logs.length===0);}
   need(equal(after,expected)&&sum(after.holders)+sum(after.reserves)+(withPrincipal?after.principalBalance:0)===after.supply&&
    (!withPrincipal||after.liability===after.principalBalance));
   last=after;prev=block;
  }
  return {step,time,last:()=>last,finish:report=>need(i===rows.length&&denied===report.expectedReverts&&equal(last,report.finalState))};
 }
 phase(g,gov,'governance','LOCAL_SYNTHETIC_POSTROTATION_GOVERNANCE_ONLY',17,7,'governanceReceipts');
 const before=rotation.finalState,deadline=date(prev)+8*86400,shared=tag('shared'),unique=tag('unique'),mid=tag('milestone');
 const m=[mid,shared,relayer,100,2,0,deadline,tag('m-salt')];
 const d1=[deployer,200,shared,2,0,deadline,tag('collision-salt')],d2=[deployer,200,unique,2,0,deadline,tag('dao-salt')];
 const actions=[hash(31337,milestone,reserves[5],reviewer,...m),hash(31337,dao,source,asset,reserves[6],...d1),hash(31337,dao,source,asset,reserves[6],...d2)];
 const scheduleIds=actions.map((v,i)=>hash(i===0?5:6,v));
 need(g.epoch===2&&g.initialSafeNonce===5&&g.finalSafeNonce===10&&g.milestonePaidBaseUnits===100&&g.daoPaidBaseUnits===200&&
  g.crossPoolEvidenceRollbackVerified===true&&g.syntheticReviewerVoterImpersonation===true&&g.legacyReserveInactive===true&&
  g.sharedEvidence===shared&&g.uniqueEvidence===unique&&equal(g.actions,actions)&&equal(g.scheduleIds,scheduleIds));
 const gi={nonce:5,supply:before.supply,burned:before.burned,holders:before.holderBalances,reserves:before.reserveBalances,
  spent:[0,0],approval:abi(0,0),usedMilestone:zero,milestoneEvidence:zero,daoConsumed:[zero,zero],daoEvidence:[zero,zero],
  registry:[abi(0,0),abi(0,0)],proposalEvidence:[zero,zero,zero],schedules:Array(3).fill(abi(0,0,0)),
  ballots:Array(2).fill(abi(0,0,0,0,0)),voted:[zero,zero]};
 need(equal(g.initialState,gi));
 const G=runner(gov,gi,'governanceState',false),gt=G.time,gs=G.step;
 const pay=(i,label,ok=true,at=gt()+1,change=null,direct=false)=>{
  const t=at===gt()+1?gt():at;
  gs(label,relayer,b.guard,call(i===0?'payMilestone('+M+',uint256,uint256)':'payDao('+D+',uint256,uint256)',...[m,d1,d2][i],t,t+3600),ok,!direct,at,change);
 };
 const schedule=i=>gs('compact-governance-schedule-'+i,relayer,b.guard,call(scheduleSig,i===0?5:6,actions[i],2,gt(),gt()+3600),true,true,gt()+1,
  (s,t)=>s.schedules[i]=abi(2,t+2*86400,1));
 pay(0,'reject-compact-governance-direct-pay',false,gt()+1,null,true);
 gs('reject-compact-governance-unauthorized-reviewer',relayer,milestone,call('approve('+M+')',...m),false);
 gs('compact-governance-reviewer-approve',reviewer,milestone,call('approve('+M+')',...m),true,false,gt()+1,(s,t)=>s.approval=abi(t,1));
 schedule(0);pay(0,'reject-compact-governance-early-milestone',false);
 for(let i=0;i<2;i++){
  gs('compact-governance-propose-'+i,voter0,source,call('propose(bytes32)',actions[i+1]),true,false,gt()+1,
   (s,t)=>s.ballots[i]=abi(voter0,t+86400,0,0,0));
  gs('compact-governance-vote-'+i,voter1,source,call('vote(bytes32,bool)',actions[i+1],1),true,false,gt()+1,
   s=>{s.ballots[i]=s.ballots[i].slice(0,130)+word(2).slice(2)+s.ballots[i].slice(194);s.voted[i]=one;});
  if(i===0)gs('reject-compact-governance-double-vote',voter1,source,call('vote(bytes32,bool)',actions[i+1],1),false);
 }
 schedule(1);schedule(2);
 const ready=Math.max(...G.last().ballots.map(v=>Number(BigInt('0x'+v.slice(66,130)))+2*86400));
 need(ready>gt()&&ready<deadline);
 pay(0,'compact-governance-pay-0',true,ready,s=>{
  s.spent[0]=100;s.reserves[5]-=100;s.holders[1]+=100;s.approval=s.approval.slice(0,66)+word(3).slice(2);
  s.usedMilestone=one;s.milestoneEvidence=one;s.registry[0]=abi(reserves[5],actions[0]);s.proposalEvidence[0]=shared;
  s.schedules[0]=s.schedules[0].slice(0,130)+word(3).slice(2);
 });
 pay(0,'reject-compact-governance-milestone-replay',false);
 pay(1,'reject-compact-governance-cross-pool-evidence',false);
 pay(2,'compact-governance-pay-2',true,gt()+1,s=>{
  s.spent[1]=200;s.reserves[6]-=200;s.holders[2]+=200;s.daoConsumed[1]=one;s.daoEvidence[1]=one;
  s.registry[1]=abi(reserves[6],actions[2]);s.proposalEvidence[2]=unique;s.schedules[2]=s.schedules[2].slice(0,130)+word(3).slice(2);
 });
 pay(2,'reject-compact-governance-dao-replay',false);
 G.finish(g);
 const start=date(gr[5].block),enroll=start+30*86400,close=enroll+30*86400,cap=2222222220000;
 const action=hash(31337,reserves[0],asset,principal,b.guard,reviewer,1,101,500,2),sid=hash(0,action);
 phase(staking,sr,'staking','LOCAL_SYNTHETIC_POSTGOVERNANCE_STAKING_ONLY',28,17,'stakingReceipts');
 need(staking.month===1&&staking.epoch===2&&staking.cohortCap===cap&&staking.principalReturnedBaseUnits===500&&
  staking.budgetBaseUnits===101&&staking.rewardPaidBaseUnits===100&&staking.unpaidBudgetBaseUnits===1&&
  staking.initialSafeNonce===10&&staking.finalSafeNonce===12&&staking.timeAdvanceDenials===5&&staking.action===action&&staking.scheduleId===sid&&
  staking.legacyReserveInactive===true&&staking.syntheticReviewerImpersonation===true);
 const gf=G.last(),si={nonce:gf.nonce,supply:gf.supply,burned:gf.burned,holders:gf.holders,reserves:gf.reserves,
  principalBalance:0,liability:0,stakes:[0,0],totalStaked:0,withdrawn:[zero,zero],allowances:[0,0],approval:0,
  schedule:abi(0,0,0),batch:abi(0,0,0,0),committed:0,paid:0,claimed:[zero,zero]};
 need(equal(staking.initialState,si));
 const S=runner(sr,si,'stakingState',true),st=S.time,ss=S.step;
 const actors=[relayer,deployer],amounts=[400,100],payouts=[80,20];
 for(let i=0;i<2;i++)ss('compact-staking-approve-principal-'+i,actors[i],asset,call('approve(address,uint256)',principal,amounts[i]),true,false,st()+1,s=>s.allowances[i]=amounts[i]);
 const stake=i=>call('stake(uint256,uint256)',1,amounts[i]),withdraw=call('withdraw(uint256)',1);
 ss('reject-compact-staking-before-enrollment',relayer,principal,stake(0),false);
 let jumps=0;
 function advance(target,data,kind){
  let n=0;while(target-st()>9*86400){need(++n<=4);jumps++;ss('reject-compact-staking-'+kind+'-'+n,relayer,principal,data,false,false,st()+9*86400);}
 }
 advance(enroll,stake(0),'pre-enrollment');
 for(let i=0;i<2;i++)ss('compact-staking-deposit-'+i,actors[i],principal,stake(i),true,false,i===0?enroll:st()+1,s=>{
  const a=amounts[i];s.stakes[i]=a;s.totalStaked+=a;s.principalBalance+=a;s.liability+=a;s.holders[i+1]-=a;s.allowances[i]-=a;
 });
 ss('reject-compact-staking-repeat-deposit',relayer,principal,stake(0),false);
 ss('reject-compact-staking-early-withdraw',relayer,principal,withdraw,false);
 advance(close,withdraw,'pre-close');
 for(let i=0;i<2;i++)ss('compact-staking-withdraw-'+i,actors[i],principal,withdraw,true,false,i===0?close:st()+1,s=>{
  const a=amounts[i];s.withdrawn[i]=one;s.liability-=a;s.principalBalance-=a;s.holders[i+1]+=a;
 });
 ss('reject-compact-staking-withdraw-replay',relayer,principal,withdraw,false);
 const sched=()=>call(scheduleSig,0,action,2,st(),st()+3600),approve=(budget,epoch)=>call('approve(uint256,uint256,uint256,uint256)',1,budget,500,epoch);
 ss('reject-compact-staking-schedule-unapproved',relayer,b.guard,sched(),false,true);
 ss('reject-compact-staking-unauthorized-reviewer',relayer,reserves[0],approve(101,2),false);
 ss('reject-compact-staking-over-cap',reviewer,reserves[0],approve(cap+1,2),false);
 ss('reject-compact-staking-stale-epoch',reviewer,reserves[0],approve(101,1),false);
 ss('compact-staking-reviewer-approve',reviewer,reserves[0],approve(101,2),true,false,st()+1,s=>s.approval=close+30*86400);
 ss('compact-staking-schedule',relayer,b.guard,sched(),true,true,st()+1,(s,t)=>s.schedule=abi(2,t+2*86400,1));
 const auth=t=>call('authorizeStaking(uint256,uint256,uint256,uint256,uint256,uint256)',1,101,500,2,t,t+3600);
 ss('reject-compact-staking-early-authorize',relayer,b.guard,auth(st()),false,true);
 ss('reject-compact-staking-direct-authorize',relayer,reserves[0],call('authorize(uint256,uint256,uint256,uint256)',1,101,500,2),false);
 const rewardReady=Number(BigInt('0x'+S.last().schedule.slice(66,130)));
 ss('compact-staking-authorize',relayer,b.guard,auth(rewardReady),true,true,rewardReady,s=>{
  s.committed=101;s.batch=abi(101,500,0,action);s.schedule=s.schedule.slice(0,130)+word(3).slice(2);
 });
 ss('reject-compact-staking-authorize-replay',relayer,b.guard,auth(st()),false,true);
 for(let i=0;i<2;i++)ss('compact-staking-claim-'+i,actors[i],reserves[0],call('claim(uint256)',1),true,false,st()+1,s=>{
  const amount=payouts[i];s.paid+=amount;s.reserves[0]-=amount;s.holders[i+1]+=amount;s.claimed[i]=one;s.batch=abi(101,500,s.paid,action);
 });
 ss('reject-compact-staking-claim-replay',relayer,reserves[0],call('claim(uint256)',1),false);
 need(jumps===5);S.finish(staking);
 phase(vesting,vr,'vesting','LOCAL_SYNTHETIC_FIXED_BENEFICIARY_VESTING_ONLY',10,4,'vestingReceipts');
 const beneficiaries=['0x0000000000000000000000000000000000100007','0x0000000000000000000000000000000000100008'];
 const allocations=[88888888800000,17777777760000],ids=[7,9],cliff=start+360*86400,duration=1080*86400,end=cliff+duration;
 need(vesting.start===start&&vesting.cliff===cliff&&vesting.end===end&&vesting.readOnlyCurveChecks===16&&
  equal(vesting.fixedBeneficiaries,beneficiaries)&&vesting.teamReleasedBaseUnits===allocations[0]&&
  vesting.advisorReleasedBaseUnits===allocations[1]&&vesting.safeNonce===12&&vesting.permissionlessTriggerOnly===true&&vesting.legacyReserveInactive===true);
 const sf=S.last();
 let vs={nonce:sf.nonce,supply:sf.supply,burned:sf.burned,holders:sf.holders,reserves:sf.reserves,beneficiaries:[0,0],released:[0,0]};
 need(equal(vesting.initialState,vs));
 const cases=[
  ['reject-compact-vesting-advisor-before-cliff',1,cliff-1,relayer],
  ['reject-compact-vesting-team-at-cliff',0,cliff,deployer],
  ['compact-vesting-team-first-second',0,cliff+1,relayer],
  ['compact-vesting-advisor-first-release',1,cliff+2,deployer],
  ['compact-vesting-team-half',0,cliff+duration/2,relayer],
  ['compact-vesting-advisor-half',1,cliff+duration/2+1,deployer],
  ['compact-vesting-team-full',0,end,relayer],
  ['compact-vesting-advisor-full',1,end+1,deployer],
  ['reject-compact-vesting-team-full-replay',0,end+2,relayer],
  ['reject-compact-vesting-advisor-full-replay',1,end+3,deployer]];
 let failures=0;
 for(let i=0;i<cases.length;i++){
  const [label,j,t,sender]=cases[i],row=vr[i],tx=row.transaction,rc=row.receipt,block=row.block,e=row.expectedTransaction;
  // Exact integer arithmetic; allocation * elapsed exceeds JS safe integer range.
  const cumulative=Number(BigInt(allocations[j])*BigInt(Math.min(duration,Math.max(0,t-cliff)))/BigInt(duration));
  const amount=cumulative-vs.released[j],ok=amount>0;
  need(amount>=0&&row.label===label&&rc.status===(ok?'0x1':'0x0')&&row.submittedHash===rc.transactionHash&&
   row.submittedHash===tx.hash&&rc.blockHash===block.hash&&tx.blockHash===block.hash&&rc.blockNumber===block.number&&tx.blockNumber===block.number&&
   block.transactions.includes(row.submittedHash)&&block.parentHash===prev.hash&&BigInt(block.number)===BigInt(prev.number)+1n&&
   date(block)===t&&t>date(prev)&&t<=date(prev)+duration&&
   equal(row.localVestingClock,{previousTimestamp:date(prev),nextTimestamp:t,syntheticOnly:true}));
  need(lower(tx.from)===sender&&lower(e.from)===sender&&lower(tx.to)===reserves[ids[j]]&&lower(e.to)===lower(tx.to)&&
   tx.input===call('release()')&&tx.input===e.data&&BigInt(tx.nonce)===BigInt(e.nonce)&&
   BigInt(tx.value)===0n&&BigInt(e.value)===0n&&BigInt(tx.gas)===28000000n&&BigInt(e.gas)===28000000n&&
   BigInt(rc.gasUsed)>0n&&BigInt(rc.gasUsed)<=BigInt(tx.gas)&&row.inputKeccak===codeHash(tx.input)&&row.inputBytes===4);
  if(!ok){failures++;need(rc.contractAddress===null&&rc.logs.length===0);}
  const expected=JSON.parse(JSON.stringify(vs));
  expected.released[j]+=amount;expected.reserves[ids[j]]-=amount;expected.beneficiaries[j]+=amount;
  need(row.vestingState.reserveId===ids[j]&&row.vestingState.amount===amount&&equal(row.vestingState.before,vs)&&
   equal(row.vestingState.after,expected)&&sum(expected.holders)+sum(expected.reserves)+sum(expected.beneficiaries)===expected.supply);
  vs=expected;prev=block;
 }
 need(failures===4&&equal(vs,vesting.finalState)&&equal(vs.released,allocations)&&equal(vs.beneficiaries,allocations)&&vs.reserves[7]===0&&vs.reserves[9]===0);
}
