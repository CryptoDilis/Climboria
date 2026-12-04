// CI-only native HTTPS browser host. Never deploy. The local TLS listener
// serves a fixed fixture and invokes the actual protected Worker.
import {createResourcePreviewWorker} from '../../game/multiplayer/worker/resource-preview-worker.mjs';
export {ResourcePreviewRoom} from '../../game/multiplayer/worker/resource-preview-worker.mjs';
const ORIGIN='https://game-resource-preview.climboria.fun';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const worker=createResourcePreviewWorker({fetchUser:async(url,options)=>{
 if(url!=='https://unadepiwbovblkfjlksk.supabase.co/auth/v1/user'||options.redirect!=='error'||options.headers.apikey!=='fixture-key-1234567890')return new Response(null,{status:403});
 const identity={
  'Bearer fixture.registered.a':{id:A,is_anonymous:false,app_metadata:{provider:'email'}},
  'Bearer fixture.registered.b':{id:B,is_anonymous:false,app_metadata:{provider:'email'}},
  'Bearer fixture.guest':{id:A,is_anonymous:true},
  'Bearer fixture.unlisted':{id:'00000000-0000-4000-8000-000000000000',is_anonymous:false}
 }[options.headers.Authorization];
 return identity?Response.json(identity):new Response(null,{status:401});
}});
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(env.RESOURCE_BROWSER_CI!=='true'||url.origin!==ORIGIN||url.search)
  return new Response(null,{status:404});
 if(url.pathname==='/ticket'||url.pathname==='/ws')return worker.fetch(req,env);
 if(req.method!=='GET')return new Response(null,{status:404});
 const assets={
  '/__resource_browser_ci__':['text/html; charset=utf-8',env.CI_PAGE],
  '/__resource_observer_ci__':['text/html; charset=utf-8',env.CI_OBSERVER],
  '/game/multiplayer/private-resource-client-transport.mjs':['text/javascript',env.CI_TRANSPORT],
  '/game/multiplayer/private-resource-client-controls.mjs':['text/javascript',env.CI_CONTROLS],
  '/game/multiplayer/private-resource-client-controls-panel.mjs':['text/javascript',env.CI_PANEL],
  '/game/multiplayer/private-resource-client-controls-projection.mjs':['text/javascript',env.CI_PROJECTION],
  '/game/multiplayer/private-resource-client-controls-scenery.mjs':['text/javascript',env.CI_SCENERY],
  '/game/multiplayer/jarrell-terrain-reference.mjs':['text/javascript',env.CI_TERRAIN],
  '/game/multiplayer/private-resource-client-controls-animation.mjs':['text/javascript',env.CI_ANIMATION],
  '/game/multiplayer/private-resource-client-controls-scene.mjs':['text/javascript',env.CI_SCENE],
  '/game/multiplayer/private-resource-client-controls-admission.mjs':['text/javascript',env.CI_ADMISSION],
  '/game/multiplayer/private-game-preview-admission.mjs':['text/javascript',env.CI_SHARED_ADMISSION],
  '/game/multiplayer/private-resource-client-controls-entry.mjs':['text/javascript',env.CI_ENTRY],
  '/game/npc/npc-activity-clips.mjs':['text/javascript',env.CI_ACTIVITY_CLIPS],
 };
 if(Object.hasOwn(assets,url.pathname)){
  const [type,body]=assets[url.pathname];
  if(typeof body!=='string')return new Response(null,{status:404});
  return new Response(body,{headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss://game-resource-preview.climboria.fun blob:; img-src 'self' blob: data:; worker-src blob:; base-uri 'none'; frame-ancestors 'none'"}});
 }
 return new Response(null,{status:404});
}};
