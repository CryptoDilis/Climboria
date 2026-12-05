// CI-only TLS host, never deployed. No real provider or production data.
import {createFishingPreviewWorker} from '../../game/multiplayer/worker/fishing-preview-worker.mjs';
export {FishingPreviewRoom} from '../../game/multiplayer/worker/fishing-preview-worker.mjs';
const HOST='https://game-fishing-preview.climboria.fun';
const A='f3ead054-abb4-47ba-b311-5aa7fe483f10',B='2790d4fe-1a26-4f5c-96d2-9a0fbcfb3021';
const identities=Object.freeze({
 'Bearer fixture.registered.a':{id:A,is_anonymous:false,app_metadata:{provider:'email'}},
 'Bearer fixture.registered.b':{id:B,is_anonymous:false,app_metadata:{provider:'email'}},
 'Bearer fixture.guest':{id:A,is_anonymous:true},
 'Bearer fixture.unlisted':{id:'00000000-0000-4000-8000-000000000000',is_anonymous:false}
});
const worker=createFishingPreviewWorker({fetchUser:async(url,options)=>{
 if(url!=='https://unadepiwbovblkfjlksk.supabase.co/auth/v1/user'||options.redirect!=='error'||
    options.headers.apikey!=='fixture-key-1234567890'||!Object.hasOwn(identities,options.headers.Authorization))
  return new Response(null,{status:401});
 return Response.json(identities[options.headers.Authorization]);
}});
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(env.FISHING_BROWSER_CI!=='true'||url.origin!==HOST||url.search)return new Response(null,{status:404});
 if(url.pathname==='/ticket'||url.pathname==='/ws')return worker.fetch(req,env);
 if(req.method!=='GET')return new Response(null,{status:404});
 const assets=JSON.parse(env.CI_ASSETS);
 if(!Object.hasOwn(assets,url.pathname))return new Response(null,{status:404});
 const [type,body]=assets[url.pathname];
 return new Response(body,{headers:{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self' wss://game-fishing-preview.climboria.fun blob:; img-src 'self' blob: data:; worker-src blob:; base-uri 'none'; frame-ancestors 'none'"}});
}};
