import {randomUUID} from 'node:crypto';
import {amsterdamDay,quarantinedOffer} from './logic.mjs';
import {parseOffer} from './collectors.mjs';

const validDay=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1000000;
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const text=(x,n)=>typeof x==='string'?x.trim().slice(0,n):'';
const own=(o,k)=>Object.hasOwn(o,k);
const money=(x,c)=>new Intl.NumberFormat('nl-NL',{style:'currency',currency:c}).format(x);
const itemId=x=>typeof x==='string'&&/^(steam:\d{1,10}|hw:\d{1,10}|itad:[0-9a-f-]{36})$/i.test(x);
const urlOK=x=>{try{const u=new URL(x);return typeof x==='string'&&x.length<=2000&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port?x:null}catch{return null}};
const eur=x=>x?.currency==='EUR'&&num(x.amount)?x.amount:null;
const hwShops={'Azerty':['azerty.nl','www.azerty.nl'],'Alternate':['alternate.nl','www.alternate.nl'],'Megekko':['megekko.nl','www.megekko.nl'],'Informatique':['informatique.nl','www.informatique.nl'],'Paradigit':['paradigit.nl','www.paradigit.nl'],'Proshop':['proshop.nl','www.proshop.nl'],'ComputerSalg':['computersalg.nl','www.computersalg.nl'],'Coolblue':['coolblue.nl','www.coolblue.nl'],'MediaMarkt':['mediamarkt.nl','www.mediamarkt.nl']};
export const hardwareShops=Object.keys(hwShops);
export function cleanHardwareSource(x,catalog){
 const p=catalog.find(p=>p.sku===x?.sku),url=urlOK(x?.url);
 if(!p||!url||!own(hwShops,x.shop))throw Error('Kies een bestaand onderdeel en ondersteunde winkel.');
 const u=new URL(url);
 if(!hwShops[x.shop].includes(u.hostname)||u.search||u.hash||u.pathname.length<4||/\/(account|login|cart|checkout|winkelwagen|search|zoeken)(\/|$)/i.test(u.pathname))throw Error('Gebruik een openbare productlink van deze winkel, zonder query of fragment.');
 return {sku:p.sku,shop:x.shop,url,mpn:p.mpn};
}
export function normalizeItadDeal(d,id,title,observedAt){
 const price=eur(d?.price),regular=eur(d?.regular),shop=text(d?.shop?.name,80),url=urlOK(d?.url);
 const stamp=typeof d?.timestamp==='string'&&Number.isFinite(Date.parse(d.timestamp))?d.timestamp:null;
 const expiry=d?.expiry==null?null:typeof d.expiry==='string'&&Number.isFinite(Date.parse(d.expiry))?d.expiry:'invalid';
 if(price===null||!shop||!url||!stamp||expiry==='invalid'||!itemId(id)||!title)return null;
 return {id,title,kind:'game',shop,price,regular,discount:Number.isInteger(d.cut)&&d.cut>=0&&d.cut<=100?d.cut:null,currency:'EUR',url,source:'ITAD',observedAt,stamp,expiry,voucher:text(d.voucher,100)||null,platforms:Array.isArray(d.platforms)?d.platforms.map(x=>typeof x==='string'?text(x,60):text(x?.name,60)).filter(Boolean).slice(0,8):[],drm:Array.isArray(d.drm)?d.drm.map(x=>text(x?.name,60)).filter(Boolean).slice(0,8):[],available:true};
}
export function fresh(o,day=amsterdamDay(),now=Date.now()){
 return o.day===day&&!o.failed&&o.available===true&&(!o.expiry||Date.parse(o.expiry)>now)&&(!o.stamp||(Date.parse(o.stamp)<=now+300000&&Date.parse(o.stamp)>=now-48*3600000));
}
const offerKey=o=>[o.id,o.currency,o.shop.toLowerCase(),o.source,o.voucher||''].join('|');
export function mergeOffers(old,incoming){const map=new Map(old.map(o=>[offerKey(o),o]));for(const o of incoming)map.set(offerKey(o),o);return [...map.values()]}
export function dailyMin(old,incoming){
 const m=new Map(old.map(o=>[offerKey(o),o]));
 for(const o of incoming){if(!o.available||o.failed)continue;const prev=m.get(offerKey(o));if(!prev||o.price<prev.price)m.set(offerKey(o),o)}
 return [...m.values()];
}
export function dealFacts(read,limit=200){
 const x=read('deals/summary',[]);return Array.isArray(x)?x.filter(o=>o.day===amsterdamDay()&&(!o.expiry||Date.parse(o.expiry)>Date.now())).slice(0,limit):[];
}
export function createDeals(store,catalog,{apiKey='',fetcher=fetch,clock=()=>Date.now(),day=amsterdamDay}={}){
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v'),prefix=db.prepare('SELECT k,v FROM kv WHERE substr(k,1,length(?))=? ORDER BY k');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f},write=(k,v)=>put.run(k,JSON.stringify(v));
 const sources=()=>read('deals/hardwareSources',[]),alerts=()=>read('deals/alerts',[]),coupons=()=>read('deals/coupons',[]),stamp=()=>new Date(clock()).toISOString();
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 function baseOffers(){
  const steam=read('steam/latest.json',{date:null,items:[]}),cat=catalog(),rows=[];
  for(const g of steam.items||[])for(const c of ['EUR','UAH']){const p=g[c.toLowerCase()];if(!num(p?.amount)||!validDay(steam.date))continue;rows.push({id:'steam:'+g.id,title:g.name,kind:'game',shop:'Steam',currency:c,price:p.amount,regular:null,discount:Number.isInteger(p.discount)?p.discount:null,source:'Steam',url:'https://store.steampowered.com/app/'+g.id+'/',day:steam.date,available:true,voucher:null,expiry:null})}
  for(const o of read('pricing/latest.json',[])){const p=cat.find(p=>p.sku===o.sku);if(!p||quarantinedOffer(o)||!num(o.price)||!validDay(o.date))continue;rows.push({id:'hw:'+p.sku,title:p.name,kind:'hardware',shop:o.shop,source:'Hardware',currency:'EUR',price:o.price,regular:null,discount:null,url:o.url,day:o.date,shipping:o.shipping??null,available:['Op voorraad','Bestelbaar'].includes(o.stock),stock:o.stock})}
  return rows;
 }
 function allOffers(){
  const cat=catalog(),extra=read('deals/offers',[]).filter(o=>o.kind!=='hardware'||sources().some(s=>'hw:'+s.sku===o.id&&s.shop===o.shop&&s.url===o.url&&cat.some(p=>p.sku===s.sku&&p.mpn===s.mpn)));
  return mergeOffers(baseOffers(),extra);
 }
 function lows(){
  const today=day(),since=new Date(Date.parse(today)-29*86400000).toISOString().slice(0,10),m=new Map(),previous=new Map(),series=new Map(),add=(id,c,p,d,shop)=>{if(!num(p)||!validDay(d))return;const k=id+'|'+c,old=m.get(k);if(!old||p<old.price||p===old.price&&d<old.day)m.set(k,{price:p,day:d,shop:shop||null});if(d<today){const old=previous.get(k);if(!old||p<old.price)previous.set(k,{price:p,day:d})}if(d>=since&&d<=today){if(!series.has(k))series.set(k,new Map());const points=series.get(k);if(!points.has(d)||p<points.get(d))points.set(d,p)}};
  const sh=(d,v)=>{for(const [id,p] of Object.entries(v||{})){if(Array.isArray(p)){add('steam:'+id,'EUR',p[0],d,'Steam');add('steam:'+id,'UAH',p[1],d,'Steam')}}};
  const hw=(d,v)=>{if(Array.isArray(v))for(const o of v)if(!quarantinedOffer(o)&&['Op voorraad','Bestelbaar'].includes(o.stock))add('hw:'+o.sku,'EUR',o.price,d,o.shop)};
  for(const [d,v] of Object.entries(read('steam/history.json',{})))sh(d,v);
  for(const [d,v] of Object.entries(read('pricing/history.json',{})))hw(d,v);
  for(const p of ['steam/days/','pricing/days/','deals/day/'])for(const r of prefix.all(p,p)){const d=r.k.slice(p.length).replace(/\.json$/,'');const v=JSON.parse(r.v);if(p==='steam/days/')sh(d,v);else if(p==='pricing/days/')hw(d,v);else if(Array.isArray(v))for(const o of v)add(o.id,o.currency,o.price,d,o.shop)}
  for(const o of allOffers())if(o.available&&!o.failed&&(!o.stamp||fresh(o,o.day,Date.parse(o.observedAt))))add(o.id,o.currency,o.price,o.day,o.shop);
  return {m,previous,series};
 }
 function snapshot(){
  const today=day(),now=clock(),list=allOffers().map(o=>o.source==='ITAD'&&!apiKey?{...o,failed:true}:o),{m:min,previous,series}=lows(),providerLows=read('deals/providerLows',{}),wishlist=read('steam/latest.json',{items:[]}).items||[],owned=read('library/games',[]),prefs=read('assistant/preferences',{}),ids=new Set(wishlist.map(g=>'steam:'+g.id)),ownedIds=new Set(owned.filter(g=>g.source==='steam').map(g=>g.id)),mapping=read('deals/mapping',{});
  const groups=new Map();
  for(const o of list){const key=o.id+'|'+o.currency;if(!groups.has(key))groups.set(key,{id:o.id,title:o.title,kind:o.kind,currency:o.currency,wishlist:ids.has(o.id)||o.kind==='hardware',owned:ownedIds.has(o.id),offers:[],lowest:min.get(key)||null,previousLow:previous.get(key)||null,history:[...(series.get(key)||[])].sort(([a],[b])=>a.localeCompare(b)).map(([day,price])=>({day,price})),providerLow:o.currency==='EUR'?(providerLows[o.id]||null):null});groups.get(key).offers.push({...o,fresh:fresh(o,today,now)})}
  const out=[...groups.values()].map(g=>{g.offers.sort((a,b)=>Number(b.fresh)-Number(a.fresh)||a.price-b.price||b.day.localeCompare(a.day));const best=g.offers.find(o=>o.fresh)||null;return {...g,best,atLow:!!best&&!!g.previousLow&&best.price<=g.previousLow.price,personal:!!best&&g.wishlist&&!g.owned&&(g.kind==='hardware'||((prefs.currency||'EUR')===g.currency&&(prefs.gameBudget==null||best.price<=prefs.gameBudget)&&(best.discount??0)>=(prefs.preferredDiscount??30)))}}).sort((a,b)=>Number(b.personal)-Number(a.personal)||Number(!!b.best)-Number(!!a.best)||(b.best?.discount??0)-(a.best?.discount??0)||a.title.localeCompare(b.title));
  return {groups:out,alerts:alerts(),sources:sources(),hardwareShops,products:catalog().map(({sku,name,mpn})=>({sku,name,mpn})),coupons:coupons().map(c=>({...c,active:c.expiry>=day()})),status:{configured:!!apiKey,...read('deals/status',{}),tracked:wishlist.length,mapped:wishlist.filter(g=>mapping[g.id]?.id).length},date:day()};
 }
 function evaluate(){
  const snap=snapshot();const facts=snap.groups.filter(g=>g.best&&!g.owned).slice(0,200).map(g=>({id:g.id,title:g.title,currency:g.currency,price:g.best.price,shop:g.best.shop,discount:g.best.discount,source:g.best.source,day:g.best.day,expiry:g.best.expiry,voucher:g.best.voucher,atLocalLow:g.atLow,observedLow:g.lowest,providerLow:g.providerLow,url:g.best.url}));write('deals/summary',facts);
  if(read('smart/settings',{}).alertsEnabled===false)return;
  tx(()=>{const a=alerts(),notes=read('smart/notifications',[]);let changed=false;for(const x of a){if(!x.enabled)continue;const g=snap.groups.find(g=>g.id===x.productId&&g.currency===x.currency);if(!g?.best)continue;const best=g.best,match=x.mode==='low'?!!g.previousLow&&best.price<=g.previousLow.price:best.price<=x.target;if(match&&!x.hit){notes.unshift({id:randomUUID(),type:'price',alertId:x.id,title:g.title,details:'Deal Hunter · '+money(best.price,g.currency)+' · '+best.shop+(x.mode==='low'?' · laagste eerder gemeten prijs':' · doel '+money(x.target,g.currency))+(best.voucher?' · code '+best.voucher:'')+' · controleer voorwaarden en verzending',date:day(),createdAt:stamp(),url:best.url,read:false})}x.hit=match;x.last={price:best.price,day:best.day,shop:best.shop};changed=true}if(changed){write('deals/alerts',a);write('smart/notifications',notes)}});
 }
 let inFlight;
 async function api(path,body){
  const u=new URL(path,'https://api.isthereanydeal.com');
  const r=await fetcher(u,{method:body===undefined?'GET':'POST',headers:{'ITAD-API-Key':apiKey,accept:'application/json',...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(r.status===429){const raw=r.headers.get('retry-after'),seconds=raw&&/^\d+$/.test(raw)?Number(raw):Math.max(300,(Date.parse(raw)-clock())/1000||300);write('deals/backoff',clock()+Math.min(86400,Math.max(300,seconds))*1000)}if(!r.ok)throw Error('ITAD HTTP '+r.status);return r.json();
 }
 async function refresh(){
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   const date=day(),now=stamp(),errors=[],incoming=[],mapping=read('deals/mapping',{}),providerLows=read('deals/providerLows',{}),goodIds=new Set(),failedSources=new Set(),globalComplete=false,wishlist=read('steam/latest.json',{items:[]}).items||[],lookup=new Map(),status={lastAttempt:now,errors,lookups:0,offers:0};
   const add=o=>{if(o)incoming.push({...o,day:date})};
   if(apiKey){
    try{
     if(read('deals/backoff',0)>clock())throw Error('ITAD HTTP 429');
     // Resolve exact Steam app IDs, not fuzzy title matches. 30 uncached lookups per refresh.
     const candidates=wishlist.filter(g=>Number.isSafeInteger(g.id)&&g.id>0).slice(0,700);
     const todo=candidates.filter(g=>!mapping[g.id]?.id&&(!mapping[g.id]?.checkedAt||clock()-Date.parse(mapping[g.id].checkedAt)>7*86400000)).slice(0,30);
     for(const g of todo){const j=await api('/games/lookup/v1?appid='+g.id);if(typeof j?.found!=='boolean'||j.found&&!uuid(j.game?.id))throw Error('ITAD ongeldige lookup');mapping[g.id]={id:j.found?j.game.id:null,checkedAt:now};status.lookups++;write('deals/mapping',mapping)}
     for(const g of candidates)if(uuid(mapping[g.id]?.id))lookup.set(mapping[g.id].id,{id:'steam:'+g.id,title:g.name});
     const ids=[...lookup.keys()];
     for(let i=0;i<ids.length;i+=100){
      const batch=ids.slice(i,i+100),j=await api('/games/prices/v3?country=NL&deals=false&vouchers=true&capacity=20',batch);
      if(!Array.isArray(j))throw Error('ITAD ongeldige prijzen');
      for(const row of j){const g=lookup.get(row.id);if(!g||!batch.includes(row.id)||!Array.isArray(row.deals))continue;const normalized=row.deals.map(d=>normalizeItadDeal(d,g.id,g.title,now)).filter(Boolean);if(row.deals.length&&!normalized.length)continue;goodIds.add(g.id);for(const d of normalized)add(d);const low=eur(row.historyLow?.all);if(low!==null)providerLows[g.id]={price:low,source:'ITAD',country:'NL',checkedAt:now}}
     }
     const global=await api('/deals/v2?country=NL&limit=50&nondeals=false&mature=false');
     if(!Array.isArray(global?.list))throw Error('ITAD ongeldige aanbiedingen');
     for(const g of global.list){if(!uuid(g.id)||!text(g.title,240))continue;const match=lookup.get(g.id);if(match&&goodIds.has(match.id))continue;const id=match?.id||'itad:'+g.id;const o=normalizeItadDeal(g.deal,id,match?.title||text(g.title,240),now);if(o){add(o);goodIds.add(id)}}
     globalComplete=true;status.itadSuccess=now;
    }catch(e){errors.push(/^ITAD HTTP \d{3}$/.test(e.message)?e.message:'ITAD-bron niet betrouwbaar leesbaar; eerdere gegevens behouden.')}
   }
   for(const s of sources()){
    const p=catalog().find(p=>p.sku===s.sku&&p.mpn===s.mpn);if(!p)continue;
    try{cleanHardwareSource(s,catalog());const r=await fetcher(s.url,{headers:{accept:'text/html','user-agent':'PetrovGamingDashboard/1.6 (personal price tracker)'},signal:AbortSignal.timeout(10000),redirect:'error'});if(!r.ok)throw Error();const o=parseOffer(await r.text(),p,s,date);if(!o||quarantinedOffer(o))throw Error();add({id:'hw:'+s.sku,title:p.name,kind:'hardware',shop:s.shop,source:'Extra hardware',currency:'EUR',price:o.price,url:s.url,regular:null,discount:null,available:['Op voorraad','Bestelbaar'].includes(o.stock),stock:o.stock,shipping:null,observedAt:now})}catch{failedSources.add('hw:'+s.sku+'|'+s.shop);errors.push(s.shop+' · '+p.name+': exacte MPN/EUR-prijs niet verifieerbaar')}
   }
   tx(()=>{const prev=read('deals/offers',[]),kept=prev.filter(o=>o.source!=='ITAD'||!goodIds.has(o.id)&&!(globalComplete&&o.id.startsWith('itad:'))).map(o=>o.source==='ITAD'||o.kind==='hardware'&&failedSources.has(o.id+'|'+o.shop)?{...o,failed:true}:o);write('deals/offers',mergeOffers(kept,incoming));const key='deals/day/'+date+'.json';write(key,dailyMin(read(key,[]),incoming.filter(o=>fresh(o,date,clock()))));write('deals/providerLows',providerLows);write('deals/status',{...read('deals/status',{}),...status,offers:incoming.length})});
   evaluate();return snapshot();
  })();try{return await inFlight}finally{inFlight=null}
 }
 function saveAlert(x){const list=alerts(),old=list.find(a=>a.id===x?.id);if(!x||!itemId(x.productId)||!['EUR','UAH'].includes(x.currency)||!['target','low'].includes(x.mode)||x.mode==='target'&&!num(x.target)||typeof x.enabled!=='boolean'||x.id&&!old||!snapshot().groups.some(g=>g.id===x.productId&&g.currency===x.currency))throw Error('Kies een geldig product, valuta en alarm.');if(!old&&list.length>=1000)throw Error('Maximaal 1000 alarmen.');const same=old&&old.productId===x.productId&&old.currency===x.currency&&old.mode===x.mode&&old.target===x.target&&old.enabled===x.enabled;write('deals/alerts',[...list.filter(a=>a.id!==x.id),{id:old?.id||randomUUID(),productId:x.productId,currency:x.currency,mode:x.mode,target:x.mode==='target'?Math.round(x.target*100)/100:null,enabled:x.enabled,hit:same?old.hit:false,last:same?old.last:null}]);evaluate()}
 function saveCoupon(x){if(!x||!text(x.shop,80)||!text(x.code,100)||!urlOK(x.url)||!validDay(x.expiry)||x.expiry<day()||typeof x.conditions!=='string'||x.conditions.length>500)throw Error('Vul winkel, code, geldige einddatum, voorwaarden en HTTPS-bron in.');const rows=coupons();if(rows.length>=500)throw Error('Maximaal 500 codes.');write('deals/coupons',[{id:randomUUID(),shop:text(x.shop,80),code:text(x.code,100),conditions:x.conditions.trim(),url:x.url,expiry:x.expiry,createdAt:stamp()},...rows])}
 const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
 return {snapshot,evaluate,refresh,async daily(slot){if(read('deals/lastSlot','')===slot)return;write('deals/lastSlot',slot);return refresh()},async route(req){const p=new URL(req.url).pathname;if(req.method==='GET'&&p==='/api/deals')return json(snapshot());if(req.method!=='POST')return json({error:'Niet gevonden'},404);try{const x=await req.json();
 if(p==='/api/deals/refresh'){if(clock()-Date.parse(read('deals/status',{}).lastAttempt)<300000&&!inFlight)return json({error:'Wacht minstens vijf minuten tussen broncontroles.'},429);return json(await refresh())}
 if(p==='/api/deals/source'){const s=cleanHardwareSource(x,catalog()),rows=sources().filter(v=>v.sku!==s.sku||v.shop!==s.shop);if(rows.length>=30)throw Error('Maximaal 30 extra bronnen.');write('deals/hardwareSources',[...rows,s])}
 else if(p==='/api/deals/source/delete')write('deals/hardwareSources',sources().filter(s=>s.sku!==x.sku||s.shop!==x.shop));
 else if(p==='/api/deals/alert')saveAlert(x);
 else if(p==='/api/deals/alert/delete')write('deals/alerts',alerts().filter(a=>a.id!==x.id));
 else if(p==='/api/deals/coupon')saveCoupon(x);
 else if(p==='/api/deals/coupon/delete')write('deals/coupons',coupons().filter(c=>c.id!==x.id));
 else return json({error:'Niet gevonden'},404);return json(snapshot())}catch(e){return json({error:e.message},400)}}};
}
