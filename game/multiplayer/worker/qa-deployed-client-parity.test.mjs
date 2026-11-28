import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyDeployedClientParity} from './qa-deployed-client-parity.mjs';
const root='https://climboria.fun/game/';
const html='<script src="./multiplayer/client-presence.js?v=test-1"></script>';
const script=Buffer.from('/* exact published test bytes */');
const menu=Buffer.from('<main>Exact published Game menu</main>');
const response=(body,type)=>new Response(body,{headers:{'content-type':type}});
function opts(fetchImpl){return {loadHtml:async()=>html,loadScript:async()=>script,loadMenu:async()=>menu,fetchImpl}}
test('checks only exact published HTML version and script bytes with no credentials',async()=>{
 const calls=[];
 const result=await verifyDeployedClientParity(opts(async(url,init)=>{
  calls.push(url);assert.equal(init.method,'GET');assert.equal(init.redirect,'error');
  assert.equal(init.credentials,'omit');assert.equal(init.cache,'no-store');
  return url.endsWith('play.html')?response(html,'text/html; charset=utf-8'):url.endsWith('index.html')?response(menu,'text/html'):response(script,'application/javascript');
 }));
 assert.deepEqual(calls,[root+'play.html',root+'multiplayer/client-presence.js?v=test-1',root+'index.html']);
 assert.deepEqual(result,{version:'test-1',sha256:createHash('sha256').update(script).digest('hex'),htmlSha256:createHash('sha256').update(html).digest('hex'),menuSha256:createHash('sha256').update(menu).digest('hex')});
});
test('rejects stale version before requesting script',async()=>{
 let calls=0;
 await assert.rejects(verifyDeployedClientParity(opts(async()=>{calls++;return response(html.replace('test-1','old-1'),'text/html')})),/version differs/);
 assert.equal(calls,1);
});
test('rejects stale bytes despite matching script version',async()=>{
 await assert.rejects(verifyDeployedClientParity(opts(async(url)=>url.endsWith('play.html')?response(html,'text/html'):response('stale','text/javascript'))),/bytes differ/);
});
test('rejects duplicate script tags, invalid MIME and failed HTTP',async()=>{
 for(const result of [()=>response(html+html,'text/html'),()=>response(html,'application/json'),()=>new Response('error',{status:503})]){
  await assert.rejects(verifyDeployedClientParity(opts(async()=>result())));
 }
});
test('rejects streamed oversized asset and stalled request',async()=>{
 await assert.rejects(verifyDeployedClientParity(opts(async url=>url.endsWith('play.html')?response(html,'text/html'):response(Buffer.alloc(512*1024+1),'application/javascript'))),/exceeds limit/);
 await assert.rejects(verifyDeployedClientParity({...opts(()=>new Promise(()=>{})),deadlineMs:10}),/deadline exceeded/);
});

test('rejects outdated inline mobile controls despite matching presence script version',async()=>{
 let calls=0;
 await assert.rejects(verifyDeployedClientParity(opts(async()=>{
  calls++;return response(html+'<!-- stale inline gameplay -->','text/html');
 })),/HTML bytes differ/);
 assert.equal(calls,1,'reject stale HTML before requesting presence script');
});

test('rejects stale hero menu even when published gameplay HTML and presence are exact',async()=>{
 const calls=[];
 await assert.rejects(verifyDeployedClientParity(opts(async url=>{
  calls.push(url);return url.endsWith('play.html')?response(html,'text/html'):url.endsWith('index.html')?response('stale hero menu','text/html'):response(script,'application/javascript');
 })),/menu bytes differ/);
 assert.equal(calls.at(-1),root+'index.html');
});
test('rejects invalid MIME, redirects and oversized menu rather than accepting a fallback',async()=>{
 for(const bad of [()=>response(menu,'application/json'),()=>Response.redirect(root+'play.html',302),()=>response(Buffer.alloc(1024*1024+1),'text/html')]){
  await assert.rejects(verifyDeployedClientParity(opts(async url=>url.endsWith('play.html')?response(html,'text/html'):url.endsWith('index.html')?bad():response(script,'application/javascript'))));
 }
});

