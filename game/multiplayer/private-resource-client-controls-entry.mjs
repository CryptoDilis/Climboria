import {connectPrivateResourcePreview} from './private-resource-client-controls-admission.mjs';
import {mountPrivateResourceScene} from './private-resource-client-controls-scene.mjs';

// Protected host entry point. The caller owns its dedicated renderer,
// character asset and existing registered-session token provider.
export async function openPrivateResourceScene({getAccessToken,signal,timeoutMs,...sceneOptions}={}){
 const transport=await connectPrivateResourcePreview({getAccessToken,signal,timeoutMs});
 let scene;
 const close=()=>{
  signal?.removeEventListener('abort',close);
  try{scene?.close()}finally{transport.close()}
 };
 try{
  if(signal?.aborted)throw Error('Resource scene cancelled');
  const draw=sceneOptions.draw;
  if(typeof draw!=='function')throw Error('Dedicated resource renderer required');
  scene=mountPrivateResourceScene({...sceneOptions,transport,draw(packet){
   if(packet.view.closed)signal?.removeEventListener('abort',close);
   draw(packet);
  }});
  signal?.addEventListener('abort',close,{once:true});
  if(signal?.aborted){close();throw Error('Resource scene cancelled')}
  return Object.freeze({...scene,close});
 }catch(error){close();throw error}
}
