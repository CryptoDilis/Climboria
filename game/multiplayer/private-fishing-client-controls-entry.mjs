import {connectPrivateFishingPreview} from './private-fishing-client-controls-admission.mjs';
import {createPrivateFishingLine} from './private-fishing-line-visual.mjs';
import {createPrivateFishingRod} from './private-fishing-rod-visual.mjs';
import {createPrivateFishingBank} from './private-fishing-bank-scene.mjs';
import {createPrivateFishingCharacter} from './private-fishing-client-controls-character.mjs';
import {mountPrivateFishingPanel} from './private-fishing-client-controls-panel.mjs';

// One dedicated fixed-bank panel owns its admitted transport until exit.
// Abort may be bound to logout or navigation by the trusted host.
const active=new WeakSet(),activeScenes=new WeakSet(),activeCharacters=new WeakSet();
export async function openPrivateFishingPanel({root,getAccessToken,signal,timeoutMs,visual=null,movement=false}={}){
 if(typeof movement!=='boolean'||(signal!==undefined&&!(signal instanceof AbortSignal))||!root||typeof root!=='object'||!root.isConnected||active.has(root))
  throw Error('Dedicated connected fishing panel required');
 if(visual!==null&&(typeof visual?.scene?.add!=='function'||typeof visual.scene.remove!=='function'||visual.character?.parent!==null||typeof visual.draw!=='function'||activeScenes.has(visual.scene)||activeCharacters.has(visual.character)))
  throw Error('Dedicated unattached fishing character and scene required');
 active.add(root);
 if(visual){activeScenes.add(visual.scene);activeCharacters.add(visual.character)}
 let transport,panel,projection,bank,rod,line,attached=false,closed=false;
 function detachVisual(){
  try{line?.close()}finally{try{rod?.close()}finally{try{if(attached){attached=false;visual.scene.remove(visual.character)}}finally{bank?.close()}}}
 }
 const close=()=>{
  if(closed)return;closed=true;
  signal?.removeEventListener('abort',close);
  try{panel?.close()}finally{
   try{transport?.close()}finally{
    try{projection?.close()}finally{
     try{detachVisual()}finally{
      active.delete(root);if(visual){activeScenes.delete(visual.scene);activeCharacters.delete(visual.character)}
     }
    }
   }
  }
 };
 try{
  transport=await connectPrivateFishingPreview({getAccessToken,signal,timeoutMs});
  if(signal?.aborted||!root.isConnected)throw Error('Fishing panel cancelled');
  if(visual){
   projection=createPrivateFishingCharacter({...visual,position:transport.initialPosition,site:transport.site});
   rod=createPrivateFishingRod(visual);
   line=createPrivateFishingLine({...visual,site:transport.site});
   bank=createPrivateFishingBank({T:visual.T,site:transport.site});
   visual.scene.add(bank.group);
   visual.scene.add(visual.character);attached=true;
  }
  panel=mountPrivateFishingPanel({root,transport,movement,onClose:close,renderView(view){
   if(!projection)return;
   projection.frame(view,performance.now());
   if(view.closed)detachVisual();
   else{
    const fishing=projection.audit().visible&&['waiting','bite'].includes(view.phase);
    const reeling=projection.audit().visible&&projection.audit().clipName==='NPC_BankReel';
    rod.frame(fishing||reeling);
    line.frame(fishing?rod.worldTip():null);
   }
   visual.draw(Object.freeze({view,character:projection.audit()}));
  }});
  signal?.addEventListener('abort',close,{once:true});
  if(signal?.aborted){close();throw Error('Fishing panel cancelled')}
  return Object.freeze({read:panel.read,close,audit:()=>projection?.audit()??null});
 }catch(error){close();throw error}
}
