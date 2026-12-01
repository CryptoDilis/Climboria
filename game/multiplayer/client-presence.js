/* Climboria GAME ONLY. Authenticated remote-presence transport.
 * Public registered-only pilot is controlled by client-config.json.
 * Never fabricates players, combat damage, loot, wallets or inventory claims.
 */
(async function(){
 'use strict';
 const doc=document.documentElement;
 let badge=null;
 if(window.__climboriaGuestMode===true){
  // Guest play is single-player only: no tickets, WSS, authenticated room
  // presence or global World Chat until a real registered account signs in.
  showStatus('guest','GUEST EXPLORER · SIGN IN FOR MULTIPLAYER CHAT');
  return;
 }
 showStatus('checking','MULTIPLAYER · CHECKING SERVER');
 // Transient CDN/network failures must not strand an otherwise healthy Game.
 // Bound fetch AND JSON parsing; retry slowly until a valid config arrives or
 // the page is left. Never assume a room exists or enable one on failed reads.
 let config,configCancelled=false;
 window.addEventListener('pagehide',()=>{configCancelled=true},{once:true});
 for(let attempt=0;!configCancelled;attempt++){
  const abort=new AbortController();
  let deadlineTimer;
  try{
   const work=(async()=>{
    const res=await fetch('./multiplayer/client-config.json',{
     cache:'no-store',signal:abort.signal
    });
    if(!res.ok)throw Error('Game multiplayer config unavailable');
    return res.json();
   })();
   const deadline=new Promise((_,reject)=>{
    deadlineTimer=setTimeout(()=>{
     abort.abort();
     reject(Error('Game multiplayer config deadline expired'));
    },8000);
   });
   config=await Promise.race([work,deadline]);
   break;
  }catch{
   clearTimeout(deadlineTimer);
   showStatus('config-unavailable','MULTIPLAYER · ROOM SETTINGS UNAVAILABLE · RETRYING');
   await new Promise(resolve=>setTimeout(resolve,attempt<2?600:3000));
  }finally{clearTimeout(deadlineTimer)}
 }
 if(configCancelled)return;
 if(config?.schema!==1){
  showStatus('config-unavailable','MULTIPLAYER · SETTINGS UNAVAILABLE · RELOAD');
  return;
 }
 if(config?.enabled!==true){
  showStatus('disabled','MULTIPLAYER · CURRENTLY OFFLINE');
  return;
 }
 let base;
 try{
  base=new URL(config.endpoint);
  if(base.protocol!=='https:'||base.hostname!=='rooms.climboria.fun'||base.pathname!=='/'||base.username||base.password||base.port)
   throw Error('Unapproved game room endpoint');
 }catch{showStatus('bad-config','MULTIPLAYER · INVALID ROOM SETTINGS');return}
 // Game and Supabase are loaded by separate scripts. A slow provider/CDN or
 // 3D boot must not permanently skip multiplayer for this entire page load.
 // Retry only approved first-party dependencies; never generate a fake peer.
 const dependencies=()=>{
  const auth=window.__CLIMBORIA_GAME_SAVE_CLIENT;
  const renderer=window.__CLIMBORIA_GAME_PEERS;
  const world=window.__climboriaJarrellsPeak;
  return auth?.auth?.getSession&&auth.auth.onAuthStateChange&&
   renderer?.add&&renderer?.remove&&world?.player
   ?{auth,renderer,world}:null;
 };
 let readyClients=dependencies();
 if(!readyClients){
  showStatus('starting','MULTIPLAYER · LOADING GAME & LOGIN');
  let cancelled=false;
  window.addEventListener('pagehide',()=>{cancelled=true},{once:true});
  // Slow Android/WebGL/CDN starts can exceed 30s. Do not permanently
  // disable real room and World Chat after a timer if dependencies arrive
  // later. Back off to one inexpensive read every 3s while this page lives.
  for(let attempt=0;!readyClients&&!cancelled;attempt++){
   if(attempt===60)
    showStatus('slow-start','MULTIPLAYER · STILL LOADING GAME & LOGIN · RETRYING');
   await new Promise(resolve=>setTimeout(resolve,attempt<60?500:3000));
   if(cancelled)return;
   readyClients=dependencies();
  }
  if(cancelled)return;
 }
 const {auth,renderer,world}=readyClients;
 let socket=null,disposed=false,reconnect=null,movement=null,clientUser=null,selfId=null;
 let connecting=false,connectEpoch=0,authSubscription=null,spawnConfirmed=false,encumbranceAdvertised=false;
 let sameAccountInUse=false,waitForVoluntarySpawn=false;
 let admissionTimer=null,retryFailures=0;
 let sessionLookupCancel=null,ticketLookupCancel=null;
 const known=new Map(),validId=x=>typeof x==='string'&&/^s_[a-f0-9]{32}$/.test(x);
 const validPosition=p=>p&&['x','y','z'].every(k=>typeof p[k]==='number'&&Number.isFinite(p[k])&&Math.abs(p[k])<50000);
 const validPlayer=p=>p&&validId(p.id)&&typeof p.name==='string'&&/^[A-Za-z0-9 _-]{2,24}$/.test(p.name)
  &&['Adventurer','Jarrell','Lheiz'].includes(p.model)&&validPosition(p.position);
 // World Chat never appears without a verified room welcome. Messages are
 // plain text, room-scoped, short-lived in the DOM and never stored locally.
 let chatPreference=true;try{chatPreference=localStorage.getItem('climboria-world-chat-visible-v1')!=='false'}catch(_){}
 let chatUi=null,chatExpanded=false,pendingWorldChat=null,worldChatSequence=0,chatMode='world-chat',nearbyChatReady=false;
 // Separate NPC event stream; never admit NPCs to the real player roster.
 const npcNames=new Map([['aurelion','Aurelion'],['kaelvex','KaelVex'],['thornevale','Thornevale'],['vengeancepeak','VengeancePeak'],['zevransol','ZevranSol']].map(([slug,name])=>['npc:jarrell-peak:'+slug,name+' [NPC]']));
 let npcChatReady=false,npcMuted=false,npcStream=null,npcSequence=0;
 function updateNpcChatControl(){
  if(!chatUi?.npcMute)return;
  chatUi.npcMute.style.display=npcChatReady?'inline-block':'none';
  chatUi.npcMute.textContent=npcMuted?'UNMUTE NPCs':'MUTE NPCs';
  chatUi.npcMute.setAttribute('aria-pressed',String(npcMuted));
 }
 function appendNpcWorldChat(msg){
  if(!spawnConfirmed||!npcChatReady||!chatUi||msg.kind!=='npc'||!npcNames.has(msg.npcId)||npcNames.get(msg.npcId)!==msg.name||
     !npcNames.has(msg.targetNpcId)||msg.targetNpcId===msg.npcId||typeof msg.messageId!=='string'||
     typeof msg.text!=='string'||!msg.text.trim()||[...msg.text].length>160||new TextEncoder().encode(msg.text).byteLength>384||
     /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(msg.text)||
     !Number.isSafeInteger(msg.at)||msg.at<0)return;
  const match=/^npc-chat:([a-zA-Z0-9_-]{1,48}):([1-9][0-9]{0,14})$/.exec(msg.messageId);
  if(!match)return;
  const seq=Number(match[2]);
  if(!Number.isSafeInteger(seq)||seq<=npcSequence||(npcStream!==null&&npcStream!==match[1]))return;
  if(msg.replyTo!==null){
   if(typeof msg.replyTo!=='string')return;
   const reply=/^npc-chat:([a-zA-Z0-9_-]{1,48}):([1-9][0-9]{0,14})$/.exec(msg.replyTo);
   if(!reply||reply[1]!==match[1]||Number(reply[2])>=seq)return;
  }
  // Consume even muted events so unmuting cannot replay a suppressed message.
  npcStream=match[1];npcSequence=seq;
  if(npcMuted)return;
  const line=document.createElement('div');
  line.style.cssText='padding:5px 0;border-bottom:1px solid #d8b46b25;white-space:pre-wrap;overflow-wrap:anywhere;color:#dcae39';
  line.setAttribute('data-chat-kind','npc');
  line.textContent=msg.name+': '+msg.text;
  const entries=Array.from(chatUi.log.children);
  if(entries.length>=40)chatUi.log.replaceChildren(...entries.slice(-39));
  chatUi.log.appendChild(line);chatUi.log.scrollTop=chatUi.log.scrollHeight;
  // Never acknowledge a human send, erase a draft, or invoke peer rendering.
 }
 function clearPendingWorldChat(){
  if(pendingWorldChat?.timeout)clearTimeout(pendingWorldChat.timeout);
  pendingWorldChat=null;
 }
 function renderChatCount(){
  if(chatUi){
   chatUi.count.textContent=chatMode==='nearby-chat'?'NEARBY CHAT · 20m':'WORLD CHAT';
   if(chatUi.channel){
    chatUi.channel.disabled=!nearbyChatReady;
    chatUi.channel.textContent=nearbyChatReady?(chatMode==='nearby-chat'?'WORLD':'NEARBY'):'NEARBY · UPDATING';
    chatUi.channel.title=nearbyChatReady?'Switch between World Chat and Nearby Chat':
     'Nearby Chat requires the updated Game room server; World Chat still works';
    chatUi.channel.style.opacity=nearbyChatReady?'1':'.55';
   }
  }
 }
 function clearWorldChatUi(){
  chatExpanded=false;chatMode='world-chat';nearbyChatReady=false;
  npcChatReady=false;npcStream=null;npcSequence=0;updateNpcChatControl();
  // Clear drafts on sign-out/disconnect to avoid leaking text between
  // authenticated accounts or reviving messages after room reconnection.
  clearPendingWorldChat();
  if(!chatUi)return;
  chatUi.toggle.style.display='none';chatUi.toggle.setAttribute('data-chat-unavailable','true');const fallback=document.getElementById?.('game-chat-unavailable');if(fallback)fallback.hidden=false;
  chatUi.toggle.setAttribute('aria-expanded','false');
  chatUi.panel.style.display='none';
  chatUi.log.replaceChildren();
  chatUi.input.value='';
  chatUi.notice.textContent='';
 }
 function appendWorldChat(msg){
  if(!chatUi||!validId(msg.id)||!(msg.id===selfId||known.has(msg.id))||
     typeof msg.name!=='string'||!(/^[A-Za-z0-9 _-]{2,24}$/.test(msg.name))||
     typeof msg.text!=='string'||![...msg.text].length||[...msg.text].length>160||
     typeof msg.at!=='number'||!Number.isFinite(msg.at))return;
  const line=document.createElement('div');
  line.style.cssText='padding:5px 0;border-bottom:1px solid #d8b46b25;white-space:pre-wrap;overflow-wrap:anywhere';
  line.textContent=msg.name+(msg.type==='nearby-chat'?' [nearby]':'')+': '+msg.text;
  if(msg.type==='nearby-chat'&&msg.id!==selfId)renderer.speak?.(msg.id,msg.text);
  const entries=Array.from(chatUi.log.children);
  if(entries.length>=40)chatUi.log.replaceChildren(...entries.slice(-39));
  chatUi.log.appendChild(line);
  chatUi.log.scrollTop=chatUi.log.scrollHeight;
  // Only the authoritative server echo from our own room identity confirms
  // delivery. Never erase a draft merely because WebSocket.send succeeded,
  // or because another explorer spoke while our message is pending.
  if(pendingWorldChat && msg.id===selfId &&
     msg.chatSeq===pendingWorldChat.chatSeq && msg.text===pendingWorldChat.text&&
     msg.type===pendingWorldChat.mode){
   const confirmed=pendingWorldChat;
   clearPendingWorldChat();
   if(String(chatUi.input.value||'').trim().normalize('NFC')===confirmed.text)
    chatUi.input.value='';
   chatUi.notice.textContent='';
  }else if(!pendingWorldChat){
   chatUi.notice.textContent='';
  }
 }
 function sendWorldChat(){
  if(!chatUi||!selfId||!spawnConfirmed||(chatMode==='nearby-chat'&&!nearbyChatReady))return;
  if(pendingWorldChat){
   chatUi.notice.textContent='Waiting for the server to confirm the previous message.';
   return;
  }
  // Match the trusted room's Unicode normalization, control-character
  // rejection and 384-byte UTF-8 budget before clearing the input.
  // Otherwise a message that looks <=160 characters could be rejected
  // server-side after the explorer has already lost their typed text.
  const text=String(chatUi.input.value||'').trim().normalize('NFC');
  const forbidden=/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
  if(!text||[...text].length>160||forbidden.test(text)||
     new TextEncoder().encode(text).byteLength>384){
   chatUi.notice.textContent='Use 1–160 readable characters (max 384 UTF-8 bytes).';
   return;
  }
  // Match only an echo carrying this exact request sequence. Text and self ID
  // alone are insufficient: a late echo after an 8-second timeout could
  // otherwise falsely acknowledge a new retry of identical text.
  worldChatSequence=worldChatSequence>=2147483647?1:worldChatSequence+1;
  const chatSeq=worldChatSequence;
  if(send({type:chatMode,text,chatSeq})){
   const pending={text,chatSeq,mode:chatMode,timeout:null};
   pendingWorldChat=pending;
   chatUi.notice.textContent='Sending… awaiting room confirmation';
   // The room normally sends either a broadcast echo or an explicit reject.
   // Avoid locking the compose box forever if the server never responds.
   // Do not automatically resend: late echoes could otherwise duplicate chat.
   pending.timeout=setTimeout(()=>{
    if(pendingWorldChat!==pending)return;
    pendingWorldChat=null;
    if(chatUi)chatUi.notice.textContent=
     'Not confirmed. Check the transcript before sending again.';
   },8000);
  }else chatUi.notice.textContent='Not connected. Message not sent.';
 }
 function ensureWorldChatUi(){
  if(!chatUi){
   const mobile=!!document.body.classList?.contains?.('mobile-device');
   const toggle=document.createElement('button'),panel=document.createElement('section');
   const count=document.createElement('div'),log=document.createElement('div');
   const controls=document.createElement('div'),input=document.createElement('input');
   const sendButton=document.createElement('button'),channelButton=document.createElement('button'),notice=document.createElement('div');
   toggle.id='climboria-world-chat-toggle';toggle.textContent='HIDE CHAT';
   toggle.setAttribute('aria-label','Toggle World Chat');
   toggle.setAttribute('aria-controls','climboria-world-chat-panel');
   toggle.setAttribute('aria-expanded','false');
   toggle.style.cssText='position:fixed;left:10px;z-index:1300;padding:8px 11px;border:1px solid #d8b46b;border-radius:9px;background:#101925f2;color:#f5bf36;font:800 11px system-ui;cursor:pointer;touch-action:manipulation;'+
    'bottom:18px;';
   panel.id='climboria-world-chat-panel';
   panel.style.cssText='position:fixed;left:10px;z-index:1300;width:min(270px,calc(100vw - 20px));max-height:39dvh;display:block;padding:8px;border:1px solid #d8b46b99;border-radius:10px;background:#070c14e9;color:#f5bf36;font:600 11px system-ui;box-shadow:0 8px 20px #0009;touch-action:auto;'+
    'bottom:54px;';
   count.id='climboria-world-chat-title';log.id='climboria-world-chat-log';
   controls.id='climboria-world-chat-controls';notice.id='climboria-world-chat-notice';
   panel.setAttribute('aria-labelledby',count.id);
   count.style.cssText='font-weight:800;letter-spacing:.05em;margin-bottom:6px';
   log.style.cssText='height:76px;max-height:17dvh;overflow-y:auto;overscroll-behavior:contain;font:11px/1.4 system-ui';
   log.setAttribute('role','log');log.setAttribute('aria-live','polite');
   controls.style.cssText='display:flex;gap:6px;margin-top:9px';
   input.type='text';input.maxLength=160;input.placeholder=mobile?'Message…':'Message all explorers';
   if(mobile)input.setAttribute('enterkeyhint','send');
   input.setAttribute('aria-label','World Chat message');
   input.style.cssText='flex:1;min-width:0;padding:8px;border:1px solid #d8b46b88;border-radius:6px;background:#111c29;color:#fff;font:12px system-ui;touch-action:auto';
   sendButton.type='button';sendButton.textContent='SEND';
   channelButton.type='button';channelButton.textContent='NEARBY';
   channelButton.setAttribute('aria-label','Switch between World Chat and Nearby Chat');
   channelButton.style.cssText='padding:8px;border:1px solid #d8b46b88;border-radius:6px;background:#111c29;color:#f5bf36;font:800 10px system-ui;cursor:pointer';
   channelButton.addEventListener('click',()=>{
    if(!nearbyChatReady)return;
    if(pendingWorldChat){notice.textContent='Wait for message confirmation before switching channels.';return;}
    chatMode=chatMode==='world-chat'?'nearby-chat':'world-chat';
    renderChatCount();
   });
   sendButton.style.cssText='padding:8px;border:1px solid #d8b46b;border-radius:6px;background:#293547;color:#f5bf36;font:800 11px system-ui;cursor:pointer';
   notice.style.cssText='min-height:14px;margin-top:5px;font:10px system-ui;color:#efb72e';
   input.addEventListener('keydown',e=>{
    e.stopPropagation();
    // Enter during an IME composition selects a candidate, not a chat send.
    // keyCode 229 covers browsers reporting composition without isComposing.
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==='Enter'){e.preventDefault();sendWorldChat()}
   });
   sendButton.addEventListener('click',sendWorldChat);
   toggle.addEventListener('click',()=>{
    chatExpanded=!chatExpanded;chatPreference=chatExpanded;try{localStorage.setItem('climboria-world-chat-visible-v1',String(chatPreference))}catch(_){}
    panel.style.display=chatExpanded?'block':'none';
    toggle.setAttribute('aria-expanded',String(chatExpanded));
    toggle.textContent=chatExpanded?'HIDE CHAT':'SHOW CHAT';
    renderChatCount();
   });
   // Mobile map/joystick gestures must not also move the player's avatar
   // when an explorer scrolls their World Chat transcript.
   panel.addEventListener('touchstart',e=>e.stopPropagation(),{passive:true});
   panel.addEventListener('touchmove',e=>e.stopPropagation(),{passive:true});
   controls.appendChild(input);controls.appendChild(sendButton);controls.appendChild(channelButton);
   panel.appendChild(count);panel.appendChild(log);panel.appendChild(controls);panel.appendChild(notice);
   const host=document.getElementById?.('game-chat-toggle-host');(host||document.body).appendChild(toggle);document.body.appendChild(panel);panel.addEventListener('pointerdown',e=>e.stopPropagation());panel.addEventListener('click',e=>e.stopPropagation());
   const npcMute=document.createElement('button');
   npcMute.id='climboria-npc-chat-mute';npcMute.type='button';npcMute.style.cssText='display:none;margin-top:4px;padding:5px 8px;border:1px solid #d8b46b88;border-radius:6px;background:#111c29;color:#f5bf36;font:700 10px system-ui;cursor:pointer';
   npcMute.setAttribute('aria-label','Mute or unmute NPC World Chat');
   npcMute.addEventListener('click',()=>{if(!npcChatReady)return;npcMuted=!npcMuted;updateNpcChatControl()});
   panel.appendChild(npcMute);
   chatUi={toggle,panel,count,log,input,notice,channel:channelButton,mobile,npcMute};
  }
  chatExpanded=chatPreference;chatUi.panel.style.display=chatExpanded?'block':'none';
  chatUi.toggle.style.display='block';chatUi.toggle.setAttribute('data-chat-unavailable','false');const fallback=document.getElementById?.('game-chat-unavailable');if(fallback)fallback.hidden=true;
  chatUi.toggle.setAttribute('aria-expanded',String(chatExpanded));
  chatUi.toggle.textContent=chatExpanded?'HIDE CHAT':'SHOW CHAT';
  renderChatCount();
 }
 // Duel-request UI removed. Player ATTACK stays available at any time as
 // animation only; untrusted clients may not modify HP or loot.
 let sameAccountRetryButton=null,joinWorldButton=null;
 function showStatus(value,message){
  doc.dataset.climboriaMultiplayer=value;
  if(!badge){badge=document.createElement('div');badge.id='climboria-room-status';badge.style.cssText=
   'position:fixed;right:303px;top:10px;bottom:auto;z-index:1600;max-width:min(185px,45vw);color:#f5bf36;background:#070c14e8;border:1px solid #d8b46b99;padding:6px 10px;border-radius:999px;box-shadow:0 4px 12px #0008;font:800 11px/1.2 system-ui;pointer-events:none';(document.getElementById?.('game-online-host')||document.body).appendChild(badge);const placeholder=document.getElementById?.('game-online-unavailable');if(placeholder)placeholder.hidden=true}
  badge.setAttribute('data-state',value);
  badge.textContent=value==='connected'?'ONLINE: '+(known.size+1):message;
  if(value==='same-account-in-use'){
   // The room enforces one live socket per real Supabase user ID.
   // A second browser using a linked login method replaces the first.
   // Never endlessly fight that other tab every five seconds.
   if(!sameAccountRetryButton){
    sameAccountRetryButton=document.createElement('button');
    sameAccountRetryButton.id='climboria-room-retry-same-account';
    sameAccountRetryButton.type='button';
    sameAccountRetryButton.textContent='RETRY ROOM CONNECTION';
    sameAccountRetryButton.style.cssText='display:block;width:100%;margin-top:8px;padding:9px 11px;border:1px solid #d8b46b;border-radius:8px;background:#253448;color:#f5bf36;font:800 11px/1.35 system-ui;cursor:pointer;pointer-events:auto;touch-action:manipulation';
    sameAccountRetryButton.addEventListener('click',event=>{
     event?.stopPropagation?.();
     if(doc.dataset.climboriaMultiplayer!=='same-account-in-use')return;
     sameAccountInUse=false;
     showStatus('checking','MULTIPLAYER · RECHECKING ROOM');
     scheduleConnect(0);
    });
   }
   badge.appendChild(sameAccountRetryButton);
  }
  if(value==='saved-location'&&typeof world.enterRoomEntry==='function'){
   if(!joinWorldButton){
    joinWorldButton=document.createElement('button');
    joinWorldButton.id='climboria-room-join-world';joinWorldButton.type='button';
    joinWorldButton.textContent='JOIN WORLD · ENTRY IF NEEDED';
    joinWorldButton.title='Resume your verified room location, or move to the room entry if you have no verified room position.';
    joinWorldButton.style.cssText='display:block;width:100%;margin-top:6px;padding:8px 5px;border:1px solid #d8b46b;border-radius:8px;background:#253448;color:#f5bf36;font:800 11px/1.3 system-ui;cursor:pointer;pointer-events:auto;touch-action:manipulation';
    joinWorldButton.addEventListener('click',event=>{
     event?.stopPropagation?.();
     if(doc.dataset.climboriaMultiplayer!=='saved-location'||disposed||!isReady())return;
     resetConnection();
     void connect(true);
    });
   }
   badge.appendChild(joinWorldButton);
  }
 }
 function clearPeers(){
  for(const id of known.keys())renderer.remove(id);
  known.clear();selfId=null;spawnConfirmed=false;clearWorldChatUi();
 }
 function addPlayer(player){
  if(!validPlayer(player)||player.id===selfId)return;
  if(known.has(player.id)){
   // A peer may arrive in both welcome and the post-spawn authoritative
   // roster; update its position without allocating a duplicate 3D model.
   known.set(player.id,player);renderer.move(player.id,player.position);
   return;
  }
  if(known.size>=32)return;
  known.set(player.id,player);renderer.add(player);
  renderChatCount();
  if(spawnConfirmed)showStatus('connected','ONLINE: '+(known.size+1));
 }
 function leave(id){
  if(!known.has(id))return;
  renderer.remove(id);known.delete(id);
  renderChatCount();
  if(spawnConfirmed)showStatus('connected','ONLINE: '+(known.size+1));
 }
 function onPacket(data){
  if(typeof data!=='string'||data.length>10000)return;
  let msg;try{msg=JSON.parse(data)}catch{return}
  if(!msg||typeof msg!=='object')return;
  if(msg.type==='welcome'){
   if(spawnConfirmed||!validId(msg.selfId)||!Array.isArray(msg.peers)||msg.peers.length>32)return;
   clearPeers();selfId=msg.selfId;
   // A ticket and provisional welcome roster do NOT prove our terrain spawn.
   // Never allocate remote 3D models or show players from this roster.
   // The later spawn-accepted packet contains the authoritative CURRENT peers.
   showStatus('connecting','MULTIPLAYER · JOINING WORLD');
  }else if(msg.type==='spawn-accepted'){
   if(validId(msg.id)&&msg.id===selfId&&validPosition(msg.position)&&
      Array.isArray(msg.peers)&&msg.peers.length<=32){
    // Pending WebSockets intentionally receive no peer join/leave broadcasts.
    // Treat the accepted spawn roster as the complete CURRENT verified set,
    // dropping old welcome ghosts and adding peers spawned during our wait.
    const peers=msg.peers.filter(p=>validPlayer(p)&&p.id!==selfId);
    const verifiedIds=new Set(peers.map(p=>p.id));
    for(const id of [...known.keys()])if(!verifiedIds.has(id))leave(id);
    for(const peer of peers)addPlayer(peer);
    spawnConfirmed=true;nearbyChatReady=msg.nearbyChatEnabled===true;npcChatReady=msg.npcChatEnabled===true;
    // Only a verified server spawn-accepted completes room admission.
    clearAdmissionTimer();retryFailures=0;
    ensureWorldChatUi();updateNpcChatControl();
    world.roomResumeVerified=true;
    showStatus('connected','ONLINE: '+(known.size+1));
    if(encumbranceAdvertised)refreshCpProfile(true);
   }
  }else if(msg.type==='player-joined'){
   if(spawnConfirmed)addPlayer(msg.player);
  }else if(msg.type==='player-moved'){
   if(spawnConfirmed&&validId(msg.id)&&known.has(msg.id)&&validPosition(msg.position)){
    known.get(msg.id).position={x:msg.position.x,y:msg.position.y,z:msg.position.z};
    renderer.move(msg.id,msg.position);
   }
  }else if(msg.type==='player-left'){if(spawnConfirmed)leave(msg.id)}
  else if(msg.type==='npc-world-chat'){appendNpcWorldChat(msg)}
  else if(msg.type==='world-chat'||msg.type==='nearby-chat'){
   if(spawnConfirmed&&(msg.type==='world-chat'||nearbyChatReady))appendWorldChat(msg)
  }
  else if(msg.type==='rejected'&&msg.reason==='invalid-initial-spawn'){
   // Invalid/forged initial spawn must never expose a live avatar. Stop
   // this socket without relocating the player's actual saved position.
   const rejected=socket;
   clearAdmissionTimer();
   socket=null;previous=null;
   if(movement){clearInterval(movement);movement=null}
   clearPeers();
   if(rejected){try{rejected.close()}catch{}}
   showStatus('spawn-rejected','WORLD · SAVED LOCATION · ROOM REJOIN UNAVAILABLE');
   // Do not retry a rejected spawn at the same location automatically.
   if(!isAtRoomSpawn())waitForRoomSpawn();
  }
  else if(msg.type==='rejected'&&['world-chat-rate-limit','world-chat-invalid-text'].includes(msg.reason)){
   // Only the server rejection for THIS request can release its pending
   // state. A late error for an earlier retry cannot cancel a newer send.
   if(pendingWorldChat && msg.chatSeq===pendingWorldChat.chatSeq){
    clearPendingWorldChat();
    if(chatUi)chatUi.notice.textContent=msg.reason==='world-chat-rate-limit'?
     'Please wait a moment before chatting again. Your message is still editable.':
     'Message not accepted. Use 1–160 readable characters. Your text is still editable.';
   }
  }
  else if(msg.type==='player-punched'&&spawnConfirmed&&validId(msg.id)&&known.has(msg.id))renderer.punch(msg.id);
  // Legacy or malicious Duel packets are intentionally ignored by the new
  // Game UI. A real, reviewed server-authoritative PvP release is separate.
 }
 function send(packet){
  if(socket?.readyState!==WebSocket.OPEN)return false;
  const message=JSON.stringify(packet);
  if(message.length>512)return false;
  try{socket.send(message);return true}catch{return false}
 }
 function localPosition(){
  const p=world.player;
  return {x:p.x,y:p.y,z:p.z};
 }
 function isReady(){return window.__climboriaGameReady===true&&world.player.mode==='walk'}
 // First-ever room join still requires the protected Sanctuary location.
 // Subsequent joins may use a verified server-issued resume anchor.
 function isAtRoomSpawn(){
  const p=localPosition();
  return validPosition(p)&&Math.hypot(p.x,p.z+30)<=6&&p.y>=0&&p.y<=45;
 }
 // 5 Hz moving-only pilot: bounded below the room's 24-message/s cap.
 // Do not queue obsolete positions on a congested socket; sample again
 // on the next tick. Chat and spawn retain their own existing send path.
 const MOVE_PUBLISH_MS=200;
 let previous=null;
 function publishMovement(){
  if(!selfId||!spawnConfirmed||!isReady()||!socket||socket.bufferedAmount>0)return;
  const p=localPosition();
  if(!validPosition(p))return;
  if(previous&&Math.hypot(p.x-previous.x,p.y-previous.y,p.z-previous.z)<.035)return;
  if(send({type:'move',position:p}))previous=p;
 }
 // Auth transitions must not permanently disable presence. Keep the
 // explicit config.enabled release gate above; this runs only on approved rooms.
 // Preserve the actual location and observe local movement only. Do not
 // repeatedly issue tickets while the player is outside trusted spawn.
 function waitForRoomSpawn(){
  waitForVoluntarySpawn=true;
  scheduleConnect(1200);
 }
 function scheduleConnect(delay){
  if(disposed||socket||sameAccountInUse)return;
  if(reconnect)clearTimeout(reconnect);
  reconnect=setTimeout(()=>{reconnect=null;void connect()},delay);
 }
 function scheduleNetworkRetry(minimum){
  // Spread retries across tabs after a network or room outage. Keep a
  // jitter window at the cap so repeated failures cannot synchronize them.
  const base=Math.min(24000,minimum*2**retryFailures);
  retryFailures=Math.min(3,retryFailures+1);
  scheduleConnect(base+Math.floor(Math.random()*(base/4+1)));
 }
 function clearAdmissionTimer(){
  if(admissionTimer!==null){clearTimeout(admissionTimer);admissionTimer=null}
 }
 function armAdmissionTimer(ws,epoch){
  clearAdmissionTimer();
  // The browser WebSocket constructor can succeed yet never open, and a
  // healthy open can still wait forever for a server-verified spawn.
  // Independently bound both stages; never treat open/welcome as ONLINE.
  admissionTimer=setTimeout(()=>{
   admissionTimer=null;
   if(disposed||socket!==ws||epoch!==connectEpoch||spawnConfirmed)return;
   socket=null;previous=null;
   if(movement){clearInterval(movement);movement=null}
   clearPeers();
   try{ws.close()}catch{}
   showStatus('offline','MULTIPLAYER · RECONNECTING');
   scheduleNetworkRetry(5000);
  },12000);
 }
 function resetConnection(){
  clearAdmissionTimer();
  waitForVoluntarySpawn=false;
  sameAccountInUse=false;retryFailures=0;
  // Invalidate pending getSession/ticket responses so a signed-out account
  // cannot later create a socket or revive its World Chat after logout.
  connectEpoch++;
  connecting=false;
  // Cancel any unresolved identity lookup on logout/account change, so no
  // old session can keep the client waiting or outlive the current epoch.
  if(sessionLookupCancel){
   const cancel=sessionLookupCancel;sessionLookupCancel=null;cancel();
  }
  // A prior identity/waypoint must not leave an 18s stale ticket in flight.
  // Abort what can still be aborted; epoch checks also reject late replies.
  if(ticketLookupCancel){
   const cancel=ticketLookupCancel;ticketLookupCancel=null;cancel();
  }
  if(reconnect){clearTimeout(reconnect);reconnect=null}
  if(movement){clearInterval(movement);movement=null}
  const old=socket;socket=null;previous=null;
  if(old){try{old.close()}catch{}}
  clearPeers();
 }
 // Local debug travel is single-player relocation, not a trusted network
 // teleport. It never erases the player's chosen position or fabricates a
 // new remote presence. The next real session uses the DO-owned resume.
 document.addEventListener('climboria:local-teleport',()=>{
  if(disposed||(!socket&&!connecting))return;
  resetConnection();
  showStatus('saved-location','EXPLORING · LOCATION KEPT');
  waitForRoomSpawn();
 });
 async function connect(explicitJoin=false){
  if(disposed||connecting||socket||sameAccountInUse)return;
  if(waitForVoluntarySpawn){
   if(!isReady()||!isAtRoomSpawn()){scheduleConnect(1200);return}
   waitForVoluntarySpawn=false;
  }
  if(!isReady()){scheduleConnect(1200);return}
  connecting=true;
  const epoch=++connectEpoch;
  showStatus('session-check','MULTIPLAYER · CHECKING GAME LOGIN');
  try{
   // A wedged Supabase getSession must not strand the Game on CONNECTING.
   // Its public API has no AbortSignal; race an independent wall-clock
   // deadline, and cancel the wait on sign-out or account switching.
   let sessionTimer,cancelSessionWait;
   const sessionDeadline=new Promise((_,reject)=>{
    // Clear synchronously on account change: do not leave the stale 8s
    // timer runnable until Promise.race's next microtask/finally callback.
    cancelSessionWait=()=>{clearTimeout(sessionTimer);reject(Error('Game session lookup superseded'))};
    sessionTimer=setTimeout(()=>reject(Error('Game session lookup timed out')),8000);
   });
   sessionLookupCancel=cancelSessionWait;
   let sessionResult;
   try{
    sessionResult=await Promise.race([
     Promise.resolve().then(()=>auth.auth.getSession()),sessionDeadline
    ]);
   }finally{
    clearTimeout(sessionTimer);
    if(sessionLookupCancel===cancelSessionWait)sessionLookupCancel=null;
   }
   const {data,error}=sessionResult;
   if(disposed||epoch!==connectEpoch)return;
   const session=data?.session;
   // Supabase anonymous sign-in returns a real UUID and bearer token.
   // Only registered accounts may join the authenticated Game room.
   if(error||!session?.user?.id||!session.access_token||
      session.user.is_anonymous===true||
      session.user.app_metadata?.provider==='anonymous'){
    clientUser=null;showStatus('login-required','MULTIPLAYER · SIGN IN REQUIRED');return;
   }
   clientUser=session.user.id;
   // Ticket will contain a server-owned last-position anchor if this
   // verified account has previously moved inside the real Game room.
   // Never require player input to teleport back to Sanctuary.
   const hero=window.__climboriaCreatedHero||{};
   // A menu-created hero belongs to its verified account. An open tab
   // must not silently submit that hero's identity for a different login.
   // Legacy unbound local heroes retain existing compatibility.
   if(hero.ownerId!=null&&hero.ownerId!==session.user.id){
    showStatus('hero-account-mismatch','MULTIPLAYER · RETURN TO MENU AND SELECT YOUR HERO');return;
   }
   showStatus('ticket-request','MULTIPLAYER · VERIFYING ROOM ACCESS');
   const ticketAbort=new AbortController();
   let ticketDeadline,cancelTicketWait;
   let issued;
   try{
    // Bound the entire signed-in ticket stage (fetch AND response JSON), even
    // if a stalled Worker or body reader ignores AbortSignal. A timed-out
    // request must never manufacture a peer, open a stale socket, or leave
    // the Game UI stuck on CONNECTING.
    const requestTicket=async token=>{
     const reply=await fetch(new URL('ticket',base),{
      method:'POST',mode:'cors',cache:'no-store',credentials:'omit',
      signal:ticketAbort.signal,
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({name:hero.name,model:hero.model})
     });
     if(reply.status===429)return {busy:true};
     if(reply.status===401)return {loginRequired:true};
     if(reply.status===403)return {originDenied:true};
     if(!reply.ok)throw Error('Room ticket denied');
     return {ticket:await reply.json()};
    };
    const work=(async()=>{
     let outcome=await requestTicket(session.access_token);
     // The site's own Supabase client may have an expired access token
     // even though the registered account still has a valid refresh token.
     // Allow exactly ONE refresh of the same account and one fresh ticket
     // request. Never switch identity, bypass Worker verification or loop.
     if(outcome.loginRequired&&typeof auth.auth.refreshSession==='function'&&
        !disposed&&epoch===connectEpoch){
      try{
       const result=await auth.auth.refreshSession();
       const next=result?.data?.session;
       if(!result?.error&&next?.user?.id===session.user.id&&
          next.user.is_anonymous!==true&&
          next.user.app_metadata?.provider!=='anonymous'&&
          typeof next.access_token==='string'&&
          next.access_token!==session.access_token&&
          next.access_token.length>0&&!disposed&&epoch===connectEpoch){
        outcome=await requestTicket(next.access_token);
       }
      }catch{
       // Refresh errors are normal for revoked sessions. Keep the original
       // login-required state; never expose tokens or provider error text.
      }
     }
     return outcome;
    })();
    const deadline=new Promise((_,reject)=>{
     cancelTicketWait=()=>{
      clearTimeout(ticketDeadline);
      ticketAbort.abort();
      reject(Error('Room ticket request superseded'));
     };
     ticketDeadline=setTimeout(()=>{
      ticketAbort.abort();
      reject(Error('Room ticket deadline expired'));
     },18000);
    });
    ticketLookupCancel=cancelTicketWait;
    issued=await Promise.race([work,deadline]);
   }finally{
    clearTimeout(ticketDeadline);
    if(ticketLookupCancel===cancelTicketWait)ticketLookupCancel=null;
   }
   if(disposed||epoch!==connectEpoch)return;
   if(issued.busy){
    // An authenticated room can be temporarily full or this account may
    // already have two outstanding tickets. Do not claim the server is down.
    showStatus('room-busy','MULTIPLAYER · ROOM BUSY · RETRYING');
    scheduleNetworkRetry(10000);
    return;
   }
   if(issued.loginRequired){
    // A stored but expired/revoked session is not a successful room login.
    // Do not open sockets or pretend that a player joined.
    showStatus('login-required','MULTIPLAYER · SIGN IN AGAIN TO JOIN');
    scheduleConnect(10000);
    return;
   }
   if(issued.originDenied){
    showStatus('offline','MULTIPLAYER · ROOM ACCESS DENIED');
    scheduleConnect(10000);
    return;
   }
   const ticket=issued.ticket;
   if(!/^[a-f0-9]{64}$/.test(ticket?.ticket||'')||
      ticket.protocol!=='climboria-v1'||ticket.ttlSeconds!==30)
    throw Error('Invalid room ticket');
   encumbranceAdvertised=ticket.encumbranceEnabled===true;
   const anchor=validPosition(ticket.resumePosition)?ticket.resumePosition:null;
   const resumed=!!anchor&&world.resumeAtRoomPosition?.(anchor)===true;
   // Only a deliberate player action, after registered ticket verification,
   // can choose the normal entry when no server resume anchor exists.
   if(explicitJoin&&!anchor&&!isAtRoomSpawn())world.enterRoomEntry?.();
   if(!resumed&&!isAtRoomSpawn()){
    // A saved location without a server-trusted anchor stays visually
    // intact and offline. Never issue an arbitrary non-Sanctuary spawn.
    showStatus('saved-location','EXPLORING · LOCATION KEPT');
    waitForRoomSpawn();
    return;
   }
   const socketURL=new URL('ws',base);socketURL.protocol='wss:';
   const ws=new WebSocket(socketURL.toString(),['climboria-v1','t-'+ticket.ticket]);
   socket=ws;
   showStatus('socket-connecting','MULTIPLAYER · CONNECTING TO WORLD');
   armAdmissionTimer(ws,epoch); // WebSocket CONNECTING cannot stall forever.
   ws.onmessage=e=>{if(!disposed&&socket===ws&&epoch===connectEpoch)onPacket(e.data)};
   ws.onopen=()=>{
    if(disposed||socket!==ws||epoch!==connectEpoch||!isReady()){ws.close();return}
    // Any first spawn must still match the trusted ticket location.
    const nowPosition=localPosition();
    const validForTicket=resumed?
     Math.hypot(nowPosition.x-anchor.x,nowPosition.y-anchor.y,nowPosition.z-anchor.z)<=3:
     isAtRoomSpawn();
    if(!validForTicket){
     clearAdmissionTimer();socket=null;previous=null;
     try{ws.close()}catch{}
     showStatus('saved-location','EXPLORING · LOCATION KEPT');
     waitForRoomSpawn();
     return;
    }
    previous=null;
    showStatus('spawn-pending','MULTIPLAYER · VERIFYING SAVED POSITION');
    armAdmissionTimer(ws,epoch); // OPEN is not an accepted terrain spawn.
    send({type:'spawn',position:localPosition()});
    if(movement)clearInterval(movement);
    movement=setInterval(publishMovement,MOVE_PUBLISH_MS);
   };
   ws.onclose=event=>{
    if(socket!==ws||disposed||epoch!==connectEpoch)return;
    clearAdmissionTimer();
    socket=null;clearPeers();previous=null;
    if(movement){clearInterval(movement);movement=null}
    if(event?.code===4001){
     // The Game Worker explicitly replaced this socket because another tab
     // authenticated as the same Supabase UUID. Different login methods
     // might still be linked to ONE account; do not make up a second peer.
     // Stop automatic retry so the two tabs do not continually evict each
     // other. The user may switch identities or explicitly retry after
     // closing the other tab.
     sameAccountInUse=true;
     if(reconnect){clearTimeout(reconnect);reconnect=null}
     showStatus('same-account-in-use','MULTIPLAYER · SAME ACCOUNT IN ANOTHER TAB · USE TWO DIFFERENT ACCOUNTS');
     return;
    }
    showStatus('offline','MULTIPLAYER · RECONNECTING');
    scheduleNetworkRetry(5000);
   };
   ws.onerror=()=>{if(ws.readyState!==WebSocket.CLOSED)ws.close()};
  }catch(error){
   if(disposed||epoch!==connectEpoch)return;
   showStatus('offline','MULTIPLAYER · UNAVAILABLE');
   scheduleNetworkRetry(10000);
  }finally{
   if(epoch===connectEpoch)connecting=false;
  }
 }
 let cpProfileRead=null,cpAuthEpoch=0,encumbranceOwner=null,storageWriteOwner=null,storageWrite=null;
 function clearCpProfile(){
  cpProfileRead?.abort();
  cpProfileRead=null;
 }
 function publishCpProfile(detail){
  document.dispatchEvent(new CustomEvent('climboria:cp-profile',{detail}));
 }
 const profileOpen=()=>document.getElementById?.('player-profile-toggle')?.getAttribute('aria-expanded')==='true';
 function publishEncumbrance(detail,owner=null){
  encumbranceOwner=detail?owner:null;
  document.dispatchEvent(new CustomEvent('climboria:encumbrance',{detail}));
 }
 function refreshCpProfile(afterAdmission=false){
  if(disposed||(!afterAdmission&&!profileOpen()))return;
  clearCpProfile();
  storageWriteOwner=null;
  publishCpProfile(null);
  const request=new AbortController();
  cpProfileRead=request;
  const timer=setTimeout(()=>request.abort(),5000);
  void (async()=>{
   try{
    const {data,error}=await auth.auth.getSession();
    const session=data?.session;
    if(request.signal.aborted||error||!session?.access_token||!session.user?.id||
       session.user.is_anonymous===true||session.user.app_metadata?.provider==='anonymous')return;
    const ownerId=window.__climboriaCreatedHero?.ownerId;
    if(ownerId!=null&&ownerId!==session.user.id)return;
    const reply=await fetch(new URL('/cp/profile',base),{
     signal:request.signal,cache:'no-store',credentials:'omit',redirect:'error',
     headers:{Authorization:'Bearer '+session.access_token}
    });
    if(!reply.ok)return;
    const cp=await reply.json();
    if(request.signal.aborted||cpProfileRead!==request||cp?.ok!==true)return;
    const validTotal=value=>Number.isSafeInteger(value)&&value>=0;
    const cpAvailable=cp.currency==='CP'&&cp.max===1_000_000_000&&
     [cp.balance,cp.unmined,cp.circulating].every(validTotal)&&
     cp.unmined+cp.circulating===cp.max&&cp.balance<=cp.circulating;
    const inventory=cp.storage;
    const storageAvailable=inventory&&['occupied','slots','grams','capacityGrams','movementPenalty',
     'attackSpeedPenalty','staminaCostIncrease','vaultOccupied','vaultSlots'].every(key=>validTotal(inventory[key]))&&
     inventory.slots>=20&&inventory.occupied<=inventory.slots&&
     inventory.vaultSlots>=30&&inventory.vaultOccupied<=inventory.vaultSlots&&
     inventory.capacityGrams>0&&inventory.movementPenalty<=70&&inventory.attackSpeedPenalty<=40&&
     inventory.staminaCostIncrease<=100;
    let storage=null;
    if(storageAvailable){
     const items=inventory.backpackItems;
     const validGear=(list,occupied)=>Array.isArray(list)&&list.length===occupied&&list.every(item=>
      typeof item?.name==='string'&&item.name.length>0&&item.name.length<=80&&
      Number.isSafeInteger(item.quantity)&&item.quantity>0&&
      Number.isSafeInteger(item.weightGrams)&&item.weightGrams>0&&
      (item.durability===undefined||validTotal(item.durability)&&item.durability<=100)&&
      (item.nextEnhancement===undefined||item.kind==='weapon'&&validTotal(item.enhancementLevel)&&
       item.nextEnhancement?.level===item.enhancementLevel+1&&item.nextEnhancement.level<=15&&
       validTotal(item.nextEnhancement.costCp)&&item.nextEnhancement.costCp>0&&
       validTotal(item.nextEnhancement.chanceBasisPoints)&&item.nextEnhancement.chanceBasisPoints>0&&item.nextEnhancement.chanceBasisPoints<=10000)&&
      (item.enhancementHistory===undefined||item.kind==='weapon'&&Array.isArray(item.enhancementHistory)&&
       item.enhancementHistory.length>0&&item.enhancementHistory.length<=5&&item.enhancementHistory.every(attempt=>
        validTotal(attempt?.atMs)&&attempt.atMs<=8640000000000000&&validTotal(attempt.previousLevel)&&
        attempt.previousLevel<15&&typeof attempt.success==='boolean'&&attempt.level===attempt.previousLevel+Number(attempt.success)&&
        validTotal(attempt.costCp)&&attempt.costCp>0))&&
      (item.kind==='weapon'?validTotal(item.damage)&&typeof item.speed==='string'&&item.speed.length<=20&&
       (item.enhancementLevel===undefined&&item.damageHundredths===undefined||validTotal(item.enhancementLevel)&&
        item.enhancementLevel<=15&&validTotal(item.damageHundredths)&&item.damageHundredths>=item.damage*100):
       item.kind==='shield'&&validTotal(item.blockPercent)&&item.blockPercent<=100));
     const validItems=validGear(items,inventory.occupied);
     const vaultItems=validGear(inventory.vaultItems,inventory.vaultOccupied)?inventory.vaultItems:null;
     const equipped=inventory.equipment;
     const validSlot=(index,kind)=>index===-1||validTotal(index)&&items[index]?.kind===kind;
     const validEquipment=validItems&&equipped&&validTotal(equipped.revision)&&
      validSlot(equipped.mainHand,'weapon')&&validSlot(equipped.offHand,'shield');
     const quotes=inventory.upgrades;
     const validQuote=(quote,slots)=>quote===null||(quote&&validTotal(quote.cost)&&quote.cost>0&&quote.slots===slots);
     const validUpgrades=cpAvailable&&quotes&&validTotal(quotes.revision)&&
      validQuote(quotes.bag,inventory.slots+10)&&validQuote(quotes.vault,inventory.vaultSlots+20)&&
      (quotes.bag===null||quotes.bag.capacityGrams===inventory.capacityGrams+15000);
     const deaths=inventory.deaths;
     const validDeaths=deaths&&validTotal(deaths.count)&&deaths.count>0&&Array.isArray(deaths.entries)&&
      deaths.entries.length===Math.min(deaths.count,10)&&deaths.entries.every(entry=>
       validTotal(entry?.atMs)&&entry.atMs<=8640000000000000&&typeof entry.cause==='string'&&/^[a-z]{3,16}$/.test(entry.cause)&&
       validTotal(entry.droppedStacks)&&entry.droppedStacks<=120);
     storageWriteOwner=validEquipment||validUpgrades?session.user.id:null;
     storage={...inventory,backpackItems:validItems?items:null,vaultItems,equipment:validEquipment?equipped:null,
      upgrades:validUpgrades?quotes:null,deaths:validDeaths?deaths:null};
    }
    const mastery=cp.mastery?.ok===true?cp.mastery:null;
    if(mastery)storageWriteOwner=session.user.id;
    publishEncumbrance(storage?.affectsGameplay===true?{
     movementRate:1-storage.movementPenalty/100,attackRate:1-storage.attackSpeedPenalty/100,
     staminaMultiplier:1+storage.staminaCostIncrease/100,
     full:storage.occupied===storage.slots||storage.grams>=storage.capacityGrams
    }:null,session.user.id);
    if(cpAvailable||storage||mastery)publishCpProfile({
     ...(cpAvailable?{balance:cp.balance,unmined:cp.unmined,circulating:cp.circulating}:{}),storage,mastery
    });
   }catch{}
   finally{clearTimeout(timer);if(cpProfileRead===request)cpProfileRead=null}
  })();
 }
 function reportStorageAction(detail){
  document.dispatchEvent(new CustomEvent('climboria:equipment-status',{detail}));
 }
 function mutateRegisteredStorage(event,endpoint,label){
  if(disposed||!storageWriteOwner||storageWrite||!profileOpen())return;
  const owner=storageWriteOwner,epoch=cpAuthEpoch,controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),5000);
  storageWrite=controller;
  reportStorageAction('Updating '+label.toLowerCase()+'…');
  void (async()=>{
   let message=label+' could not be updated.';
   try{
    const {data,error}=await auth.auth.getSession();
    const session=data?.session;
    if(error||controller.signal.aborted||epoch!==cpAuthEpoch||session?.user?.id!==owner||!session.access_token)return;
    const response=await fetch(new URL(endpoint,base),{
     method:'POST',signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error',
     headers:{Authorization:'Bearer '+session.access_token,'content-type':'application/json'},body:JSON.stringify(event.detail)
    });
    if(response.ok&&(await response.json())?.ok===true)message=label+' updated.';
    else if(response.status===409)message=label+' changed or the action is unavailable. Review the current Profile.';
   }catch{}
   finally{
    clearTimeout(timer);
    if(storageWrite===controller)storageWrite=null;
    if(epoch===cpAuthEpoch&&!disposed){reportStorageAction(message);refreshCpProfile();}
   }
  })();
 }
 document.addEventListener('climboria:equipment-change',event=>mutateRegisteredStorage(event,'/storage/equipment','Equipment'));
 document.addEventListener('climboria:profession-change',event=>mutateRegisteredStorage(event,'/mastery/profession','Profession preference'));
 document.addEventListener('climboria:capacity-upgrade',event=>mutateRegisteredStorage(event,'/storage/upgrade','Capacity'));
 document.addEventListener('climboria:cp-profile-open',()=>refreshCpProfile());
 window.addEventListener('pagehide',()=>{
  ++cpAuthEpoch;
  storageWriteOwner=null;storageWrite?.abort();storageWrite=null;
  clearCpProfile();
  publishEncumbrance(null);
  if(document.getElementById?.('player-profile-toggle')?.getAttribute('aria-expanded')==='true')publishCpProfile(null);
 });
 window.addEventListener('pageshow',event=>{if(event.persisted)refreshCpProfile(spawnConfirmed&&encumbranceAdvertised)});
 function stop(){
  if(disposed)return;
  disposed=true;
  clearCpProfile();
  resetConnection();
  authSubscription?.unsubscribe?.();
 }
 window.addEventListener('beforeunload',stop,{once:true});
 document.addEventListener('climboria:visual-punch',()=>{if(selfId&&spawnConfirmed)send({type:'punch'});});
 authSubscription=auth.auth.onAuthStateChange((_event,session)=>{
  if(disposed)return;
  const profileEpoch=++cpAuthEpoch;
  storageWriteOwner=null;storageWrite?.abort();storageWrite=null;
  clearCpProfile();
  if(document.getElementById?.('player-profile-toggle')?.getAttribute('aria-expanded')==='true'){
   publishCpProfile(null);
   if(session?.user?.id)setTimeout(()=>{if(profileEpoch===cpAuthEpoch)refreshCpProfile()},0);
  }
  // Guest JWTs must behave like signed-out state even when Supabase returns
  // a valid user.id. This also closes any prior registered user's socket on
  // a switch to an anonymous login, removing stale 3D peers and World Chat.
  const verifiedUser=session?.user?.is_anonymous===true||
    session?.user?.app_metadata?.provider==='anonymous'
    ?null:(session?.user?.id||null);
  if(encumbranceOwner&&encumbranceOwner!==verifiedUser)publishEncumbrance(null);
  if(!verifiedUser){
   // Logout must remove ghosts, transcript and socket immediately, without
   // forbidding the next independent login on this open Game page.
   if(clientUser||socket||connecting)resetConnection();
   clientUser=null;
   showStatus('login-required','MULTIPLAYER · SIGN IN REQUIRED');
   return;
  }
  if(clientUser&&clientUser!==verifiedUser){
   // A different authenticated user must NEVER inherit the old room socket.
   resetConnection();clientUser=null;
  }else if(connecting&&!clientUser){
   // Auth initialized or switched while getSession() was unresolved. Invalidate
   // its possible stale result and obtain a fresh session for this login.
   resetConnection();
  }
  // Same-account auth notifications must respect an existing retry. A real
  // account change cleared it above and can connect immediately.
  if(!socket&&!connecting&&reconnect===null)scheduleConnect(0);
 })?.data?.subscription;
 refreshCpProfile();
 void connect();
})();
