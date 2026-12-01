/**
 * Game-only private fishing catalog adapter. Existing browser fish identities
 * are reused; weights, stack limits and selection policy MUST be supplied by
 * trusted server configuration. No production values or loot odds are assumed.
 * The browser's junk outcome is not a verified material or mastery award.
 */
import {authoredJarrellFreshwaterFishingSites,authoredJarrellCoastalFishingSites} from './jarrell-terrain-reference.mjs';

const FRESH=Object.freeze([
 Object.freeze({id:'reed-carp',name:'Reed Carp'}),
 Object.freeze({id:'golden-trout',name:'Golden Trout'}),
 Object.freeze({id:'moonpool-koi',name:'Moonpool Koi'}),
 Object.freeze({id:'woodland-perch',name:'Woodland Perch'})
]);
const SEA=Object.freeze([
 Object.freeze({id:'silverfin',name:'Silverfin'}),
 Object.freeze({id:'bluefin-tuna',name:'Bluefin Tuna'}),
 Object.freeze({id:'mahi-mahi',name:'Mahi-Mahi'})
]);
const identities=Object.freeze([...FRESH,...SEA]);
const int=(v,max)=>Number.isSafeInteger(v)&&v>0&&v<=max;
export function createPrivateFishingCatalog({limits,chooseIndex}={}){
 if(!limits||typeof limits!=='object'||Array.isArray(limits)||typeof chooseIndex!=='function'||
  Object.keys(limits).length!==identities.length||identities.some(({id})=>!Object.hasOwn(limits,id)))
  throw Error('Explicit fish limits and trusted selection policy required');
 const catalog=new Map();
 for(const {id,name} of identities){
  const row=limits[id];
  if(!row||Object.keys(row).length!==2||!Object.hasOwn(row,'weightGrams')||!Object.hasOwn(row,'stackLimit')||
   !int(row.weightGrams,100000)||!int(row.stackLimit,10000))
   throw Error('Invalid fish weight or stack limit: '+id);
  catalog.set(id,Object.freeze({id,name,weightGrams:row.weightGrams,stackLimit:row.stackLimit}));
 }
 const fresh=new Set(authoredJarrellFreshwaterFishingSites().map(s=>s.id));
 const sea=new Set(authoredJarrellCoastalFishingSites().map(s=>s.id));
 const freshIds=Object.freeze(FRESH.map(s=>s.id)),seaIds=Object.freeze(SEA.map(s=>s.id));
 function selectItem(siteId){
  const choices=fresh.has(siteId)?freshIds:sea.has(siteId)?seaIds:null;
  if(!choices)return null;
  try{
   const index=chooseIndex(siteId,choices);
   return Number.isSafeInteger(index)&&index>=0&&index<choices.length?choices[index]:null;
  }catch{return null}
 }
 return Object.freeze({resolveItem:id=>catalog.get(id)??null,selectItem,
  reviewedForProduction:false});
}