test('published gameplay and presence reject a redirected success even when returned bytes match',async()=>{
 for(const target of ['play.html','client-presence.js?v=test-1']){
  await assert.rejects(verifyDeployedClientParity(opts(async url=>{
   const body=url.endsWith('play.html')?html:url.endsWith('index.html')?menu:script;
   const type=url.endsWith('.html')?'text/html':'application/javascript';
   const res=response(body,type);
   if(url.endsWith(target))Object.defineProperty(res,'redirected',{value:true});
   return res;
  })),/unavailable/);
 }
});
test('a stalled published presence body cannot hang release verification',async()=>{
 let signal;
 const hanging=new ReadableStream({pull(){return new Promise(()=>{})}});
 await assert.rejects(verifyDeployedClientParity({...opts(async(url,init)=>{
  if(url.endsWith('play.html'))return response(html,'text/html');
  signal=init.signal;
  return new Response(hanging,{headers:{'content-type':'application/javascript'}});
 }),deadlineMs:100}),/deadline exceeded/);
 assert.equal(signal?.aborted,true);
});

test('matching published presence bytes at a different response URL are rejected before menu lookup',async()=>{
 const calls=[];
 await assert.rejects(verifyDeployedClientParity(opts(async url=>{
  calls.push(url);
  if(url.endsWith('play.html'))return response(html,'text/html');
  const res=response(script,'application/javascript');
  Object.defineProperty(res,'url',{value:root+'multiplayer/client-presence.js?v=stale'});
  return res;
 })),/unavailable/);
 assert.equal(calls.length,2);
});


test('checks the exact versioned save adapter and module required by the authored gear menu',async()=>{
 const authoredHtml=html+'<script src="/game-save.js?v=utility-1"></script>';
 const authoredMenu=Buffer.from("<script>import('./modern-gear.mjs')</script>");
 const save=Buffer.from('/* production save adapter */');
 const catalog=Buffer.from('export const MODERN_ITEMS=[]');
 const urls=[];
 const results=await verifyDeployedClientParity({
  ...opts(async url=>{
   urls.push(url);
   if(url.endsWith('play.html'))return response(authoredHtml,'text/html');
   if(url.endsWith('index.html'))return response(authoredMenu,'text/html');
   if(url.endsWith('game-save.js?v=utility-1'))return response(save,'text/javascript');
   if(url.endsWith('modern-gear.mjs'))return response(catalog,'application/javascript');
   return response(script,'application/javascript');
  }),
  loadHtml:()=>authoredHtml,loadMenu:()=>authoredMenu,loadSave:()=>save,loadCatalog:()=>catalog,
 });
 assert.deepEqual(urls.slice(-2),['https://climboria.fun/game-save.js?v=utility-1',root+'modern-gear.mjs']);
 assert.equal(results.saveSha256,createHash('sha256').update(save).digest('hex'));
 assert.equal(results.catalogSha256,createHash('sha256').update(catalog).digest('hex'));
});

test('rejects stale or wrongly served extra modules after HTML parity',async()=>{
 const authoredMenu=Buffer.from("<script>import('./modern-gear.mjs')</script>");
 for(const served of [response('stale module','application/javascript'),response('expected','text/html')]){
  await assert.rejects(verifyDeployedClientParity({
   ...opts(async url=>url.endsWith('play.html')?response(html,'text/html'):
    url.endsWith('index.html')?response(authoredMenu,'text/html'):url.endsWith('modern-gear.mjs')?served:
    response(script,'application/javascript')),
   loadMenu:()=>authoredMenu,loadCatalog:()=>Buffer.from('expected'),
  }),/gear catalog bytes differ|content type/);
 }
});
