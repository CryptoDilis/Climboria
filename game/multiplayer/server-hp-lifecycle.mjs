/**
 * Isolated server-only nonfinancial HP lifecycle. NOT a live gateway.
 * All identity parameters MUST be bound to authenticated server sessions.
 * Private checkpoint export/restore supports a future durable store integration.
 * No live persistence wiring, rewards, loot, wallet actions or browser authority.
 */
import {authorizeOpenWorldMelee} from './open-world-melee-policy.mjs';
import {decodeCombatCheckpoint} from './server-combat-checkpoint.mjs';
export const HP_RULES=Object.freeze({maxHp:500,damage:5,respawnMs:5000,attemptCooldownMs:150});
const idOk=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{16,100}$/.test(id);
const deny=reason=>({ok:false,reason});
export class ServerHpLifecycle {
 #movement;#room;#clock;#collision;#trustedWeaponDamage;#lastNow=-1;#accounts=new Map();#sessions=new Map();
 constructor({movement,roomId,clock=()=>Date.now(),collision,trustedWeaponDamage=null}={}){
  if((trustedWeaponDamage!==null&&typeof trustedWeaponDamage!=='function')||typeof roomId!=='string'||!roomId||typeof clock!=='function'||collision?.roomId!==roomId||
   typeof collision.clearPath!=='function'||!['join','trustedSnapshot','checkpointForReconnect','input','tick','disconnect','suspendForDeath','respawnAtServerSpawn'].every(k=>typeof movement?.[k]==='function'))
   throw Error('Explicit server movement and collision required');
  this.#movement=movement;this.#room=roomId;this.#clock=clock;this.#collision=collision;this.#trustedWeaponDamage=trustedWeaponDamage;
 }
 #now(){const now=this.#clock();if(!Number.isSafeInteger(now)||now<0||now<this.#lastNow)return null;this.#lastNow=now;return now}
 #state(id){return this.#accounts.get(this.#sessions.get(id))}
 join({sessionId,accountId}={}){
  const now=this.#now();if(now===null)return deny('invalid-server-time');
  if(!idOk(sessionId)||!idOk(accountId)||this.#sessions.has(sessionId))return deny('invalid-session');
  let state=this.#accounts.get(accountId);
  if(state?.sessionId||(!state&&this.#accounts.size>=128))return deny('account-unavailable');
  const joined=this.#movement.join(sessionId,state?.checkpoint??null);if(!joined.ok)return joined;
  if(!state){state={hpHundredths:HP_RULES.maxHp*100,downedAt:null,lastAttempt:null,lastAttack:null,sessionId:null,checkpoint:null};this.#accounts.set(accountId,state)}
  if(state.hpHundredths===0&&!this.#movement.suspendForDeath(sessionId)){this.#movement.disconnect(sessionId);return deny('death-lock-failed')}
  state.sessionId=sessionId;state.checkpoint=null;this.#sessions.set(sessionId,accountId);
  return {ok:true,snapshot:this.snapshot(sessionId)};
 }
 snapshot(id){
  const s=this.#state(id);if(!s)return null;
  return {serverId:id,roomId:this.#room,health:s.hpHundredths/100,maxHealth:HP_RULES.maxHp,downed:s.hpHundredths===0,respawnAtMs:s.downedAt===null?null:s.downedAt+HP_RULES.respawnMs};
 }
 input(id,packet){const s=this.#state(id);if(!s||s.hpHundredths===0)return deny('inactive-fighter');return this.#movement.input(id,packet)}
 attack(actorId,targetId){
  const now=this.#now();if(now===null)return deny('invalid-server-time');
  const a=this.#state(actorId),b=this.#state(targetId);
  if(!a||!b||a===b||a.hpHundredths<=0||b.hpHundredths<=0)return deny('inactive-fighter');
  if(a.lastAttempt!==null&&now-a.lastAttempt<HP_RULES.attemptCooldownMs)return deny('attempt-cooldown');
  a.lastAttempt=now;
  const fighter=(id,s)=>({serverId:id,roomId:this.#room,active:true,health:s.hpHundredths/100});
  const allowed=authorizeOpenWorldMelee({actor:fighter(actorId,a),target:fighter(targetId,b),nowMs:now,lastAttackAtMs:a.lastAttack,
   resolveTrustedPosition:(id,room)=>this.#movement.trustedSnapshot(id,room),hasClearMeleePath:(p,q,room)=>this.#collision.clearPath(p,q,room)});
  if(!allowed.ok)return allowed;
  const damageHundredths=this.#trustedWeaponDamage===null?HP_RULES.damage*100:this.#trustedWeaponDamage(actorId);
  if(!Number.isSafeInteger(damageHundredths)||damageHundredths<=0||damageHundredths>HP_RULES.maxHp*100)
   return deny('unverified-weapon-damage');
  const hp=Math.max(0,b.hpHundredths-damageHundredths);
  if(hp===0&&!this.#movement.suspendForDeath(targetId))return deny('death-lock-failed');
  a.lastAttack=now;b.hpHundredths=hp;
  if(hp===0)b.downedAt=now;
  return {ok:true,targetId,health:hp/100,damage:damageHundredths/100,downed:hp===0};
 }
 tick(){
  const now=this.#now();if(now===null)return deny('invalid-server-time');
  const result=this.#movement.tick();if(!result.ok)return result;
  const respawned=[];
  for(const [id,account] of this.#sessions){
   const s=this.#accounts.get(account);
   if(s.hpHundredths!==0||s.downedAt===null||now-s.downedAt<HP_RULES.respawnMs)continue;
   if(!this.#movement.respawnAtServerSpawn(id))continue;
   s.hpHundredths=HP_RULES.maxHp*100;s.downedAt=null;s.lastAttack=now;s.lastAttempt=now;respawned.push(id);
  }
  return {ok:true,respawned};
 }
 // Server-only export/import. Never accept a checkpoint from a websocket.
 // A future gateway must atomically save authoritative transitions and load
 // this before joining; these helpers alone do not provide durable writes.
 exportAccountCheckpoint(accountId){
  const now=this.#now(),s=this.#accounts.get(accountId);
  if(now===null||!s)return null;
  const movement=s.sessionId?this.#movement.checkpointForReconnect(s.sessionId):s.checkpoint;
  const health=s.hpHundredths%500===0?{version:1,hp:s.hpHundredths/100}:{version:2,hpHundredths:s.hpHundredths};
  return decodeCombatCheckpoint({...health,accountId,roomId:this.#room,savedAtMs:now,
   downedAt:s.downedAt,lastAttack:s.lastAttack,lastAttempt:s.lastAttempt,movement},
   {accountId,roomId:this.#room,nowMs:now});
 }
 restoreAccountCheckpoint(accountId,raw){
  const now=this.#now();
  if(now===null||this.#accounts.has(accountId)||this.#accounts.size>=128)return false;
  const saved=decodeCombatCheckpoint(raw,{accountId,roomId:this.#room,nowMs:now});
  if(!saved)return false;
  this.#accounts.set(accountId,{hpHundredths:saved.version===1?saved.hp*100:saved.hpHundredths,downedAt:saved.downedAt,
   lastAttack:saved.lastAttack,lastAttempt:saved.lastAttempt,sessionId:null,checkpoint:saved.movement});
  return true;
 }
 // Trusted durable-room adapter may discard only an inactive cached account
 // after its checkpoint commit. No active player can be removed this way.
 evictInactiveAccount(accountId){
  const state=this.#accounts.get(accountId);
  if(!state||state.sessionId!==null||!state.checkpoint)return false;
  return this.#accounts.delete(accountId);
 }
 disconnect(id){
  const s=this.#state(id);if(!s)return false;
  const checkpoint=this.#movement.checkpointForReconnect(id);
  if(!checkpoint||!this.#movement.disconnect(id))return false;
  s.checkpoint=checkpoint;this.#sessions.delete(id);s.sessionId=null;return true;
 }
}
