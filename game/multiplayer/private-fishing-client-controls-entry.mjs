import {connectPrivateFishingPreview} from './private-fishing-client-controls-admission.mjs';
import {mountPrivateFishingPanel} from './private-fishing-client-controls-panel.mjs';

// One dedicated fixed-bank panel owns its admitted transport until exit.
// Abort may be bound to logout or navigation by the trusted host.
const active=new WeakSet();
export async function openPrivateFishingPanel({root,getAccessToken,signal,timeoutMs}={}){
 if((signal!==undefined&&!(signal instanceof AbortSignal))||!root||typeof root!=='object'||!root.isConnected||active.has(root))
  throw Error('Dedicated connected fishing panel required');
 active.add(root);
 let transport,panel,closed=false;
 const close=()=>{
  if(closed)return;closed=true;
  signal?.removeEventListener('abort',close);
  try{panel?.close()}finally{
   try{transport?.close()}finally{active.delete(root)}
  }
 };
 try{
  transport=await connectPrivateFishingPreview({getAccessToken,signal,timeoutMs});
  if(signal?.aborted||!root.isConnected)throw Error('Fishing panel cancelled');
  panel=mountPrivateFishingPanel({root,transport,onClose:close});
  signal?.addEventListener('abort',close,{once:true});
  if(signal?.aborted){close();throw Error('Fishing panel cancelled')}
  return Object.freeze({read:panel.read,close});
 }catch(error){close();throw error}
}
