import {bindPrivateResourceControls} from './private-resource-client-controls.mjs';

// Mount only inside a dedicated, isolated preview host after admission.
// No public connection, account selection, storage writes or local awards.
const DIRECTIONS=Object.freeze({north:[0,-1],south:[0,1],west:[-1,0],east:[1,0]});
const KEYS=Object.freeze({ArrowUp:'north',w:'north',ArrowDown:'south',s:'south',ArrowLeft:'west',a:'west',ArrowRight:'east',d:'east'});
const ACTIONS=Object.freeze({gather:'Gather wood',plant:'Plant crop',harvest:'Harvest crop',clear:'Clear crop'});
export function mountPrivateResourcePanel({root,transport,renderView=()=>{}}={}){
 const doc=root?.ownerDocument,win=doc?.defaultView;
 if(!win||typeof root.replaceChildren!=='function'||!root.isConnected||typeof renderView!=='function')
  throw Error('Dedicated connected resource preview root required');
 const create=(tag,text)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;return e};
 const button=(text,id)=>{const e=create('button',text);e.type='button';e.dataset.resourceControl=id;e.disabled=true;return e};
 const heading=create('h2','Resource activity');
 const status=create('output','Synchronizing');status.dataset.resourceState='status';status.setAttribute('role','status');
 const position=create('output','—');position.dataset.resourceState='position';
 const world=create('output','—');world.dataset.resourceState='world';
 const inventory=create('output','—');inventory.dataset.resourceState='inventory';
 const result=create('output','—');result.dataset.resourceState='result';result.setAttribute('aria-live','polite');
 const fields=create('dl');
 for(const [label,value] of [['Status',status],['Position',position],['Resource',world],['Backpack',inventory],['Result',result]]){
  const name=create('dt',label),description=create('dd');description.append(value);fields.append(name,description);
 }
 const movement=create('div');movement.setAttribute('role','group');movement.setAttribute('aria-label','Movement');
 const moveButtons=new Map();
 for(const name of Object.keys(DIRECTIONS)){
  const e=button(name[0].toUpperCase()+name.slice(1),name);e.style.touchAction='none';moveButtons.set(name,e);movement.append(e);
 }
 const actions=create('div');actions.setAttribute('role','group');actions.setAttribute('aria-label','Resource actions');
 const actionButtons=new Map();
 for(const [id,label] of Object.entries(ACTIONS)){const e=button(label,id);actionButtons.set(id,e);actions.append(e)}
 const disconnect=button('Leave resource session','leave');disconnect.disabled=false;
 root.replaceChildren(heading,fields,movement,actions,disconnect);
 let disposed=false,frameHandle=null,controller,pressed=new Map(),listeners=[];
 const setText=(node,value)=>{if(node.textContent!==value)node.textContent=value};
 function render(view){
  const state=view.state,bag=view.inventory;
  setText(status,view.closed?'Session closed':!state?'Synchronizing':view.queuedAction?'Queued: '+view.queuedAction:state.pendingAction?'Working: '+state.pendingAction:state.inRange?'In range':'Move closer');
  setText(position,state?['x','y','z'].map(k=>state.position[k].toFixed(2)).join(', '):'—');
  setText(world,!state||!bag?'—':state.site==='forest-log'?(bag.woodReady?'Wood ready':'Wood depleted'):
   'Crop '+bag.plot+(bag.plot!=='empty'&&!bag.ownedByYou?' (another player)':''));
  setText(inventory,bag?'Wood: '+bag.materials.wood+' · Fiber: '+bag.materials.fiber:'—');
  const completion=state?.completion;
  setText(result,view.error??(completion?.ok?(completion.material?'Received '+completion.material:'Action completed'):
   completion?.reason??'—'));
  for(const e of moveButtons.values())e.disabled=view.closed||!state;
  for(const [id,e] of actionButtons)e.disabled=!view.actions.includes(id);
  disconnect.disabled=view.closed;
  renderView(view);
 }
 function listen(target,name,fn,options){
  target.addEventListener(name,fn,options);listeners.push(()=>target.removeEventListener(name,fn,options));
 }
 function direction(){
  let x=0,z=0;
  for(const name of pressed.values()){const [dx,dz]=DIRECTIONS[name];x+=dx;z+=dz}
  controller.move(Math.sign(x),Math.sign(z),false);
 }
 function release(){
  pressed.clear();controller?.blur();
 }
 function close(reason=null){
  if(disposed)return;
  disposed=true;pressed.clear();
  if(frameHandle!==null)win.cancelAnimationFrame(frameHandle);
  frameHandle=null;
  for(const remove of listeners.splice(0))remove();
  controller?.close(reason);
 }
 controller=bindPrivateResourceControls({transport,render});
 for(const [name,e] of moveButtons){
  listen(e,'pointerdown',event=>{
   if(e.disabled||event.button!==0)return;
   event.preventDefault();
   const key='pointer:'+event.pointerId;
   pressed.set(key,name);
   try{e.setPointerCapture(event.pointerId)}catch{}
   direction();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(e,type,event=>{
   if(pressed.delete('pointer:'+event.pointerId))direction();
  });
 }
 listen(root,'keydown',event=>{
  if(!Object.hasOwn(KEYS,event.key)||event.altKey||event.ctrlKey||event.metaKey||!controller.read().state)return;
  event.preventDefault();pressed.set('key:'+event.key,KEYS[event.key]);direction();
 });
 listen(win,'keyup',event=>{if(pressed.delete('key:'+event.key))direction()});
 listen(root,'focusout',event=>{
  if(root.contains(event.relatedTarget))return;
  // Disabling a focused action button during its own queued/submitted
  // transition can emit focusout with no relatedTarget. That is not a
  // player cancellation. Release movement, but retain the explicit action.
  // Real window blur, hidden document, outside focus and leave still cancel.
  if(event.relatedTarget===null&&[...actionButtons.values()].includes(event.target)&&event.target.disabled){
   pressed.clear();controller.move(0,0,false);return;
  }
  release();
 });
 listen(win,'blur',release);
 listen(doc,'visibilitychange',()=>{if(doc.hidden)release()});
 listen(win,'pagehide',()=>close());
 listen(disconnect,'click',()=>close());
 for(const [id,e] of actionButtons)listen(e,'click',()=>{if(!e.disabled)void controller.begin(id)});
 function frame(now){
  frameHandle=null;
  if(disposed)return;
  if(!root.isConnected){close();return}
  void controller.frame(now).then(open=>{if(!open)close()}).catch(()=>close('Resource session unavailable'));
  if(!disposed)frameHandle=win.requestAnimationFrame(frame);
 }
 frameHandle=win.requestAnimationFrame(frame);
 return Object.freeze({close,read:controller.read});
}
