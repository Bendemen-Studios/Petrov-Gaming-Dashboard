import {priceRead,amsterdamDay,getObject} from './logic.mjs';
export const slots=['cpu','motherboard','ram','gpu','psu','case','cooler','storage','fans'];
export const specFields={
 cpu:{socket:'text'},motherboard:{socket:'text',ramType:'text',formFactor:'text',ramSlots:'number',maxRamGb:'number'},
 ram:{ramType:'text',capacityGb:'number',modules:'number'},gpu:{lengthMm:'number',recommendedPsuW:'number'},
 psu:{watts:'number',formFactor:'text'},case:{motherboardFormats:'text',psuFormats:'text',maxGpuMm:'number',maxCoolerMm:'number',radiatorsMm:'text'},
 cooler:{sockets:'text',heightMm:'number',radiatorMm:'number'},storage:{},fans:{}
};
const blank=()=>({budget:null,current:{},planned:{}});
const num=(n,max=1000000)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
const norm=s=>{const v=String(s||'').trim().toUpperCase().replace(/[\s-]+/g,'');return ({MICROATX:'MATX',MINIITX:'ITX',EXTENDEDATX:'EATX'})[v]||v};
const list=s=>String(s||'').split(/[,;|]/).map(norm).filter(Boolean);
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
export function validateBuild(x,catalog,previous=blank()){
 if(!x||!(x.budget===null||num(x.budget))||!x.current||!x.planned)throw Error('Ongeldige configuratie of budget.');
 const clean={budget:x.budget===null?null:round(x.budget),current:{},planned:{}};
 for(const group of ['current','planned']){
  if(typeof x[group]!=='object'||Array.isArray(x[group]))throw Error('Ongeldige onderdelen.');
  for(const [slot,c] of Object.entries(x[group])){
   if(!slots.includes(slot)||!c||typeof c.name!=='string'||!c.name.trim()||c.name.length>200||!Number.isInteger(c.quantity)||c.quantity<1||c.quantity>100||!(c.manualPrice===null||num(c.manualPrice,25000))||!(c.sku===null||typeof c.sku==='string'&&/^\d{1,10}$/.test(c.sku)))throw Error('Ongeldig onderdeel.');
   if(c.sku&&!catalog.some(p=>p.sku===c.sku)&&previous[group]?.[slot]?.sku!==c.sku)throw Error('Onbekend catalogusonderdeel.');
   const specs={};
   if(!c.specs||typeof c.specs!=='object'||Array.isArray(c.specs))throw Error('Ongeldige specificaties.');
   for(const [key,value] of Object.entries(c.specs)){
    const type=specFields[slot][key];if(!type)throw Error('Onbekende specificatie.');
    if(type==='text'&&typeof value==='string'&&value.length<=150){if(value.trim())specs[key]=value.trim()}
    else if(type==='number'&&num(value,100000)&&value>0&&(!['ramSlots','modules'].includes(key)||Number.isInteger(value)))specs[key]=value;
    else throw Error('Ongeldige specificatie.');
   }
   clean[group][slot]={name:c.name.trim(),quantity:c.quantity,manualPrice:c.manualPrice===null?null:round(c.manualPrice),sku:c.sku,specs};
  }
 }
 return clean;
}
export function compatibility(build){
 const c=Object.fromEntries(slots.map(s=>[s,build.planned[s]||build.current[s]]));
 const checks=[];
 const compare=(id,label,pair,predicate,why)=>{
  if(pair.some(v=>v===undefined||v===null||v===''||(Array.isArray(v)&&!v.length)))checks.push({id,label,status:'unknown',detail:'Vul de ontbrekende onderdelen of specificaties in.'});
  else{const ok=predicate(...pair);checks.push({id,label,status:ok?'ok':'conflict',detail:why(...pair)})}
 };
 const s=(part,key)=>c[part]?.specs?.[key];
 compare('socket','CPU ↔ moederbord',[s('cpu','socket'),s('motherboard','socket')],(a,b)=>norm(a)===norm(b),(a,b)=>a+' / '+b);
 compare('ram','RAM ↔ moederbord',[s('ram','ramType'),s('motherboard','ramType')],(a,b)=>norm(a)===norm(b),(a,b)=>a+' / '+b);
 compare('ramSlots','RAM-modules ↔ DIMM-slots',[s('ram','modules')*c.ram?.quantity||undefined,s('motherboard','ramSlots')],(a,b)=>a<=b,(a,b)=>a+' modules / '+b+' slots');
 compare('ramCapacity','RAM-capaciteit ↔ moederbord',[s('ram','capacityGb')*c.ram?.quantity||undefined,s('motherboard','maxRamGb')],(a,b)=>a<=b,(a,b)=>a+' GB / maximaal '+b+' GB');
 compare('form','Moederbord ↔ behuizing',[s('motherboard','formFactor'),list(s('case','motherboardFormats'))],(a,b)=>b.includes(norm(a)),(a,b)=>a+' / '+b.join(', '));
 compare('gpuLength','Videokaart ↔ behuizing',[s('gpu','lengthMm'),s('case','maxGpuMm')],(a,b)=>a<=b,(a,b)=>a+' mm / maximaal '+b+' mm');
 compare('psu','Voeding ↔ aanbevolen GPU-voeding',[s('psu','watts'),s('gpu','recommendedPsuW')],(a,b)=>a>=b,(a,b)=>a+' W / GPU-aanbeveling '+b+' W (geen volledige vermogensberekening)');
 compare('psuForm','Voeding ↔ behuizing',[s('psu','formFactor'),list(s('case','psuFormats'))],(a,b)=>b.includes(norm(a)),(a,b)=>a+' / '+b.join(', '));
 compare('coolerSocket','Koeler ↔ CPU-socket',[s('cpu','socket'),list(s('cooler','sockets'))],(a,b)=>b.includes(norm(a)),(a,b)=>a+' / '+b.join(', '));
 if(s('cooler','radiatorMm'))compare('radiator','Radiator ↔ behuizing',[s('cooler','radiatorMm'),list(s('case','radiatorsMm'))],(a,b)=>b.includes(norm(a)),(a,b)=>a+' mm / '+b.join(', ')+' mm');
 else compare('coolerHeight','Luchtkoeler ↔ behuizing',[s('cooler','heightMm'),s('case','maxCoolerMm')],(a,b)=>a<=b,(a,b)=>a+' mm / maximaal '+b+' mm');
 return checks;
}
export function quoteOffers(offers,sku,quantity=1){
 return offers.filter(o=>o.sku===sku&&Number.isFinite(o.price)&&o.price>0).map(o=>{
 const shipping=typeof o.shipping==='number'&&Number.isFinite(o.shipping)&&o.shipping>=0?o.shipping:null;
 // Shipping is a recorded single-product offer; do not assume multi-unit/cart rates.
 return {...o,subtotal:round(o.price*quantity),shipping,delivered:shipping!==null&&quantity===1?round(o.price+shipping):null};
 }).sort((a,b)=>(a.delivered===null)-(b.delivered===null)||(a.delivered??a.subtotal)-(b.delivered??b.subtotal));
}
export function budgetSummary(build,offers,today=amsterdamDay()){
 let knownTotal=0,unpriced=0,unknownShipping=0,stale=0;
 const lines=Object.entries(build.planned).map(([slot,c])=>{
  const quotes=c.sku?quoteOffers(offers,c.sku,c.quantity):[];
  // A dated estimate is useful, but avoid asserting availability for missing/unknown stock.
  const eligible=quotes.filter(o=>['Op voorraad','Bestelbaar'].includes(o.stock));
  const fresh=eligible.filter(o=>o.date===today);
  const candidates=fresh.length?fresh:eligible;
  const best=candidates[0]||null;
  const subtotal=best?.subtotal??(c.manualPrice===null?null:round(c.manualPrice*c.quantity));
  const estimated=best?.delivered??subtotal;
  if(estimated===null)unpriced++;else {knownTotal+=estimated;if(!best||best.delivered===null)unknownShipping++}
  if(best&&best.date!==today)stale++;
  return {slot,name:c.name,quantity:c.quantity,estimate:estimated,subtotal,shipping:best?.delivered!==null&&best?.delivered!==undefined?best.shipping:null,quote:best,quotes,manual:!best&&subtotal!==null};
 });
 return {lines,knownTotal:round(knownTotal),unpriced,unknownShipping,stale,budget:build.budget,remaining:build.budget===null?null:round(build.budget-knownTotal),complete:unpriced===0&&unknownShipping===0&&stale===0};
}
export function createUpgrade(env,catalog){
 const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
 const key='upgrade/build.json';
 async function snapshot(){
  const build=await getObject(env,key,blank());
  return {build,checks:compatibility(build),budget:budgetSummary(build,await priceRead(env))};
 }
 return {async route(req){
  const u=new URL(req.url);
  if(u.pathname!=='/api/upgrade')return json({error:'Niet gevonden'},404);
  if(req.method==='GET')return json(await snapshot());
  if(req.method!=='POST')return json({error:'Niet gevonden'},404);
  try{
   const body=await req.json(),previous=await getObject(env,key,blank());
   const build=validateBuild(body,catalog(),previous);
   await env.UPDATES.put(key,JSON.stringify(build));return json(await snapshot());
  }catch(e){return json({error:e.message},400)}
 }};
}
