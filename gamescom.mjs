import {createHash,randomUUID} from 'node:crypto';
import {amsterdamDay} from './logic.mjs';
import {fetchText} from './collectors.mjs';

export const event={year:2027,from:'2027-08-23',to:'2027-08-29',publicFrom:'2027-08-26',publicTo:'2027-08-29',onl:'2027-08-24',venue:'Koelnmesse, Keulen',source:'https://www.gamescom.global/en',verifiedOn:'2026-12-23'};
export const sources=[
 {id:'tickets',name:'Officiële ticketpagina',url:'https://www.gamescom.global/en/tickets',pattern:/tickets for private visitors|buy tickets|ticket sales|sold out|ausverkauft|tickets available|coming soon|admission prices|ticket shop/gi},
 {id:'voucher',name:'Officiële voucherbundels',url:'https://gamescomwear.com/en/X-MAS-BOX/',pattern:/X-MAS BOX|single day tickets|all 4.days|sold out|ausverkauft|in stock|out of stock|€\s*\d+[.,]\d{2}|\d+[.,]\d{2}\s*€/gi},
 {id:'event',name:'Gamescom evenement',url:'https://www.gamescom.global/en',pattern:/gamescom 2027|open for public|opening night live|lanxess arena|august 2[3-9]|ticket sales|sold out/gi},
 {id:'hotels',name:'Officiële hotelpagina',url:'https://www.gamescom.global/en/info/hotels',pattern:/hotel booking system|accommodation agency|gamescom camp|overnight stay|hotel service team/gi}
];
const money=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1000000;
const date=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const txt=(x,max=200,required=true)=>{if(typeof x!=='string'||x.length>max||(required&&!x.trim()))throw Error('Ongeldige tekst.');return x.trim()};
const url=x=>{const u=new URL(txt(x,600));if(u.protocol!=='https:'||u.username||u.password||!u.hostname.includes('.'))throw Error('Gebruik een openbare HTTPS-bron.');return u.href};
const round=x=>Math.round(x*100)/100;
export const defaultPlan={budget:null,arrival:'2027-08-25',departure:'2027-08-29',guests:1,rooms:1,origin:'',mode:'train',ticketId:null,hotelId:null,ticketEstimate:null,hotelEstimate:null,travel:null,food:null,extras:null,hotelTarget:null};
export function cleanPlan(x){
 if(!x||!date(x.arrival)||!date(x.departure)||x.arrival>=x.departure||(Date.parse(x.departure)-Date.parse(x.arrival))/86400000>60||!integer(x.guests,1,30)||!integer(x.rooms,1,20)||!['train','car','bus','flight','other'].includes(x.mode))throw Error('Controleer datum, aantal personen, kamers en vervoermiddel.');
 const p={arrival:x.arrival,departure:x.departure,guests:x.guests,rooms:x.rooms,origin:txt(x.origin,150,false),mode:x.mode};
 for(const k of ['budget','ticketEstimate','hotelEstimate','travel','food','extras','hotelTarget']){if(!(x[k]===null||money(x[k])))throw Error('Ongeldig bedrag.');p[k]=x[k]===null?null:round(x[k])}
 for(const k of ['ticketId','hotelId']){if(x[k]!==null&&(typeof x[k]!=='string'||x[k].length>50))throw Error('Ongeldige selectie.');p[k]=x[k]}
 return p;
}
export function cleanTicket(x){
 if(!x||!date(x.observed)||x.observed>amsterdamDay()||!['available','soldout','announced','unknown','reserved'].includes(x.status)||!(x.price===null||money(x.price)))throw Error('Ongeldige ticketmeting.');
 return {name:txt(x.name),provider:txt(x.provider,100),observed:x.observed,status:x.status,price:x.price===null?null:round(x.price),feesIncluded:x.feesIncluded===true,conditions:txt(x.conditions||'',400,false),url:url(x.url)};
}
export function cleanHotel(x){
 if(!x||!date(x.observed)||x.observed>amsterdamDay()||!date(x.arrival)||!date(x.departure)||x.arrival>=x.departure||(Date.parse(x.departure)-Date.parse(x.arrival))/86400000>60||!integer(x.guests,1,30)||!integer(x.rooms,1,20)||!money(x.total)||!['yes','no','unknown'].includes(x.refundable)||!['available','soldout','unknown','reserved'].includes(x.status))throw Error('Ongeldige hotelmeting.');
 return {name:txt(x.name),provider:txt(x.provider,100),observed:x.observed,arrival:x.arrival,departure:x.departure,guests:x.guests,rooms:x.rooms,total:round(x.total),feesIncluded:x.feesIncluded===true,refundable:x.refundable,status:x.status,conditions:txt(x.conditions||'',400,false),url:url(x.url)};
}
const sameTrip=(h,p)=>h.arrival===p.arrival&&h.departure===p.departure&&h.guests===p.guests&&h.rooms===p.rooms;
const comparable=h=>[h.name,h.provider,h.arrival,h.departure,h.guests,h.rooms,h.refundable,h.conditions,h.feesIncluded].map(x=>String(x).toLowerCase()).join('\x1f');
export function hotelComparison(hotels,p){
 const groups=new Map();
 for(const h of hotels.filter(x=>sameTrip(x,p))){
  const k=comparable(h),rows=groups.get(k)||[];rows.push(h);groups.set(k,rows);
 }
 return [...groups.values()].map(rows=>{rows.sort((a,b)=>a.observed.localeCompare(b.observed)||String(a.createdAt||'').localeCompare(String(b.createdAt||'')));const h=rows.at(-1);return {...h,perNight:round(h.total/((Date.parse(h.departure)-Date.parse(h.arrival))/86400000)),history:rows.map(x=>({date:x.observed,total:x.total,status:x.status}))}}).sort((a,b)=>(!['available','reserved'].includes(a.status))-(!['available','reserved'].includes(b.status))||(!a.feesIncluded)-(!b.feesIncluded)||a.total-b.total);
}
export function budgetSummary(plan,tickets,hotels){
 const t=tickets.find(x=>x.id===plan.ticketId),h=hotels.find(x=>x.id===plan.hotelId);
 const ticket=t&&t.price!==null?round(t.price*plan.guests):plan.ticketEstimate;
 const hotel=h&&sameTrip(h,plan)?h.total:plan.hotelEstimate;
 const components={tickets:ticket,hotel,travel:plan.travel,food:plan.food,extras:plan.extras};
 const warnings=[];
 if(plan.ticketId&&(!t||!['available','reserved'].includes(t.status)||!t.feesIncluded))warnings.push('Gekozen ticket: voorraad of toeslagen niet bevestigd.');
 if(t&&t.observed!==amsterdamDay())warnings.push('Ticketprijs is een eerdere meting ('+t.observed+').');
 if(h&&sameTrip(h,plan)&&h.observed!==amsterdamDay())warnings.push('Hotelprijs is een eerdere meting ('+h.observed+').');
 if(plan.hotelId&&(!h||!sameTrip(h,plan)))warnings.push('Gekozen hotel past niet bij de huidige reisdata/bezetting.');
 else if(h&&(!h.feesIncluded||!['available','reserved'].includes(h.status)))warnings.push('Gekozen hotel: voorraad of toeslagen niet bevestigd.');
 const unknown=Object.entries(components).filter(([,v])=>v===null).map(([k])=>k);
 const total=round(Object.values(components).reduce((a,v)=>a+(v??0),0));
 return {components,total,unknown,warnings,remaining:plan.budget===null?null:round(plan.budget-total),complete:!unknown.length&&!warnings.length};
}
export function extractSignals(html,s){
 if(typeof html!=='string'||html.length<30)throw Error('Bron niet leesbaar.');
 const visible=html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&euro;|&#8364;/g,'€').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
 if(/access denied|verify you are human|captcha/i.test(visible.slice(0,400)))throw Error('Bron geblokkeerd.');
 const hits=[...visible.matchAll(new RegExp(s.pattern.source,s.pattern.flags))].map(m=>m[0].toLowerCase().replace(/\s+/g,' '));
 const signals=[...new Set(hits)].sort().slice(0,40);
 if(!signals.length)throw Error('Geen relevante broninformatie gevonden.');
 return {signals,hash:createHash('sha256').update(JSON.stringify(signals)).digest('hex')};
}
export function createGamescom(store,fetcher=fetchText){
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f};
 const write=(k,v)=>put.run(k,JSON.stringify(v));
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 const plan=()=>({...defaultPlan,...read('gamescom/plan',{})});
 const tickets=()=>read('gamescom/tickets',[]),hotels=()=>read('gamescom/hotels',[]),itin=()=>read('gamescom/itinerary',[]);
 const monitoring=()=>read('gamescom/monitor',{lastCheck:null,lastSlot:null,records:{},changes:[]});
 const note=(title,details,url)=>{const n=read('smart/notifications',[]);n.unshift({id:randomUUID(),type:'gamescom',title,details,date:amsterdamDay(),createdAt:new Date().toISOString(),url,read:false});write('smart/notifications',n)};
 function snapshot(){const p=plan(),t=tickets(),h=hotels();return {event,plan:p,tickets:t,hotels:h,comparison:hotelComparison(h,p),itinerary:itin().sort((a,b)=>(a.day+a.time).localeCompare(b.day+b.time)),monitor:monitoring(),budget:budgetSummary(p,t,h),sources:sources.map(({pattern,...s})=>s)}}
 let inFlight;
 async function monitor(slot=null){
  if(inFlight)return inFlight;
  const prev=monitoring();if(slot&&prev.lastSlot===slot)return prev;
  if(!slot&&prev.lastCheck&&Date.now()-Date.parse(prev.lastCheck)<300000)return prev;
  inFlight=(async()=>{
   const at=new Date().toISOString();
   const results=await Promise.all(sources.map(async s=>{try{return {id:s.id,...extractSignals(await fetcher(s.url),s),ok:true}}catch{return {id:s.id,ok:false}}}));
   return tx(()=>{
    const m=monitoring();m.lastCheck=at;if(slot)m.lastSlot=slot;
    for(const result of results){const s=sources.find(x=>x.id===result.id),old=m.records[s.id];
     if(!result.ok){m.records[s.id]={...old,checkedAt:at,ok:false};continue}
     if(old?.hash&&old.hash!==result.hash){
      const added=result.signals.filter(x=>!old.signals.includes(x)),removed=old.signals.filter(x=>!result.signals.includes(x));
      m.changes.unshift({id:s.id,date:at,added,removed});
      note('Gamescom: bron gewijzigd',s.name+' · relevante tekst gewijzigd. Controleer de officiële bron; geen bevestigde ticketvoorraad.',s.url);
     }
     m.records[s.id]={ok:true,checkedAt:at,verifiedAt:at,hash:result.hash,signals:result.signals};
    }
    write('gamescom/monitor',m);return m
   })
  })();try{return await inFlight}finally{inFlight=null}
 }
 const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
 return {monitor,snapshot,async route(req){
  const path=new URL(req.url).pathname;
  if(req.method==='GET'&&path==='/api/gamescom')return json(snapshot());
  if(req.method!=='POST')return json({error:'Niet gevonden'},404);
  try{
   if(path==='/api/gamescom/check'){await monitor();return json(snapshot())}
   const x=await req.json();
   if(path==='/api/gamescom/plan'){
    const p=cleanPlan(x);if(p.ticketId&&!tickets().some(t=>t.id===p.ticketId)||p.hotelId&&!hotels().some(h=>h.id===p.hotelId))throw Error('Gekozen meting bestaat niet.');
    write('gamescom/plan',p);
   }else if(path==='/api/gamescom/ticket'){
    const t=cleanTicket(x);tx(()=>{const list=tickets();if(list.length>=10000)throw Error('Maximaal 10.000 ticketmetingen.');list.unshift({...t,id:randomUUID(),createdAt:new Date().toISOString()});write('gamescom/tickets',list);if(t.status==='available'){const previous=list.slice(1).filter(y=>y.name===t.name&&y.provider===t.provider).sort((a,b)=>b.observed.localeCompare(a.observed))[0];if((!previous||t.observed>=previous.observed)&&previous?.status!=='available')note('Gamescom: ticket beschikbaar gemeld',t.name+' · handmatig opgeslagen meting '+t.observed,t.url)}});
   }else if(path==='/api/gamescom/hotel'){
    const h=cleanHotel(x);tx(()=>{const list=hotels();if(list.length>=10000)throw Error('Maximaal 10.000 hotelmetingen.');const p=plan(),prev=hotelComparison(list,p).find(y=>comparable(y)===comparable(h));list.unshift({...h,id:randomUUID(),createdAt:new Date().toISOString()});write('gamescom/hotels',list);if(sameTrip(h,p)&&p.hotelTarget!==null&&h.feesIncluded&&h.status==='available'&&h.total<=p.hotelTarget&&(!prev||h.observed>=prev.observed)&&(!prev||prev.total>p.hotelTarget||prev.status!=='available'))note('Gamescom: hoteldoelprijs bereikt',h.name+' · '+h.total.toFixed(2)+' EUR, handmatige meting '+h.observed,h.url)});
   }else if(path==='/api/gamescom/itinerary'){
    if(!date(x.day)||typeof x.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time))throw Error('Ongeldige datum/tijd.');
    const item={day:x.day,time:x.time,title:txt(x.title),location:txt(x.location||'',150,false),notes:txt(x.notes||'',400,false)};
    const rows=itin();if(x.id){const i=rows.findIndex(y=>y.id===x.id);if(i<0)throw Error('Activiteit niet gevonden.');rows[i]={...item,id:x.id}}else{if(rows.length>=500)throw Error('Maximaal 500 activiteiten.');rows.push({...item,id:randomUUID()})}write('gamescom/itinerary',rows);
   }else if(path==='/api/gamescom/itinerary/delete'){const rows=itin();if(!rows.some(y=>y.id===x.id))throw Error('Activiteit niet gevonden.');write('gamescom/itinerary',rows.filter(y=>y.id!==x.id))}
   else return json({error:'Niet gevonden'},404);
   return json(snapshot());
  }catch(e){return json({error:e.message},400)}
 }};
}
