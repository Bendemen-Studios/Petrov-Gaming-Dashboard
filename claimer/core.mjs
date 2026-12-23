import {randomUUID} from 'node:crypto';
import {claimKey,cleanClaimReference,autoClaimEvidence} from '../statistics.mjs';
import {amsterdamDay} from '../logic.mjs';
const defaults={enabled:false,epic:true,steam:true,autoEpic:false,autoSteam:false,intervalHours:6};
const keys={settings:'claimer/settings',state:'claimer/state'};
const empty=()=>({lastCheck:null,lastHeartbeat:null,requestId:null,handledRequest:null,items:[],errors:[]});
const platforms=['Epic','Steam'];
export function safeOffer(x){
 if(!x||!platforms.includes(x.platform)||typeof x.id!=='string'||!/^[-a-zA-Z0-9_]{1,160}$/.test(x.id)||typeof x.title!=='string'||!x.title.trim()||x.title.length>220)throw Error('Ongeldige aanbieding.');
 const url=new URL(x.url);
 const valid=x.platform==='Steam'?url.origin==='https://store.steampowered.com'&&new RegExp('^/app/'+x.id+'/?$').test(url.pathname):url.origin==='https://store.epicgames.com'&&/^\/(?:[a-z]{2}(?:-[a-zA-Z]{2})?\/)?p\/[a-zA-Z0-9_/-]+$/.test(url.pathname);
 if(!valid||url.username||url.password||url.search||url.hash)throw Error('Onveilige winkel-URL.');
 if(x.endsAt!==null&&(!Number.isFinite(Date.parse(x.endsAt))))throw Error('Ongeldige einddatum.');
 const reference=cleanClaimReference(x.reference);return {platform:x.platform,id:x.id,title:x.title.trim(),url:url.href,endsAt:x.endsAt,...(reference?{reference}:{})};
}
export function createClaimerStore(store){
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f};
 const write=(k,v)=>put.run(k,JSON.stringify(v));
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 const settings=()=>({...defaults,...read(keys.settings,{})});
 const state=()=>({...empty(),...read(keys.state,{})});
 function patch(fn){return tx(()=>{const s=state();fn(s);write(keys.state,s);return s})}
 function saveSettings(x){
  if(!x||['enabled','epic','steam','autoEpic','autoSteam'].some(k=>typeof x[k]!=='boolean')||![1,6,12,24].includes(x.intervalHours))throw Error('Ongeldige instellingen.');
  if(x.autoSteam&&!x.acceptSteamRisk&&!settings().autoSteam)throw Error('Bevestig het Steam-accountrisico.');
  if(x.autoEpic&&!x.acceptEpicRisk&&!settings().autoEpic)throw Error('Bevestig het Epic-accountrisico.');
  const next=Object.fromEntries(Object.keys(defaults).map(k=>[k,x[k]]));write(keys.settings,next);return next;
 }
 function upsert(offers,errors=[],checkedAt=new Date().toISOString()){
  return patch(s=>{
   const map=new Map(s.items.map(x=>[x.platform+':'+x.id,x]));
   for(const raw of offers){const o=safeOffer(raw),k=o.platform+':'+o.id,previous=map.get(k);
    map.set(k,{...o,firstSeen:previous?.firstSeen||checkedAt,lastSeen:checkedAt,status:previous?.status||'detected',message:previous?.message||'',lastAttempt:previous?.lastAttempt||null});
   }
   s.items=[...map.values()].sort((a,b)=>b.lastSeen.localeCompare(a.lastSeen));s.errors=errors.map(e=>String(e).slice(0,200));s.lastCheck=checkedAt;
  })
 }
 function result(offer,status,message){
  if(!['claimed','owned','manual','failed','attempting'].includes(status))throw Error('Ongeldige claimstatus.');
  return tx(()=>{
   const s=state(),item=s.items.find(x=>x.platform===offer.platform&&x.id===offer.id);
   if(!item)throw Error('Aanbieding niet in wachtrij.');
   const was=item.status;item.status=status;item.message=String(message).slice(0,300);item.lastAttempt=new Date().toISOString();
   if(status==='claimed'&&was!=='claimed'){
    const claims=read('smart/claims',[]),claim={date:amsterdamDay(),platform:item.platform,store:item.platform,title:item.title,url:item.url};
    if(!claims.some(c=>c.platform===claim.platform&&c.url===claim.url)&&claims.length<50000){claims.unshift(claim);claims.sort((a,b)=>b.date.localeCompare(a.date));write('smart/claims',claims);const evidence=autoClaimEvidence(claim,item.reference,item.lastAttempt);if(evidence){const values=read('stats/claimEvidence',{});const k=claimKey(claim);if(!values[k]){values[k]=evidence;write('stats/claimEvidence',values)}}}
    const notes=read('smart/notifications',[]);notes.unshift({id:randomUUID(),type:'claim',title:item.title,details:'Bevestigd toegevoegd aan je '+item.platform+'-bibliotheek.',date:claim.date,createdAt:item.lastAttempt,url:item.url,read:false});write('smart/notifications',notes)
   }
   if(status==='manual'&&was!=='manual'){
    const notes=read('smart/notifications',[]);notes.unshift({id:randomUUID(),type:'claim',title:item.title,details:'Claim vraagt handmatige controle: '+item.message,date:amsterdamDay(),createdAt:item.lastAttempt,url:item.url,read:false});write('smart/notifications',notes);
   }
   write(keys.state,s);return item;
  })
 }
 return {settings,state,patch,saveSettings,upsert,result};
}
export function createClaimerApi(store){
 const c=createClaimerStore(store);const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
 return {async route(req){
  const p=new URL(req.url).pathname;
  if(req.method==='GET'&&p==='/api/claimer')return json({settings:c.settings(),state:c.state()});
  if(req.method!=='POST')return json({error:'Niet gevonden'},404);
  try{
   if(p==='/api/claimer/settings')return json({settings:c.saveSettings(await req.json())});
   if(p==='/api/claimer/check'){const s=c.patch(x=>{x.requestId=randomUUID()});return json({queued:true,requestId:s.requestId})}
   if(p==='/api/claimer/retry'){
    const x=await req.json();if(!platforms.includes(x.platform)||typeof x.id!=='string')throw Error('Ongeldige aanbieding.');
    const s=c.patch(s=>{const i=s.items.find(y=>y.platform===x.platform&&y.id===x.id);if(!i||!['manual','failed'].includes(i.status))throw Error('Geen herhaalbare claim.');i.status='detected';i.message='Handmatig opnieuw ingepland.';s.requestId=randomUUID()});
    return json({queued:true});
   }
   return json({error:'Niet gevonden'},404);
  }catch(e){return json({error:e.message},400)}
 }};
}
