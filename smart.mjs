import {randomUUID} from 'node:crypto';
import {amsterdamDay, quarantinedOffer} from './logic.mjs';

const defaults={currency:'EUR',startTab:'updates',alertsEnabled:true};
const tabs=['updates','games','steam','hardware','compare','claims','ram','gamescom','assistant','sources','alerts','notifications','settings','upgrade','claimer','library','deals','statistics'];
const idPattern=/^\d{1,10}$/;
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const validPrice=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const money=(n,c)=>new Intl.NumberFormat('nl-NL',{style:'currency',currency:c}).format(n);
const claimKey=x=>JSON.stringify([x.date,x.platform,x.title,x.url]);
function cleanClaim(x){
 if(!x||!validDate(x.date)||typeof x.platform!=='string'||!x.platform.trim()||x.platform.length>45||typeof x.title!=='string'||!x.title.trim()||x.title.length>220||typeof x.store!=='string'||x.store.length>60||typeof x.url!=='string'||x.url.length>450)throw Error('Ongeldige claimregel.');
 if(x.url){const u=new URL(x.url);if(u.protocol!=='https:'||u.username||u.password)throw Error('Ongeldige claimlink.')}
 return {date:x.date,platform:x.platform,store:x.store,title:x.title,url:x.url};
}
export function createSmart(store,catalog){
 const db=store.db;
 const get=db.prepare('SELECT v FROM kv WHERE k=?'), put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v'), prefix=db.prepare('SELECT k,v FROM kv WHERE substr(k,1,length(?))=? ORDER BY k');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f};
 const write=(k,v)=>put.run(k,JSON.stringify(v));
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}};
 const settings=()=>({...defaults,...read('smart/settings',{})});
 const alerts=()=>read('smart/alerts',[]);
 const notifications=()=>read('smart/notifications',[]);
 const steam=()=>read('steam/latest.json',{date:null,items:[]});
 const hardware=()=>read('pricing/latest.json',[]).filter(o=>!quarantinedOffer(o));
 const label=(kind,id)=>kind==='steam'?steam().items.find(x=>String(x.id)===id)?.name:catalog().find(x=>x.sku===id)?.name;
 function observed(kind,id,currency,date){
  if(kind==='steam'){
   const s=steam(), g=s.items.find(x=>String(x.id)===id);
   const p=g?.[currency.toLowerCase()]?.amount;
   return s.date===date&&validPrice(p)?{price:p,date,url:'https://store.steampowered.com/app/'+id+'/'}:null;
  }
  const o=hardware().filter(x=>x.sku===id&&x.date===date&&validPrice(x.price)&&x.stock!=='Uitverkocht'&&x.stock!=='Onbekend').sort((a,b)=>a.price-b.price)[0];
  return o?{price:o.price,date,shop:o.shop,url:o.url}:null;
 }
 function evaluate(kind,date=amsterdamDay()){
  if(date!==amsterdamDay()||!settings().alertsEnabled)return;
  return tx(()=>{
   const list=alerts(), notes=notifications();let changed=false;
   for(const a of list){
    if(a.kind!==kind||!a.enabled)continue;
    const o=observed(kind,a.productId,a.currency,date);if(!o)continue;
    const hit=o.price<=a.target;
    if(hit&&!a.hit){
     notes.unshift({id:randomUUID(),type:'price',alertId:a.id,title:a.name,details:money(o.price,a.currency)+' · doel '+money(a.target,a.currency)+(o.shop?' · '+o.shop:'')+' · productprijs, excl. eventuele verzending',date:o.date,createdAt:new Date().toISOString(),url:o.url,read:false});
    }
    a.hit=hit;a.last=o;changed=true;
   }
   if(changed){write('smart/alerts',list);write('smart/notifications',notes)}
  });
 }
 // Existing date snapshots outlive the rolling 100-day chart. Include the
 // imported seed history as well, even when it has no separate day key.
 function lowest(kind,id){
  const min={};
  const add=(c,price,date,shop,url)=>{if(!validPrice(price)||!validDate(date))return;if(!min[c]||price<min[c].price||(price===min[c].price&&date<min[c].date))min[c]={price,date,...(shop?{shop}:{}),...(url?{url}:{})}};
  const consume=(date,data)=>{
   if(kind==='steam'){const p=data?.[id];if(Array.isArray(p)){add('EUR',p[0],date);add('UAH',p[1],date)}}
   else if(Array.isArray(data))for(const o of data)if(o.sku===id&&!quarantinedOffer(o))add('EUR',o.price,date,o.shop,o.url);
  };
  const base=kind==='steam'?'steam':'pricing';
  for(const [date,data] of Object.entries(read(base+'/history.json',{})))consume(date,data);
  for(const row of prefix.all(base+'/days/',base+'/days/'))consume(row.k.slice((base+'/days/').length,-5),JSON.parse(row.v));
  if(kind==='steam'){const s=steam(),g=s.items.find(x=>String(x.id)===id);if(g){add('EUR',g.eur?.amount,s.date);add('UAH',g.uah?.amount,s.date)}}
  else for(const o of hardware())if(o.sku===id)add('EUR',o.price,o.date,o.shop,o.url);
  return min;
 }
 function saveAlert(x){
  if(!x||!['steam','hardware'].includes(x.kind)||typeof x.productId!=='string'||!idPattern.test(x.productId)||!['EUR','UAH'].includes(x.currency)||(x.kind==='hardware'&&x.currency!=='EUR')||!validPrice(x.target)||x.target>1000000||typeof x.enabled!=='boolean')throw Error('Kies een geldig product, valuta en doelprijs.');
  const existing=alerts().find(a=>a.id===x.id);
  if(x.id&&!existing)throw Error('Prijsalarm bestaat niet.');
  const name=label(x.kind,x.productId)||(existing?.kind===x.kind&&existing?.productId===x.productId?existing.name:null);
  if(!name)throw Error('Product niet gevonden.');
  const target=Math.round(x.target*100)/100;
  const list=alerts();if(!existing&&list.length>=1000)throw Error('Maximaal 1000 prijsalarmen.');
  const same=existing&&existing.kind===x.kind&&existing.productId===x.productId&&existing.currency===x.currency&&existing.target===target&&existing.enabled===x.enabled;
  const a={id:existing?.id||randomUUID(),kind:x.kind,productId:x.productId,currency:x.currency,target,enabled:x.enabled,name,hit:same?existing.hit:false,last:same?existing.last??null:null};
  write('smart/alerts',[...list.filter(v=>v.id!==a.id),a]);evaluate(a.kind);return alerts();
 }
 const response=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
 async function route(req){
  const u=new URL(req.url),p=u.pathname;
  if(req.method==='GET'){
   if(p==='/api/smart/settings')return response(settings());
   if(p==='/api/smart/alerts')return response({alerts:alerts()});
   if(p==='/api/smart/notifications'){const list=notifications();return response({notifications:list.slice(0,500),unread:list.filter(x=>!x.read).length,total:list.length})}
   if(p==='/api/smart/claims')return response({claims:read('smart/claims',[])});
   if(p==='/api/smart/lowest'){const kind=u.searchParams.get('kind'),id=u.searchParams.get('id');if(!['steam','hardware'].includes(kind)||!idPattern.test(id||''))return response({error:'Ongeldig product'},400);return response({lowest:lowest(kind,id)})}
  }
  if(req.method!=='POST')return response({error:'Niet gevonden'},404);
  try{
   const x=await req.json();
   if(p==='/api/smart/settings'){
    if(!x||!['EUR','UAH','Beide'].includes(x.currency)||!tabs.includes(x.startTab)||typeof x.alertsEnabled!=='boolean')throw Error('Ongeldige instellingen.');
    const next={currency:x.currency,startTab:x.startTab,alertsEnabled:x.alertsEnabled};write('smart/settings',next);evaluate('steam');evaluate('hardware');return response(next);
   }
   if(p==='/api/smart/alerts')return response({alerts:saveAlert(x)});
   if(p==='/api/smart/alerts/delete'){
    if(typeof x?.id!=='string'||!alerts().some(a=>a.id===x.id))throw Error('Prijsalarm bestaat niet.');
    const list=alerts().filter(a=>a.id!==x.id);write('smart/alerts',list);return response({alerts:list});
   }
   if(p==='/api/smart/notifications/read'){
    if(x?.all!==true&&typeof x?.id!=='string')throw Error('Kies een melding.');
    return response(tx(()=>{const list=notifications().map(n=>x.all===true||n.id===x.id?{...n,read:true}:n);write('smart/notifications',list);return {unread:list.filter(n=>!n.read).length}}));
   }
   if(p==='/api/smart/claims'){
    if(!Array.isArray(x?.claims)||x.claims.length>100)throw Error('Maximaal 100 claims per verzoek.');
    const incoming=x.claims.map(cleanClaim);
    return response(tx(()=>{const list=read('smart/claims',[]),map=new Map(list.map(c=>[claimKey(c),c]));let added=0;for(const c of incoming){const k=claimKey(c);if(!map.has(k)){map.set(k,c);added++}}const claims=[...map.values()].sort((a,b)=>b.date.localeCompare(a.date));if(claims.length>50000)throw Error('Claimlimiet bereikt; bestaande claims blijven behouden.');write('smart/claims',claims);return {added,total:claims.length}}));
   }
   return response({error:'Niet gevonden'},404);
  }catch(e){return response({error:e.message},400)}
 }
 return {route,evaluate,lowest};
}
