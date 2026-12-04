// CI-only native browser host. Never deploy. Only loopback, a fixed fixture
// page and its fixed client modules are exposed. Tickets stay DO-internal.
export {ResourcePreviewRoom} from '../../game/multiplayer/worker/resource-preview-worker.mjs';
const ORIGIN='http://127.0.0.1:4178',INTERNAL='https://resource-preview.internal';
const PROTOCOL='climboria-resource-preview-v1';
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(env.RESOURCE_BROWSER_CI!=='true'||url.origin!==ORIGIN||req.method!=='GET'||url.search)
  return new Response(null,{status:404});
 const assets={
  '/__resource_browser_ci__':['text/html; charset=utf-8',env.CI_PAGE],
  '/game/multiplayer/private-resource-client-transport.mjs':['text/javascript',env.CI_TRANSPORT],
  '/game/multiplayer/private-resource-client-controls.mjs':['text/javascript',env.CI_CONTROLS],
  '/game/multiplayer/private-resource-client-controls-panel.mjs':['text/javascript',env.CI_PANEL],
  '/game/multiplayer/private-resource-client-controls-projection.mjs':['text/javascript',env.CI_PROJECTION],
  '/game/multiplayer/private-resource-client-controls-scenery.mjs':['text/javascript',env.CI_SCENERY],
  '/game/multiplayer/jarrell-terrain-reference.mjs':['text/javascript',env.CI_TERRAIN],
  '/game/multiplayer/private-resource-client-controls-animation.mjs':['text/javascript',env.CI_ANIMATION],
  '/game/multiplayer/private-resource-client-controls-scene.mjs':['text/javascript',env.CI_SCENE],
  '/game/npc/npc-activity-clips.mjs':['text/javascript',env.CI_ACTIVITY_CLIPS],
 };
 if(Object.hasOwn(assets,url.pathname)){
  const [type,body]=assets[url.pathname];
  if(typeof body!=='string')return new Response(null,{status:404});
  return new Response(body,{headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
   'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:4178 blob:; img-src 'self' blob: data:; worker-src blob:; base-uri 'none'; frame-ancestors 'none'"}});
 }
 if(url.pathname!=='/ws'||req.headers.get('Origin')!==ORIGIN||req.headers.get('Upgrade')?.toLowerCase()!=='websocket')
  return new Response(null,{status:404});
 const protocols=(req.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(s=>s.trim());
 if(protocols.length!==2||protocols[0]!==PROTOCOL||!/^t-[a-f0-9]{64}$/.test(protocols[1]))
  return new Response(null,{status:401});
 const headers=new Headers(req.headers);headers.set('Sec-WebSocket-Protocol',protocols.join(','));
 const stub=env.RESOURCE_PREVIEW_ROOMS.get(env.RESOURCE_PREVIEW_ROOMS.idFromName('resource-preview-v1'));
 // The isolated resource DO requires its exact internal origin.
 return stub.fetch(new Request(INTERNAL+'/ws',{method:'GET',headers}));
}};
