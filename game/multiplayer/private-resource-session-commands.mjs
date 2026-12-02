// Per-socket command capability. The registered host owns admission, site
// selection and timer callbacks. Client packets only carry gameplay intent.
const ACTIONS=new Set(['gather','plant','harvest','clear']);
const FIELDS={
 input:['type','x','z','sequence','sprint'],
 begin:['type','action'],
 status:['type'],
 inspect:['type'],
};
const deny=reason=>({ok:false,reason});

export function createPrivateResourceSessionCommands({runtime}={}){
 if(runtime?.reviewedForProduction!==false||
    !['join','leave','input','begin','tick','status','inspect','inspectBackpack'].every(key=>typeof runtime[key]==='function'))
  throw Error('Explicit private resource authority required');
 const sessions=new Map();

 function close(sessionId,entry){
  if(sessions.get(sessionId)!==entry)return;
  sessions.delete(sessionId);
  runtime.leave(sessionId);
 }

 function attach(sessionId,site){
  if(sessions.has(sessionId))return deny('resource-session-active');
  const joined=runtime.join(sessionId,site);
  if(!joined.ok)return joined;
  const entry={pending:false,completion:null};
  sessions.set(sessionId,entry);
  async function receive(packet){
   if(sessions.get(sessionId)!==entry)return deny('resource-session-closed');
   if(typeof packet!=='string'||packet.length>256||new TextEncoder().encode(packet).byteLength>256)
    return deny('invalid-resource-packet');
   let intent;
   try{intent=JSON.parse(packet)}catch{return deny('invalid-resource-packet')}
   const fields=intent&&typeof intent==='object'&&!Array.isArray(intent)&&typeof intent.type==='string'&&Object.hasOwn(FIELDS,intent.type)&&FIELDS[intent.type];
   if(!fields||Object.keys(intent).length!==fields.length||!fields.every(key=>Object.hasOwn(intent,key)))
    return deny('invalid-resource-packet');
   if(entry.pending)return deny('resource-command-pending');
   entry.pending=true;
   try{
    const state=runtime.status(sessionId);
    if(!state.ok)return state;
    if(intent.type==='input'){
     const {x,z,sequence,sprint}=intent;
     return runtime.input(sessionId,{x,z,sequence,sprint});
    }
    if(intent.type==='begin'){
     if(!ACTIONS.has(intent.action))return deny('invalid-resource-packet');
     const result=runtime.begin(sessionId,intent.action);
     if(result.ok)entry.completion=null;
     return result;
    }
    if(intent.type==='status')return {...state,completion:entry.completion};
    const world=await runtime.inspect(sessionId);
    if(!world.ok)return world;
    const backpack=await runtime.inspectBackpack(sessionId);
    if(!backpack.ok)return backpack;
    if(sessions.get(sessionId)!==entry)return deny('resource-session-closed');
    const current=runtime.status(sessionId);
    if(!current.ok)return current;
    return {ok:true,world,backpack:backpack.backpack};
   }catch{return deny('resource-command-unavailable')}
   finally{entry.pending=false}
  }
  return Object.freeze({ok:true,snapshot:joined.snapshot,receive,close:()=>close(sessionId,entry)});
 }

 let ticking=false;
 async function tick(){
  if(ticking)return deny('resource-tick-in-progress');
  ticking=true;
  try{
   const before=new Map(sessions);
   const result=await runtime.tick();
   for(const {sessionId,result:completion} of result.awards??[]){
    const entry=before.get(sessionId);
    if(entry&&sessions.get(sessionId)===entry)entry.completion=completion.ok?
     {ok:true,material:completion.award?.itemId??null}:deny(completion.reason);
   }
   return result.ok?{ok:true}:deny(result.reason);
  }finally{ticking=false}
 }
 return Object.freeze({attach,tick,reviewedForProduction:false});
}
