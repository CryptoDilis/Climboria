/**
 * Private authored resource UI controller. A trusted host supplies an
 * already admitted transport and monotonic frame times. No public route,
 * client awards, local position prediction, or account selection.
 */
const ACTIONS=Object.freeze({'forest-log':['gather'],'farm-plot':['plant','harvest','clear']});
const coordinate=n=>Number.isFinite(n)&&Math.abs(n)<50000;
const position=p=>p&&['x','y','z'].every(k=>coordinate(p[k]));
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const deny=reason=>({ok:false,reason});
const validTime=n=>Number.isFinite(n)&&n>=0;
const boundedReason=r=>typeof r==='string'&&r.length>0&&r.length<=100;
const fatal=new Set(['resource-session-closed','unverified-resource-owner','unverified-resource-position','storage-owner-unverified','resource-command-unavailable']);
function snapshot(r){
 if(r?.ok!==true||!Object.hasOwn(ACTIONS,r.site)||!position(r.position)||typeof r.inRange!=='boolean'||
  !(r.pendingAction===null||ACTIONS[r.site].includes(r.pendingAction)))return null;
 let completion=null;
 if(r.completion!==null){
  const c=r.completion;
  if(exact(c,['ok','material'])&&c.ok===true&&[null,'wood','fiber'].includes(c.material)&&
    (c.material===null||c.material===(r.site==='forest-log'?'wood':'fiber')))
   completion=Object.freeze({...c});
  else if(exact(c,['ok','reason'])&&c.ok===false&&boundedReason(c.reason))completion=Object.freeze({...c});
  else return null;
 }
 return Object.freeze({site:r.site,position:Object.freeze({x:r.position.x,y:r.position.y,z:r.position.z}),
  inRange:r.inRange,pendingAction:r.pendingAction,completion});
}
function inventory(r){
 const b=r?.backpack,w=r?.world;
 if(r?.ok!==true||w?.ok!==true||typeof w.woodReady!=='boolean'||
  !['empty','growing','ripe'].includes(w.plot)||typeof w.ownedByYou!=='boolean'||!Number.isSafeInteger(b?.occupied)||
  b.occupied<0||b.occupied>10000||!Array.isArray(b.stacks)||b.stacks.length!==b.occupied)return null;
 // Project only recognized fixture material amounts, never ownership IDs.
 const counts={wood:0,fiber:0};
 for(const stack of b.stacks){
  if(!Object.hasOwn(counts,stack?.item)||!Number.isSafeInteger(stack.quantity)||stack.quantity<1||stack.quantity>10000)return null;
  counts[stack.item]+=stack.quantity;
 }
 return Object.freeze({woodReady:w.woodReady,plot:w.plot,ownedByYou:w.ownedByYou,occupied:b.occupied,materials:Object.freeze(counts)});
}
export function bindPrivateResourceControls({transport,render}={}){
 if(typeof render!=='function'||!['move','begin','status','inspect','close'].every(k=>typeof transport?.[k]==='function'))
  throw Error('Explicit private resource transport and renderer required');
 let closed=false,busy=false,lastFrame=-1,lastRequest=-Infinity,lastStatus=-Infinity,lastMove=-Infinity,lastInspect=-Infinity;
 let state=null,stock=null,error=null,needsInventory=true,awaitingAction=false,stopNeeded=false,queuedAction=null;
 let intent={x:0,z:0,sprint:false};
 const moving=()=>intent.x!==0||intent.z!==0;
 function eligibleActions(){
  return !closed&&state?.inRange&&!state.pendingAction&&!awaitingAction&&!moving()&&!stopNeeded&&stock?
   (state.site==='forest-log'?(stock.woodReady?['gather']:[]):
    stock.plot==='empty'?['plant']:!stock.ownedByYou?[]:stock.plot==='ripe'?['harvest','clear']:['clear']):[];
 }
 function view(){
  return Object.freeze({closed,busy,state,inventory:stock,error,queuedAction,actions:Object.freeze(queuedAction?[]:eligibleActions())});
 }
 function draw(){render(view())}
 function close(reason=null){
  if(closed)return;
  closed=true;queuedAction=null;state=null;stock=null;intent={x:0,z:0,sprint:false};error=reason;
  try{transport.close()}finally{draw()}
 }
 async function request(kind,call,now){
  if(closed||busy)return deny('resource-control-busy');
  busy=true;lastRequest=now;draw();
  try{
   const r=await call();
   if(closed)return deny('resource-session-closed');
   if(r?.ok!==true){
    if(kind==='status'||!boundedReason(r?.reason)||fatal.has(r.reason)){close('resource-session-unavailable');return deny('resource-session-closed')}
    error=r.reason;
    if(kind==='begin')awaitingAction=false;
    if(kind==='inspect'){stock=null;needsInventory=true}
    return r;
   }
   // Successful background reads must not erase an explicit command denial.
   if(kind==='begin'||kind==='move')error=null;
   if(kind==='status'){
    const next=snapshot(r);
    if(!next||(state&&state.site!==next.site)){close('invalid-resource-status');return deny('resource-session-closed')}
    const previous=state;
    state=next;lastStatus=now;
    if(awaitingAction&&next.pendingAction===null){
     awaitingAction=false;needsInventory=true;stock=null;
    }else if(previous?.pendingAction&&next.pendingAction===null){
     needsInventory=true;stock=null;
    }
   }else if(kind==='inspect'){
    const next=inventory(r);
    if(!next){close('invalid-resource-inventory');return deny('resource-session-closed')}
    stock=next;needsInventory=false;lastInspect=now;
   }
   return r;
  }catch{close('resource-session-unavailable');return deny('resource-session-closed')}
  finally{busy=false;if(!closed)draw()}
 }
 async function frame(now){
  if(closed)return false;
  if(!validTime(now)||now<lastFrame){close('invalid-resource-frame-time');return false}
  lastFrame=now;
  if(busy||now-lastRequest<75)return true;
  if(stopNeeded){
   stopNeeded=false;lastMove=now;
   await request('move',()=>transport.move(0,0,false),now);
  }else if(!state||now-lastStatus>=200){
   await request('status',()=>transport.status(),now);
  }else if(queuedAction){
   const action=queuedAction;queuedAction=null;
   if(eligibleActions().includes(action))await submit(action,now);
   else{error='resource-action-no-longer-available';draw()}
  }else if(moving()&&now-lastMove>=100){
   const input={...intent};lastMove=now;
   await request('move',()=>transport.move(input.x,input.z,input.sprint),now);
  }else if(!state.pendingAction&&!awaitingAction&&(needsInventory||(!moving()&&now-lastInspect>=500))){
   await request('inspect',()=>transport.inspect(),now);
  }else{draw()}
  return !closed;
 }
 function move(x,z,sprint=false){
  if(closed||!state||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>1||Math.abs(z)>1||typeof sprint!=='boolean')return false;
  if(x===0&&z===0){
   if(moving())stopNeeded=true;
   intent={x:0,z:0,sprint:false};
  }else{queuedAction=null;intent={x,z,sprint};stopNeeded=false}
  draw();return true;
 }
 async function submit(action,now){
  awaitingAction=true;stock=null;needsInventory=true;error=null;
  const r=await request('begin',()=>transport.begin(action),now);
  if(!r.ok&&!closed)awaitingAction=false;
  return r;
 }
 async function begin(action){
  if(!view().actions.includes(action)||lastFrame<0)return deny('resource-action-unavailable');
  // A native tap spans pointerdown/up and can overlap a read-only poll.
  // Accept one explicit intent; serialize it behind the outstanding read.
  // Queuing is not a server acknowledgement, award or automatic retry.
  if(busy||lastFrame-lastRequest<75){
   queuedAction=action;error=null;draw();return {ok:true,queued:true};
  }
  return submit(action,lastFrame);
 }
 function blur(){
  if(closed)return;
  if(queuedAction)error='resource-action-cancelled';
  queuedAction=null;
  if(moving())stopNeeded=true;
  intent={x:0,z:0,sprint:false};draw();
 }
 draw();
 return Object.freeze({frame,move,begin,blur,close,read:view});
}
