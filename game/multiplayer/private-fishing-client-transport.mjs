/**
 * Private browser transport, exclusive owner of an already admitted socket.
 * No credential handling, endpoint discovery, public UI or local reward mint.
 * Only one request may be outstanding because results carry no request IDs.
 */
const SID=/^s_[a-f0-9]{32}$/;
const ID=/^[A-Za-z0-9_-]{16,100}$/;
const FISH=new Set(['reed-carp','golden-trout','moonpool-koi','woodland-perch','silverfin','bluefin-tuna','mahi-mahi']);
const PHASE=new Set(['idle','waiting','bite']);
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const point=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<50000);
const idOk=v=>typeof v==='string'&&ID.test(v);
const terminal=new Set(['fishing-session-closed','fishing-message-limit','invalid-server-time','fishing-room-unavailable']);
export function attachPrivateFishingClientTransport(socket,joined,{clock=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout,timeoutMs=5000}={}){
 if(socket?.readyState!==1||!['send','close','addEventListener','removeEventListener'].every(k=>typeof socket[k]==='function')||
  typeof clock!=='function'||typeof setTimer!=='function'||typeof clearTimer!=='function'||
  !uint(timeoutMs)||timeoutMs<100||timeoutMs>10000||
  joined?.type!=='fishing-joined'||typeof joined.id!=='string'||!SID.test(joined.id)||
  typeof joined.site?.id!=='string'||!point(joined.site)||joined.snapshot?.serverId!==joined.id||
  joined.snapshot.roomId!=='jarrell-peak'||!point(joined.snapshot.position)||
  !uint(joined.expiresInMs)||joined.expiresInMs<1||joined.expiresInMs>60000)
  throw Error('Invalid private fishing admission');
 const start=clock();
 if(!Number.isFinite(start)||start<0)throw Error('Invalid private fishing clock');
 const deadline=start+joined.expiresInMs;
 let last=start,pending=null,closed=false,sequence=0,expiry=null;
 let phase='idle',inventory=null,catchResult=null,lastError=null;
 const site=Object.freeze({id:joined.site.id,x:joined.site.x,y:joined.site.y,z:joined.site.z});
 const initialPosition=Object.freeze({...joined.snapshot.position});
 let confirmedPosition=null,lastPosition=null,confirmedStamina=null,lastStamina=null;
 function close(){
  if(closed)return;
  closed=true;phase='idle';confirmedPosition=null;confirmedStamina=null;
  if(pending){clearTimer(pending.timer);pending=null}
  if(expiry!==null){clearTimer(expiry);expiry=null}
  socket.removeEventListener('message',receive);
  socket.removeEventListener('close',close);socket.removeEventListener('error',close);
  try{socket.close(1000,'fishing-client-ended')}catch{}
 }
 function check(){
  if(closed)return false;
  const now=clock();
  if(!Number.isFinite(now)||now<last||now>=deadline||socket.readyState!==1){close();return false}
  last=now;return true;
 }
 function request(packet){
  if(!check()||pending)return false;
  const job={type:packet.type,timer:null};pending=job;lastError=null;
  try{
   job.timer=setTimer(()=>{if(pending===job)close()},timeoutMs);
   socket.send(JSON.stringify(packet));return !closed;
  }catch{close();return false}
 }
 function projectInventory(p){
  const b=p.backpack;
  if(!uint(p.revision)||!b||!uint(b.slots)||b.slots<1||b.slots>120||
   !uint(b.occupied)||b.occupied>b.slots||!uint(b.grams)||!uint(b.capacityGrams)||b.capacityGrams<1||
   !Array.isArray(b.stacks)||b.stacks.length!==b.occupied)return null;
  const ids=new Set(),fish=[];
  for(const s of b.stacks){
   if(!idOk(s?.id)||ids.has(s.id)||typeof s.item!=='string'||!uint(s.quantity)||s.quantity<1||s.quantity>10000)return null;
   ids.add(s.id);
   if(FISH.has(s.item))fish.push(Object.freeze({id:s.id,item:s.item,quantity:s.quantity}));
  }
  if(inventory&&p.revision<inventory.revision)return null;
  return Object.freeze({revision:p.revision,occupied:b.occupied,slots:b.slots,grams:b.grams,capacityGrams:b.capacityGrams,fish:Object.freeze(fish)});
 }
 function receive(event){
  if(!check())return;
  let p;
  try{
   if(typeof event.data!=='string'||event.data.length>262144)throw Error('Invalid fishing frame');
   p=JSON.parse(event.data);
   if(!p||typeof p!=='object'||Array.isArray(p)||p.type!=='result'||typeof p.ok!=='boolean'||!pending)throw Error('Invalid fishing response');
  }catch{close();return}
  const job=pending;pending=null;clearTimer(job.timer);
  if(!p.ok){
   if(typeof p.reason!=='string'||p.reason.length>128){close();return}
   lastError=p.reason;
   // A denied cast contact is not evidence of the last displayed position.
   // Invalidate only the display projection; keep monotonic history intact.
   // The movement-enabled controls can request a fresh read, never replay cast.
   if(job.type==='position'||job.type==='begin'&&p.reason==='unverified-fishing-contact'){
    confirmedPosition=null;confirmedStamina=null;
   }
   if(terminal.has(p.reason)){close();return}
   if(job.type==='reel'&&p.pending===true){
    if(!idOk(p.completionId)){close();return}
    phase='idle';catchResult=Object.freeze({pending:true,completionId:p.completionId});
   }
   return;
  }
  if(job.type==='position'){
   if(!point(p.position)||!uint(p.observedAtMs)||
    (lastPosition&&(p.observedAtMs<lastPosition.observedAtMs||
     (p.observedAtMs===lastPosition.observedAtMs&&['x','y','z'].some(k=>p.position[k]!==lastPosition.position[k]))))){close();return}
   // Accept legacy position-only fixtures until a stamina projection is observed.
   // Once present, both fields are mandatory and tied to the same server observation.
   const hasVitals=Object.hasOwn(p,'stamina')||Object.hasOwn(p,'sprintExhausted');
   if((lastStamina&&!hasVitals)||hasVitals&&(!Number.isFinite(p.stamina)||p.stamina<0||p.stamina>200||
    typeof p.sprintExhausted!=='boolean'||p.stamina===0&&!p.sprintExhausted||p.sprintExhausted&&p.stamina>=40||
    lastStamina&&p.observedAtMs===lastStamina.observedAtMs&&(p.stamina!==lastStamina.stamina||p.sprintExhausted!==lastStamina.sprintExhausted))){close();return}
   confirmedStamina=hasVitals?Object.freeze({stamina:p.stamina,sprintExhausted:p.sprintExhausted,observedAtMs:p.observedAtMs}):null;
   if(confirmedStamina)lastStamina=confirmedStamina;
   confirmedPosition=Object.freeze({position:Object.freeze({x:p.position.x,y:p.position.y,z:p.position.z}),observedAtMs:p.observedAtMs});
   lastPosition=confirmedPosition;
   return;
  }
  if(job.type==='status'){
   if(!PHASE.has(p.phase)){close();return}
   phase=p.phase;return;
  }
  if(job.type==='begin'){
   if(p.reason!=='cast-started'){close();return}
   phase='waiting';catchResult=null;return;
  }
  if(job.type==='reel'||job.type==='recover'){
   if(job.type==='recover'&&p.completionId===null){catchResult=null;return}
   if(!idOk(p.completionId)||!FISH.has(p.itemId)||p.quantity!==1||!uint(p.revision)||
    (inventory&&p.revision<inventory.revision)){close();return}
   phase='idle';catchResult=Object.freeze({pending:false,completionId:p.completionId,itemId:p.itemId,quantity:1,revision:p.revision});
   // Never increment inventory locally. A separate server inspect refreshes it.
   inventory=null;return;
  }
  if(job.type==='inspect'){
   const projection=projectInventory(p);
   if(!projection){close();return}
   inventory=projection;return;
  }
  if(job.type!=='input')close();
 }
 socket.addEventListener('message',receive);
 socket.addEventListener('close',close);socket.addEventListener('error',close);
 try{expiry=setTimer(close,joined.expiresInMs)}catch{close();throw Error('Fishing expiry unavailable')}
 return Object.freeze({site,initialPosition,close,read:()=>Object.freeze({closed,pending:pending?.type??null,phase,inventory,catchResult,lastError}),
  readPosition:()=>confirmedPosition,readStamina:()=>confirmedStamina,position:()=>request({type:'position'}),
  status:()=>request({type:'status'}),inspect:()=>request({type:'inspect'}),
  begin:()=>request({type:'begin'}),reel:()=>request({type:'reel'}),recover:()=>request({type:'recover'}),
  input(x,z,sprint=false){
   if(!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>1||Math.abs(z)>1||typeof sprint!=='boolean'||!uint(sequence)||pending)return false;
   return request({type:'input',x,z,sprint,sequence:sequence++});
  }});
}
