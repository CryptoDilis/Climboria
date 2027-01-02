import {bindPrivateFishingControls} from './private-fishing-client-controls.mjs';

const LABELS=Object.freeze({begin:'Cast line',reel:'Reel in',recover:'Recover pending catch'});
// Only for a dedicated protected bank preview; no public UI or local rewards.
export function mountPrivateFishingPanel({root,transport,onClose=()=>{},renderView=()=>{},movement=false}={}){
 const doc=root?.ownerDocument,win=doc?.defaultView;
 if(typeof renderView!=='function'||typeof onClose!=='function'||!win||!root.isConnected||typeof root.replaceChildren!=='function')throw Error('Connected fishing panel required');
 const create=(tag,text)=>{const el=doc.createElement(tag);if(text!==undefined)el.textContent=text;return el};
 const heading=create('h2','Fishing');
 const status=create('output','Synchronizing'),inventory=create('output','—'),result=create('output','—');
 for(const [name,el] of [['status',status],['inventory',inventory],['result',result]])el.dataset.fishingState=name;
 status.setAttribute('role','status');result.setAttribute('aria-live','polite');
 const fields=create('dl');
 const stamina=create('output','—');stamina.dataset.fishingState='stamina';
 const meter=create('meter');meter.min=0;meter.max=200;meter.value=0;meter.hidden=true;meter.setAttribute('aria-label','Server stamina');
 for(const [label,value] of [['Status',status],['Backpack',inventory],['Result',result]]){
  const dt=create('dt',label),dd=create('dd');dd.append(value);fields.append(dt,dd);
 }
 if(movement){const dt=create('dt','Stamina'),dd=create('dd');dd.append(stamina,meter);fields.append(dt,dd)}
 const actions=create('div');actions.setAttribute('role','group');actions.setAttribute('aria-label','Fishing actions');
 const buttons=new Map();
 for(const [id,label] of Object.entries(LABELS)){
  const button=create('button',label);button.type='button';button.disabled=true;button.dataset.fishingControl=id;
  buttons.set(id,button);actions.append(button);
 }
 const leave=create('button','Leave fishing session');leave.type='button';leave.dataset.fishingControl='leave';
 const steps=create('div');steps.setAttribute('role','group');steps.setAttribute('aria-label','Bank movement');
 const directions=[['north','↑ North',0,-1,'ArrowUp'],['south','↓ South',0,1,'ArrowDown'],['west','← West',-1,0,'ArrowLeft'],['east','→ East',1,0,'ArrowRight']];
 const stepButtons=new Map(),sprintButtons=new Map();
 const sprintGroup=create('div');sprintGroup.setAttribute('role','group');sprintGroup.setAttribute('aria-label','Single sprint steps');
 if(movement){
  for(const [id,label,x,z,key] of directions){const button=create('button',label);button.type='button';button.disabled=true;button.dataset.fishingMove=id;steps.append(button);stepButtons.set(key,{button,x,z})}
  for(const [id,label,x,z] of directions){const button=create('button','Sprint '+id);button.type='button';button.disabled=true;button.dataset.fishingSprint=id;sprintGroup.append(button);sprintButtons.set(id,{button,x,z})}
  root.replaceChildren(heading,fields,actions,steps,sprintGroup,leave);
 }else root.replaceChildren(heading,fields,actions,leave);
 let disposed=false,raf=null,controller,heldKey=null,heldPointer=null;const listeners=[];
 const text=(el,s)=>{if(el.textContent!==s)el.textContent=s};
 // Keep the RAF/controller cadence, but avoid identical DOM mutations.
 const prop=(el,key,value)=>{if(el[key]!==value)el[key]=value};
 const attr=(el,key,value)=>{if(el.getAttribute(key)!==value)el.setAttribute(key,value)};
 function render(v){
  text(status,v.closed?'Session closed':v.queued?'Queued: '+v.queued:v.recoveryRequired?'Catch recovery required':
   v.phase==='bite'?'Fish biting — reel in':v.phase==='waiting'?'Waiting for bite':v.motion?(v.sprint?'Sprinting — confirming position':'Moving — confirming position'):
   v.movement&&!v.position?'Synchronizing position':v.inventory?'Ready to fish':'Synchronizing');
  text(inventory,!v.inventory?'—':v.inventory.fish.length?v.inventory.fish.map(f=>f.item+' × '+f.quantity).join(' · '):'No fish');
  if(movement){
   const projection=v.stamina;
   text(stamina,projection?projection.stamina.toFixed(1)+' / 200'+(projection.sprintExhausted?' (exhausted)':''):'—');
   prop(meter,'hidden',!projection);prop(meter,'value',projection?.stamina??0);
  }
  const c=v.catchResult;
  const errorText=v.error==='unverified-fishing-contact'?
   (v.movement&&!v.position?'Cast denied — checking your position.':'Cast denied — check your position and cast again.'):v.error;
  text(result,errorText??(c?.pending?'Catch pending':c?'Received '+c.itemId:'—'));
  // Preserve focus during queued/pending actions; disabled focused elements can
  // emit focusout and cancel the very action that disabled them.
  for(const [id,button] of buttons){
   prop(button,'disabled',v.closed);
   attr(button,'aria-disabled',String(!v.actions.includes(id)));
  }
  // Keep focus on directional controls while a movement transaction settles.
  // Native disabling a focused button causes focusout and cancels a quick tap.
  for(const {button} of stepButtons.values()){
   prop(button,'disabled',v.closed);
   attr(button,'aria-disabled',String(!v.canMove));
  }
  for(const {button} of sprintButtons.values()){
   prop(button,'disabled',v.closed);attr(button,'aria-disabled',String(!v.canSprint));
  }
  prop(leave,'disabled',v.closed);
  renderView(v);
 }
 function listen(target,name,fn){target.addEventListener(name,fn);listeners.push(()=>target.removeEventListener(name,fn))}
 function close(reason=null){
  if(disposed)return;disposed=true;
  if(raf!==null)win.cancelAnimationFrame(raf);raf=null;
  for(const remove of listeners.splice(0))remove();
  try{controller?.close(reason)}finally{onClose()}
 }
 controller=bindPrivateFishingControls({transport,render,movement});
 for(const [id,button] of buttons)listen(button,'click',()=>{if(controller.read().actions.includes(id))controller.act(id)});
 function cancelHold(){heldKey=null;heldPointer=null;controller.blur()}
 for(const {button,x,z} of stepButtons.values()){
  button.style.touchAction='none';
  // Keyboard/assistive activation still offers one discrete step.
  listen(button,'click',event=>{if(event.detail===0&&controller.read().canMove&&!heldKey&&heldPointer===null)controller.step(x,z)});
  listen(button,'pointerdown',event=>{
   if(event.button!==0||!event.isPrimary||heldPointer!==null||heldKey||!controller.read().canMove)return;
   event.preventDefault();
   if(controller.hold(x,z).ok)heldPointer=event.pointerId;
  });
 }
 for(const {button,x,z} of sprintButtons.values())listen(button,'click',()=>{if(controller.read().canSprint&&!heldKey&&heldPointer===null)controller.sprintStep(x,z)});
 if(movement){
  listen(root,'keydown',event=>{
   const d=stepButtons.get(event.key);if(!d||event.altKey||event.ctrlKey||event.metaKey)return;
   event.preventDefault();
   if(event.repeat||heldKey||heldPointer!==null)return;
   if(event.shiftKey){if(controller.read().canSprint)controller.sprintStep(d.x,d.z);return}
   if(controller.read().canMove&&controller.hold(d.x,d.z).ok)heldKey=event.key;
  });
  listen(win,'keyup',event=>{if(event.key===heldKey){heldKey=null;controller.release()}});
  listen(win,'pointerup',event=>{if(event.pointerId===heldPointer){heldPointer=null;controller.release()}});
  listen(win,'pointercancel',event=>{if(event.pointerId===heldPointer)cancelHold()});
  listen(root,'focusout',event=>{if(!root.contains(event.relatedTarget))cancelHold()});
 }
 listen(win,'blur',cancelHold);
 listen(doc,'visibilitychange',()=>{if(doc.hidden)cancelHold()});
 listen(win,'pagehide',()=>close());
 listen(leave,'click',()=>close());
 function frame(now){
  raf=null;if(disposed)return;
  if(!root.isConnected){close();return}
  try{if(!controller.frame(now)){close();return}}catch{close('Fishing session unavailable');return}
  raf=win.requestAnimationFrame(frame);
 }
 raf=win.requestAnimationFrame(frame);
 return Object.freeze({read:controller.read,close});
}
