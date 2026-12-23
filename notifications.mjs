import {randomUUID} from 'node:crypto';
import {digest,cleanSubscription,DeliveryError,createTransport} from './notify/transport.mjs';

export const categories=['price','gamescom','claim','giveaway','digest'];
export const channels=['email','discord','hux','push'];
export const defaults={channels:Object.fromEntries(channels.map(c=>[c,{enabled:false,since:null,fingerprint:null}])),types:[...categories],digestEnabled:true,digestTime:'20:00',giveawayEnabled:true,giveawayHours:24,pushPreview:false};
const fmtDate=n=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(n));
const fmtTime=n=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(n));
const moment=n=>new Date(n).toISOString();
const norm=x=>String(x||'').trim().toLowerCase().replace(/\s+/g,' ');
const urlKey=x=>{try{const u=new URL(x);if(u.hostname==='store.epicgames.com')return 'epic:'+u.pathname.replace(/^\/[a-z]{2}(?:-[a-zA-Z]{2})?\//,'/').replace(/\/$/,'');if(u.hostname==='store.steampowered.com')return 'steam:'+u.pathname.match(/^\/app\/(\d+)/)?.[1];return u.hostname+u.pathname.replace(/\/$/,'')}catch{return ''}};
const safeURL=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u.href:null}catch{return null}};
const exactTime=x=>typeof x==='string'&&/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(x)&&Number.isFinite(Date.parse(x));
const bounded=(x,n)=>String(x??'').slice(0,n);
const recent=(value,now,max)=>Number.isFinite(Date.parse(value))&&Date.parse(value)<=now+60000&&now-Date.parse(value)<=max;
const ttl=48*3600000;
const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
export function createNotifications(store,{env=process.env,clock=()=>Date.now(),transport=createTransport(env),scheduler=true}={}){
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
 db.exec(`CREATE TABLE IF NOT EXISTS notification_outbox (
 id TEXT PRIMARY KEY, event_id TEXT NOT NULL, channel TEXT NOT NULL, destination TEXT NOT NULL,
 payload TEXT NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,completed_at INTEGER,error TEXT
 ); CREATE INDEX IF NOT EXISTS notification_outbox_pending ON notification_outbox(status,next_at);`);
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f},write=(k,v)=>put.run(k,JSON.stringify(v));
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const x=fn();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}};
 const state=()=>{const s=read('notify/settings',{});return {...defaults,...s,channels:Object.fromEntries(channels.map(c=>[c,{...defaults.channels[c],...s.channels?.[c]}]))}};
 const subs=()=>read('notify/subscriptions',[]);
 const now=()=>clock();
 const currentConfig=()=>transport.config();
 const dests=(s=state(),cfg=currentConfig())=>channels.flatMap(c=>{
  const st=s.channels[c],conf=cfg[c];if(!st.enabled||!conf?.configured||st.fingerprint!==conf.fingerprint)return [];
  if(c!=='push')return [{channel:c,id:conf.fingerprint,since:st.since}];
  return subs().filter(v=>v.fingerprint===conf.fingerprint&&(v.subscription.expirationTime==null||v.subscription.expirationTime>now())).map(v=>({channel:c,id:v.id,since:Math.max(st.since,v.since),sub:v.subscription}));
 });
 const eventId=(event,d)=>digest(event.id+'|'+d.channel+'|'+d.id);
 const insert=db.prepare('INSERT OR IGNORE INTO notification_outbox(id,event_id,channel,destination,payload,status,next_at,created_at) VALUES(?,?,?,?,?,\'pending\',?,?)');
 const lookup=db.prepare('SELECT * FROM notification_outbox WHERE id=?');
 const change=db.prepare('UPDATE notification_outbox SET status=?,next_at=?,completed_at=?,error=? WHERE id=?');
 const due=db.prepare("SELECT * FROM notification_outbox WHERE status IN ('pending','retry','sending') AND next_at<=? ORDER BY next_at,created_at LIMIT 12");
 const enqueue=(event,d)=>insert.run(eventId(event,d),event.id,d.channel,d.id,JSON.stringify({id:event.id,type:event.type,title:bounded(event.title,180),details:bounded(event.details,1400),createdAt:event.createdAt,expiresAt:event.expiresAt||null}),now(),now());
 function saveSettings(x){
  if(!x||!x.channels||channels.some(c=>typeof x.channels[c]!=='boolean')||!Array.isArray(x.types)||x.types.some(t=>!categories.includes(t))||new Set(x.types).size!==x.types.length||typeof x.digestEnabled!=='boolean'||typeof x.giveawayEnabled!=='boolean'||typeof x.pushPreview!=='boolean'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(x.digestTime||'')||![6,12,24,48].includes(x.giveawayHours))throw Error('Ongeldige meldingsinstellingen.');
  const old=state(),cfg=currentConfig(),n=now(),next={channels:{},types:x.types,digestEnabled:x.digestEnabled,digestTime:x.digestTime,giveawayEnabled:x.giveawayEnabled,giveawayHours:x.giveawayHours,pushPreview:x.pushPreview};
  for(const c of channels){if(x.channels[c]&&!cfg[c]?.configured)throw Error('Configureer eerst '+c+' op de VPS.');const previous=old.channels[c],same=x.channels[c]&&previous.enabled&&previous.fingerprint===cfg[c]?.fingerprint&&JSON.stringify(old.types)===JSON.stringify(x.types);next.channels[c]={enabled:x.channels[c],since:x.channels[c]?(same?previous.since:n):null,fingerprint:x.channels[c]?cfg[c].fingerprint:null}}
  write('notify/settings',next);return next;
 }
 function status(){
  const s=state(),cfg=currentConfig(),devices=subs();
  const grouped=db.prepare('SELECT status,COUNT(*) AS count FROM notification_outbox GROUP BY status').all();
  return {settings:{...s,channels:Object.fromEntries(channels.map(c=>[c,s.channels[c].enabled]))},channels:Object.fromEntries(channels.map(c=>[c,{configured:!!cfg[c]?.configured,dependency:cfg[c]?.dependency||null,active:!!s.channels[c].enabled&&!!cfg[c]?.configured&&s.channels[c].fingerprint===cfg[c].fingerprint}])),vapidPublicKey:cfg.push?.configured?cfg.push.publicKey:null,subscriptions:devices.map(({id,label,since,fingerprint})=>({id,label,since:moment(since),active:fingerprint===cfg.push?.fingerprint})),deliveryCounts:Object.fromEntries(grouped.map(x=>[x.status,x.count])),deliveries:db.prepare('SELECT id,event_id,channel,status,attempts,created_at,completed_at,next_at,error,payload FROM notification_outbox ORDER BY created_at DESC LIMIT 100').all().map(({payload,...r})=>({...r,title:JSON.parse(payload).title})),scheduler};
 }
 function register(x){
  const cfg=currentConfig().push;if(!cfg?.configured)throw Error('Configureer VAPID en web-push eerst.');
  const subscription=cleanSubscription(x?.subscription),id=digest(subscription.endpoint),list=subs(),old=list.find(s=>s.id===id);
  if(!old&&list.length>=20)throw Error('Maximaal 20 pushapparaten.');
  const label=typeof x.label==='string'&&x.label.trim()?x.label.trim().slice(0,60):'Browser';
  const same=old?.fingerprint===cfg.fingerprint&&JSON.stringify(old.subscription)===JSON.stringify(subscription);
  write('notify/subscriptions',[...list.filter(v=>v.id!==id),{id,label,since:same?old.since:now(),subscription,fingerprint:cfg.fingerprint}]);return {id};
 }
 function removeSub(id){if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Error('Ongeldig apparaat.');write('notify/subscriptions',subs().filter(s=>s.id!==id))}
 function reminders(s,n,notes){
  if(!s.giveawayEnabled)return [];
  const sources=[],ep=read('notify/epic',{items:[]}),cl=read('claimer/state',{items:[]}),discover=read('discover/latest.json',{items:[]});
  if(recent(ep.checkedAt,n,30*3600000))for(const x of ep.items||[])sources.push({...x,platform:'Epic',from:'Officiële Epic-promotiefeed',endsAt:x.endsAt});
  for(const x of cl.items||[])if(recent(x.lastSeen,n,30*3600000)&&!(x.platform==='Epic'&&recent(ep.checkedAt,n,30*3600000)&&Date.parse(ep.checkedAt)>=Date.parse(x.lastSeen))&&!['claimed','owned'].includes(x.status))sources.push({...x,from:'Claimer-controle'});
  if(recent(discover.checkedAt,n,30*3600000))for(const x of discover.items||[])if(exactTime(x.deadline))sources.push({title:x.title,endsAt:x.deadline,url:x.source,platform:x.platforms,from:'GamerPower (externe bron; controleer de winkel)'});
  const claims=read('smart/claims',[]),library=read('library/games',[]),owned=[...(cl.items||[]).filter(x=>['claimed','owned'].includes(x.status)),...claims];
  const previous=new Set(notes.map(x=>x.id)),result=[];
  for(const x of sources){
   const url=safeURL(x.url),key=urlKey(x.url),end=Date.parse(x.endsAt);
   if(!url||!key||!x.title||!exactTime(x.endsAt)||end<=n||end-n>s.giveawayHours*3600000)continue;
   if(owned.some(o=>urlKey(o.url)===key||norm(o.title)===norm(x.title)&&norm(o.platform)===norm(x.platform)))continue;
   if(library.some(g=>norm(g.title)===norm(x.title)&&((g.platform==='epic'&&norm(x.platform)==='epic')||(g.platform==='steam'&&norm(x.platform)==='steam'))))continue;
   const id='notify-expiry-'+digest(key+'|'+moment(end)).slice(0,40);
   if(previous.has(id))continue;previous.add(id);
   const detail='Bijna verlopen volgens '+x.from+'. Eindigt '+new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'medium',timeStyle:'short'}).format(end)+' Nederlandse tijd. Controleer prijs en voorwaarden bij de winkel.';
   result.push({id,type:'giveaway',title:bounded(x.title,220),details:detail,date:fmtDate(n),createdAt:moment(n),expiresAt:moment(end),url,read:false});
  }
  return result;
 }
 function digestNote(s,n,notes){
  const date=fmtDate(n),id='notify-digest-'+date;
  if(!s.digestEnabled||fmtTime(n)<s.digestTime||notes.some(x=>x.id===id))return null;
  const today=notes.filter(x=>x.date===date&&x.type!=='digest'),briefs=['1000','1200','2000','2200'].map(slot=>read('updates/'+date+'/'+slot+'.json',null)).filter(Boolean);
  const counts=categories.filter(x=>x!=='digest').map(c=>[c,today.filter(x=>x.type===c).length]);
  const labels={price:'prijsalarmen',gamescom:'Gamescom-meldingen',claim:'claimmeldingen',giveaway:'giveawaywaarschuwingen'};
  const titles=(briefs.at(-1)?.items||[]).filter(x=>x.category!=='Overzicht').slice(0,4).map(x=>bounded(x.title,100));
  const details=counts.map(([c,k])=>k+' '+labels[c]).join(' · ')+'. '+(briefs.length?briefs.length+' briefing(s) opgeslagen. '+(titles.length?'Laatste briefing: '+titles.join('; ')+'.':''):'Nog geen briefing voor vandaag opgeslagen.');
  return {id,type:'digest',title:'Dagelijkse gamingupdate · '+date,details,date,createdAt:moment(n),read:false};
 }
 function collect(){
  const s=state(),n=now();
  return tx(()=>{
   let notes=read('smart/notifications',[]);const extra=reminders(s,n,notes),d=digestNote(s,n,[...extra,...notes]);if(d)extra.unshift(d);
   if(extra.length){notes=[...extra,...notes];write('smart/notifications',notes)}
   const targets=dests(s);
   if(targets.length)for(const e of notes){
    if(!e.id||!s.types.includes(e.type)||!recent(e.createdAt,n,ttl)||e.expiresAt&&Date.parse(e.expiresAt)<=n)continue;
    for(const dest of targets)if(Date.parse(e.createdAt)>=dest.since)enqueue(e,dest);
   }
   return extra.length;
  })
 }
 let inFlight;
 async function tick(){
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   collect();
   for(const row of due.all(now())){
    const e=JSON.parse(row.payload),s=state(),d=dests(s).find(v=>v.channel===row.channel&&v.id===row.destination);const t=now();
    if(!d||e.type!=='test'&&(!s.types.includes(e.type)||Date.parse(e.createdAt)<d.since)||e.type==='test'&&Date.parse(e.createdAt)<d.since||t-Date.parse(e.createdAt)>ttl||e.expiresAt&&Date.parse(e.expiresAt)<=t){change.run('cancelled',t,t,'Kanaal uitgeschakeld, gewijzigd of melding verlopen',row.id);continue}
    if(row.attempts>=5){change.run('failed',t,t,'Maximum aantal pogingen bereikt',row.id);continue}
    const claim=db.prepare("UPDATE notification_outbox SET status='sending',attempts=attempts+1,next_at=? WHERE id=? AND status IN ('pending','retry','sending') AND next_at<=?").run(t+300000,row.id,t);if(!claim.changes)continue;
    try{await transport.send(row.channel,e,d.sub,s.pushPreview);change.run('sent',now(),now(),null,row.id)}
    catch(err){const error=err instanceof DeliveryError?err.code:'Transport niet beschikbaar',retry=err instanceof DeliveryError?err.retry:true,attempt=row.attempts+1;if(row.channel==='push'&&error==='Push-abonnement verlopen')removeSub(row.destination);
     if(!retry||attempt>=5){change.run('failed',now(),now(),error,row.id)}
     else{const delay=Math.max([60000,300000,900000,3600000][Math.min(attempt-1,3)],Number(err.retryAfter)||0);change.run('retry',now()+delay,null,error,row.id)}
    }
   }
  })();try{return await inFlight}finally{inFlight=null}
 }
 function testChannel(channel){
  if(!channels.includes(channel))throw Error('Onbekend kanaal.');
  const targets=dests().filter(d=>d.channel===channel);if(!targets.length)throw Error('Activeer en configureer het kanaal eerst, voor push ook een browser.');
  const k='notify/test/'+channel;if(now()-read(k,-Infinity)<60000)throw Error('Wacht één minuut tussen testmeldingen.');
  const e={id:'notify-test-'+randomUUID(),type:'test',title:'Testmelding',details:'Notification Center+ is geconfigureerd. Dit is een test.',createdAt:moment(now())};
  tx(()=>{write(k,now());for(const d of targets)enqueue(e,d)});return {queued:targets.length};
 }
 function retryOne(id){const r=lookup.get(id);if(!r||r.status!=='failed')throw Error('Geen herhaalbare verzending.');const e=JSON.parse(r.payload),d=dests().find(v=>v.channel===r.channel&&v.id===r.destination);if(!d||Date.parse(e.createdAt)<d.since||e.type!=='test'&&!state().types.includes(e.type)||now()-Date.parse(e.createdAt)>ttl||e.expiresAt&&Date.parse(e.expiresAt)<=now())throw Error('Melding verlopen of kanaal niet actief.');db.prepare("UPDATE notification_outbox SET status='pending',attempts=0,next_at=?,completed_at=NULL,error=NULL WHERE id=?").run(now(),id)}
 return {collect,tick,status,saveSettings,async route(req){const p=new URL(req.url).pathname;if(req.method==='GET'&&p==='/api/notify')return json(status());if(req.method!=='POST')return json({error:'Niet gevonden'},404);try{const x=await req.json();
 if(p==='/api/notify/settings'){saveSettings(x);return json(status())}
 if(p==='/api/notify/subscribe'){return json(register(x))}
 if(p==='/api/notify/unsubscribe'){removeSub(x.id);return json(status())}
 if(p==='/api/notify/test'){const r=testChannel(x.channel);if(scheduler)tick().catch(()=>{});return json(r)}
 if(p==='/api/notify/retry'){retryOne(x.id);if(scheduler)tick().catch(()=>{});return json(status())}
 return json({error:'Niet gevonden'},404)}catch(e){return json({error:e.message},400)}}};
}
