const slots=['10:00','12:00','20:00','22:00'];
const categories=['Gratis games','Steam','Releases','Hardware','Ramageddon','Gamescom','Overzicht'];
const item={type:'object',properties:{category:{type:'string',enum:categories},title:{type:'string',maxLength:140},details:{type:'string',maxLength:650},url:{type:'string',maxLength:400}},required:['category','title','details'],additionalProperties:false};
const schema={type:'object',properties:{date:{type:'string',description:'YYYY-MM-DD, Europe/Amsterdam'},slot:{type:'string',enum:slots},items:{type:'array',minItems:1,maxItems:9,items:item}},required:['date','slot','items'],additionalProperties:false};
const tools=[
{name:'read_gaming_updates',description:'Read the private Gaming Command Center feed, newest first.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
{name:'save_gaming_update',description:'Save one Dutch gaming briefing to the owner-private dashboard, keyed by local date and scheduled slot; retries replace rather than duplicate it. Do not include private wishlist URLs or personal secrets.',inputSchema:schema}];
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const sku = [];
const priceOffer={type:'object',properties:{sku:{type:'string',enum:sku},shop:{type:'string',maxLength:40},price:{type:'number',minimum:.01,maximum:25000},shipping:{type:'number',minimum:0,maximum:1000},stock:{type:'string',enum:['Op voorraad','Bestelbaar','Uitverkocht','Onbekend']},url:{type:'string',maxLength:480}},required:['sku','shop','price','stock','url'],additionalProperties:false};
const priceTools=[
 {name:'save_price_comparison',description:'Save verified EUR offers (including VAT) for exact Megekko wishlist SKU variants. Never submit unverified matches. Omit shipping if unknown; same day merges refreshed SKU/shop offers.',inputSchema:{type:'object',properties:{date:{type:'string',description:'YYYY-MM-DD, Europe/Amsterdam'},offers:{type:'array',minItems:1,maxItems:42,items:priceOffer}},required:['date','offers'],additionalProperties:false}},
 {name:'read_price_comparison',description:'Read the private dashboard’s latest recorded merchant offers with source and date.',inputSchema:{type:'object',properties:{},additionalProperties:false}}
];
const baseNames={'45024':'Behuizing & koeling','53757':'Processor, moederbord & RAM'};
async function getObject(env,k,fallback){const x=await env.UPDATES.get(k);return x?x.json():fallback}
// Alternate's title and identifiers conflict for these listings. Keep raw historical
// evidence, but exclude these URLs from the exact-variant comparison and chart.
function quarantinedOffer(offer){
 if(offer?.sku!=='1167136')return false;
 try{const u=new URL(offer.url);return /(^|\.)alternate\.(nl|de|be)$/i.test(u.hostname)&&/\/(100176662|100155217)(?:\/|$)/.test(u.pathname);}
 catch{return false}
}
async function priceRead(env){return (await getObject(env,'pricing/latest.json',[])).filter(o=>!quarantinedOffer(o))}

function validateOffers(x){
 if(!x||!validDate(x.date)||!Array.isArray(x.offers)||x.offers.length<1||x.offers.length>42)throw Error('Provide a dated batch of 1–42 verified offers.');
 return x.offers.map(o=>{
  if(!o||!sku.includes(o.sku)||typeof o.shop!=='string'||!o.shop.trim()||o.shop.length>40||typeof o.price!=='number'||!(o.price>0&&o.price<=25000)||!priceOffer.properties.stock.enum.includes(o.stock)||typeof o.url!=='string'||o.url.length>480)throw Error('Invalid offer.');
  if(o.shipping!==undefined&&!(typeof o.shipping==='number'&&o.shipping>=0&&o.shipping<=1000))throw Error('Invalid shipping.');
  const url=new URL(o.url);
  if(quarantinedOffer(o))throw Error('Conflicting merchant product identifiers; this listing is excluded.');
  if(url.protocol!=='https:'||url.username||url.password||!url.hostname.includes('.')||url.hostname.endsWith('.local')||/^\d+\.\d+\.\d+\.\d+$/.test(url.hostname)||url.pathname.startsWith('/account/'))throw Error('Use a public shop product URL.');
  return {date:x.date,sku:o.sku,shop:o.shop.trim(),price:Math.round(o.price*100)/100,shipping:o.shipping===undefined?null:Math.round(o.shipping*100)/100,stock:o.stock,url:url.href};
 });
}
async function priceSave(env,x){
 const offers=validateOffers(x), latest=await priceRead(env);
 const key=x=>x.sku+'|'+x.shop.toLowerCase();
 const byShop=new Map(latest.map(x=>[key(x),x]));
 for(const o of offers){const k=key(o); if(!byShop.has(k)||byShop.get(k).date<=o.date)byShop.set(k,o)}
 await env.UPDATES.put('pricing/latest.json',JSON.stringify([...byShop.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,100)));
 const day='pricing/days/'+x.date+'.json';
 const merged=new Map((await getObject(env,day,[])).map(x=>[key(x),x]));for(const o of offers)merged.set(key(o),o);
 const values=[...merged.values()].slice(0,100);await env.UPDATES.put(day,JSON.stringify(values));await saveHistory(env,'pricing/history.json',x.date,values);
 env.onPricesChanged?.('hardware',x.date);
 return {saved:true,total:offers.length,date:x.date}
}
async function namesRoute(req,env){
 if(req.method==='GET')return json({names:{...baseNames,...await getObject(env,'preferences/list-names.json',{})}});
 if(req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||!(req.headers.get('content-type')||'').includes('application/json'))return json({error:'Not allowed'},403);
 try{const raw=await req.text();if(raw.length>900)return json({error:'Too large'},413);
 const v=JSON.parse(raw);const names={};for(const k of Object.keys(baseNames)){
  if(typeof v[k]!=='string'||!v[k].trim()||v[k].length>52)return json({error:'Kies per lijst een naam van 1–52 tekens.'},400);
  names[k]=v[k].trim();
 }
 await env.UPDATES.put('preferences/list-names.json',JSON.stringify(names));return json({names});
 }catch{return json({error:'Opslaan is niet gelukt.'},400)}
}


const STEAM_API='https://api.steampowered.com';
let steamInFlight;
const publicSteam=async(path,params)=>{const u=new URL(path,STEAM_API);for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
 const r=await fetch(u,{headers:{accept:'application/json'},signal:AbortSignal.timeout(14000)});if(!r.ok)throw Error('Steam gaf HTTP '+r.status);return (await r.json()).response;
};
const amsterdamDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function steamPrice(o,currency){
 const a=o?.final_price_in_cents, label=o?.formatted_final_price;
 if(typeof a!=='string'||!/^\d{1,9}$/.test(a)||typeof label!=='string'||!(currency==='EUR'?label.includes('€'):label.includes('₴')))return null;
 const n=Number(a);return {amount:n/100,discount:Math.max(0,Math.min(100,Number(o.discount_pct)||0)), label};
}
async function steamRegion(ids,country){
 const out=new Map(), queue=[];
 for(let i=0;i<ids.length;i+=48)queue.push(ids.slice(i,i+48));
 for(let i=0;i<queue.length;i+=3){
  const lot=await Promise.all(queue.slice(i,i+3).map(batch=>publicSteam('/IStoreBrowseService/GetItems/v1/',{input_json:JSON.stringify({ids:batch.map(appid=>({appid})),context:{language:'english',country_code:country},data_request:{include_assets:true,include_release:true}})})));
  for(const batch of lot){if(!Array.isArray(batch?.store_items))throw Error('Steam returned no catalog items');for(const v of batch.store_items)if(v?.success===1&&v?.appid)out.set(v.appid,v)}
 }
 return out;
}
async function refreshSteam(env){
 if(steamInFlight)return steamInFlight;
 steamInFlight=(async()=>{
  const date=amsterdamDay(), current=await getObject(env,'steam/latest.json',null);
  if(current?.date===date&&Array.isArray(current?.items))return {alreadyFresh:true,count:current.items.length,date};
  const steamId=env.steamId||process.env.STEAM_ID;
  if(!/^\d{17}$/.test(steamId||''))throw Error('Stel STEAM_ID in voor je publieke Steam-wensenlijst.');
  const data=await publicSteam('/IWishlistService/GetWishlist/v1/',{steamid:steamId});
  if(!Array.isArray(data?.items)||data.items.length>700)throw Error('Steam wishlist is unavailable or outside the supported size.');
  const order=[...new Map(data.items.filter(x=>Number.isSafeInteger(x?.appid)&&x.appid>0).map(x=>[x.appid,x])).values()];
  const ids=order.map(x=>x.appid);
  const [nl,ua]=await Promise.all([steamRegion(ids,'NL'),steamRegion(ids,'UA')]);
  const items=order.map(w=>{
   const n=nl.get(w.appid),u=ua.get(w.appid), d=n??u;
   return {id:w.appid,name:typeof d?.name==='string'?d.name.slice(0,160):'Steam-app '+w.appid,r:Number(w.priority)||0,added:Number(w.date_added)||0,type:d?.type??null,
      eur:steamPrice(n?.best_purchase_option,'EUR'),uah:steamPrice(u?.best_purchase_option,'UAH'),release:Number(d?.release?.steam_release_date)||null};
  }).sort((a,b)=>(a.r||99999)-(b.r||99999)||b.added-a.added);
  if(nl.size<ids.length*.8||ua.size<ids.length*.8)throw Error('Steam returned too few catalog matches. Previous snapshot kept.');
  const observations=Object.fromEntries(items.filter(x=>x.eur||x.uah).map(x=>[x.id,[x.eur?.amount??null,x.uah?.amount??null]]));await env.UPDATES.put('steam/days/'+date+'.json',JSON.stringify(observations));await saveHistory(env,'steam/history.json',date,observations);
  await env.UPDATES.put('steam/latest.json',JSON.stringify({date,items,known:nl.size,uaKnown:ua.size}));
  env.onPricesChanged?.('steam',date);
  return {count:items.length,known:nl.size,uaKnown:ua.size,date};
 })();
 try{return await steamInFlight}finally{steamInFlight=null}
}
async function saveHistory(env,key,date,data){
 const history=await getObject(env,key,{});history[date]=data;
 const recent=Object.fromEntries(Object.entries(history).sort(([a],[b])=>a.localeCompare(b)).slice(-100));
 await env.UPDATES.put(key,JSON.stringify(recent));
}
async function historyDays(env,key,days,mapper){
 const since=new Date(Date.now()-(days-1)*86400000).toISOString().slice(0,10);
 const all=await getObject(env,key,{});
 return Object.entries(all).filter(([date])=>date>=since).sort(([a],[b])=>a.localeCompare(b)).map(([date,data])=>mapper({date,data})).filter(Boolean);
}
async function historyRoute(req,env,kind){
 const u=new URL(req.url),id=u.searchParams.get('id')??'', range=Number(u.searchParams.get('days')??30);
 const days=[7,30,90].includes(range)?range:30;
 if(kind==='steam'){
  if(!/^\d{1,10}$/.test(id))return json({error:'Invalid Steam app'},400);
  const history=await historyDays(env,'steam/history.json',days,({date,data})=>data?.[id]?{date,eur:data[id][0],uah:data[id][1]}:null);
  return json({history});
 }
 if(!sku.includes(id))return json({error:'Invalid SKU'},400);
 const history=await historyDays(env,'pricing/history.json',days,({date,data})=>{
  const offers=Array.isArray(data)?data.filter(x=>x.sku===id&&!quarantinedOffer(x)):[];
  return offers.length?{date,offers}:null;
 });return json({history});
}
const steamTools=[
 {name:'refresh_steam_wishlist',description:'Fetch the configured public Steam wishlist via Steam and save today’s exact regional EUR and UAH store-price observations. Run once per day; no account or purchases.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'read_steam_wishlist_status',description:'Read the private dashboard wishlist count and date, plus a short list of Steam sale candidates.',inputSchema:{type:'object',properties:{},additionalProperties:false}}
];
const sameOrigin=req=>req.headers.get('origin')===new URL(req.url).origin;

function validate(input){
 if(!input||!validDate(input.date)||!slots.includes(input.slot)||!Array.isArray(input.items)||input.items.length<1||input.items.length>9)throw Error('Expect date, scheduled slot, and 1 to 9 items.');
 const items=input.items.map(x=>{
  if(!x||!categories.includes(x.category)||typeof x.title!=='string'||!x.title.trim()||x.title.length>140||typeof x.details!=='string'||!x.details.trim()||x.details.length>650)throw Error('Invalid item.');
  let url='';if(x.url){if(typeof x.url!=='string'||x.url.length>400)throw Error('Invalid source URL.');const u=new URL(x.url);if(u.protocol!=='https:'||u.username||u.password||(/(^|\.)megekko\.nl$/i.test(u.hostname)&&u.pathname.startsWith('/account/')))throw Error('Use a public HTTPS source URL.');url=u.href}
  return {category:x.category,title:x.title.trim(),details:x.details.trim(),url}
 });return {date:input.date,slot:input.slot,items};
}
const key=x=>'updates/'+x.date+'/'+x.slot.replace(':','')+'.json';
async function read(env){
 const l=await env.UPDATES.list({prefix:'updates/',limit:128,startAfter:'updates/'+new Date(Date.now()-14*86400000).toISOString().slice(0,10)});const keys=l.objects.map(o=>o.key).sort().reverse().slice(0,24);
 const rows=await Promise.all(keys.map(async k=>{const o=await env.UPDATES.get(k);return o?o.json():null}));return rows.filter(Boolean);
}
const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const content=x=>({content:[{type:'text',text:JSON.stringify(x)}]});
async function rpc(req,env){
 let body;try{const raw=await req.text();if(raw.length>16000)return json({error:'Request too large'},413);body=JSON.parse(raw)}catch{return json({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
 if(!body||typeof body!=='object'||Array.isArray(body))return json({jsonrpc:'2.0',id:null,error:{code:-32600,message:'Invalid request'}},400);
 const respond=x=>json({jsonrpc:'2.0',id:body.id??null,result:x});
 if(body.method==='server/discover')return respond({supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(body.method==='initialize')return respond({protocolVersion:body.params?.protocolVersion??'2026-07-28',capabilities:{tools:{}},serverInfo:{name:'gaming-command-center',version:'1.2.1'}});
 if(body.method?.startsWith('notifications/'))return new Response(null,{status:202});
 if(body.method==='tools/list')return respond({tools:[...tools,...priceTools,...steamTools]});
 if(body.method==='tools/call'){
  try{
   if(body.params?.name==='refresh_steam_wishlist')return respond(content(await refreshSteam(env)));
   if(body.params?.name==='read_steam_wishlist_status'){
    const v=await getObject(env,'steam/latest.json',null);
    return respond(content(v?{date:v.date,count:v.items.length,deals:v.items.filter(x=>x.eur?.discount||x.uah?.discount).sort((a,b)=>(b.eur?.discount||0)-(a.eur?.discount||0)).slice(0,12)}:{count:0}));
   }
   if(body.params?.name==='read_price_comparison')return respond(content({offers:await priceRead(env)}));
   if(body.params?.name==='save_price_comparison')return respond(content(await priceSave(env,body.params.arguments)));
   if(body.params?.name==='read_gaming_updates')return respond(content({updates:await read(env)}));
   if(body.params?.name==='save_gaming_update'){
    const update=validate(body.params.arguments);await env.UPDATES.put(key(update),JSON.stringify(update),{httpMetadata:{contentType:'application/json'}});
    return respond(content({saved:true,date:update.date,slot:update.slot,total:update.items.length}));
   }
   return respond({...content({error:'Unknown tool'}),isError:true});
  }catch(e){return respond({...content({error:e.message}),isError:true})}
 }
 return json({jsonrpc:'2.0',id:body.id??null,error:{code:-32601,message:'Method not found'}});
}
export default {async fetch(req,env){
 const p=new URL(req.url).pathname;
 // The owner-private Sites dispatcher authenticates browser, Site-app, and supported service requests.
 if(p==='/api/steam'&&req.method==='GET')return json(await getObject(env,'steam/latest.json',{date:null,items:[]}));
 if(p==='/api/steam/refresh'&&req.method==='POST'){
  if(!sameOrigin(req))return json({error:'Not allowed'},403);
  try{return json(await refreshSteam(env))}catch{return json({error:'Steam niet bereikbaar. Eerdere metingen blijven bewaard.'},503)}
 }
 if(p==='/api/history/steam'&&req.method==='GET')return historyRoute(req,env,'steam');
 if(p==='/api/history/hardware'&&req.method==='GET')return historyRoute(req,env,'hardware');
 if(p==='/api/list-names')return namesRoute(req,env);
 if(p==='/api/prices'&&req.method==='GET'){try{return json({offers:await priceRead(env)})}catch{return json({error:'Prices unavailable'},503)}}
 if(p==='/mcp'&&req.method==='POST')return rpc(req,env);
 if(p==='/api/updates'&&req.method==='GET'){try{return json({updates:await read(env)})}catch{return json({error:'Feed unavailable'},503)}}
 if(p==='/'&&req.method==='GET')return new Response(env.PAGE,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
 return new Response('Not found',{status:404});
}};

export { quarantinedOffer, refreshSteam, priceSave, priceRead, read, validate, key, getObject, saveHistory, amsterdamDay };
