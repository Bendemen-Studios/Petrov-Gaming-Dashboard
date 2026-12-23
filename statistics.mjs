import {randomUUID,createHash} from 'node:crypto';
import {amsterdamDay} from './logic.mjs';
import {libraryStats} from './library.mjs';
export const currencies=['EUR','UAH','USD','GBP'];
export const purchaseKinds=['game','hardware','subscription','other'];
const norm=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,40);
const dayOK=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const periodOK=p=>p==='all'||typeof p==='string'&&/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(p)&&Number(p.slice(0,4))>=1900&&Number(p.slice(0,4))<=2200;
const inPeriod=(date,p)=>dayOK(date)&&(p==='all'||date.startsWith(p));
const short=(x,n,required=false)=>{if(typeof x!=='string'||x.length>n||required&&!x.trim())throw Error('Ongeldige tekst (maximaal '+n+' tekens).');return x.trim()};
const currency=x=>{if(!currencies.includes(x))throw Error('Kies een geldige valuta.');return x};
const minorOK=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000000;
const money=x=>{if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>10000000||Math.abs(x*100-Math.round(x*100))>0.00001)throw Error('Bedrag moet positief of nul zijn, maximaal twee decimalen.');return Math.round(x*100)};
const urlInput=x=>{if(x===''||x==null)return null;if(typeof x!=='string'||x.length>1000)throw Error('Ongeldige bronlink.');const u=new URL(x);if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error('Gebruik een openbare HTTPS-bronlink.');return u.href};
const platform=x=>{const a=norm(x.platform),b=norm(x.store),p=[a,b].find(v=>v.includes('steam')||v.includes('epic')||v==='gog'||v.includes('gog.com'));return p?.includes('steam')?'steam':p?.includes('epic')?'epic':p?.includes('gog')?'gog':a||b||'overig'};
function claimIdentity(x){
 const p=platform(x),fallback=p+'|title:'+norm(x.title);
 try{const u=new URL(x.url);
  if(p==='steam'&&u.hostname==='store.steampowered.com'){const id=u.pathname.match(/^\/app\/(\d+)/)?.[1];if(id)return {p,key:p+'|app:'+id,fallback,exact:true}}
  if(p==='epic'&&u.hostname==='store.epicgames.com'){const slug=u.pathname.replace(/^\/[a-z]{2}(?:-[a-zA-Z]{2})?\//,'/').match(/^\/p\/([a-zA-Z0-9_/-]+?)(?:\/home)?\/?$/)?.[1];if(slug)return {p,key:p+'|slug:'+slug.toLowerCase(),fallback,exact:true}}
 }catch{}
 return {p,key:fallback,fallback,exact:false};
}
export function claimKey(x){return hash(claimIdentity(x).key)}
export function uniqueClaims(rows){
 const valid=rows.filter(x=>dayOK(x?.date)&&typeof x.title==='string'&&x.title.trim()).sort((a,b)=>a.date.localeCompare(b.date));
 const exactByTitle=new Map();
 for(const x of valid){const z=claimIdentity(x);if(z.exact){if(!exactByTitle.has(z.fallback))exactByTitle.set(z.fallback,new Set());exactByTitle.get(z.fallback).add(z.key)}}
 const m=new Map();
 for(const x of valid){
  const z=claimIdentity(x),matches=exactByTitle.get(z.fallback);
  const k=hash(!z.exact&&matches?.size===1?[...matches][0]:z.key),old=m.get(k);
  if(!old)m.set(k,{id:k,aliases:matches?.size===1&&hash(z.fallback)!==k?[hash(z.fallback)]:[],date:x.date,title:x.title,platform:z.p,store:x.store||x.platform||'',url:x.url||'',rawCount:1});
  else {old.rawCount++;if(!old.url&&x.url)old.url=x.url}
 }
 return [...m.values()].sort((a,b)=>b.date.localeCompare(a.date)||a.title.localeCompare(b.title));
}
// A price observed at discovery is evidence of a list price, not proof of money saved.
export function cleanClaimReference(x){
 if(!x||!currencies.includes(x.currency)||!minorOK(x.minor)||x.minor<=0||typeof x.observedAt!=='string'||!Number.isFinite(Date.parse(x.observedAt)))return null;
 return {currency:x.currency,minor:x.minor,observedAt:new Date(x.observedAt).toISOString()};
}
export function autoClaimEvidence(claim,reference,claimedAt){
 const r=cleanClaimReference(reference),age=Date.parse(claimedAt)-Date.parse(r?.observedAt);
 if(!r||!Number.isFinite(age)||age<0||age>6*3600000)return null;
 return {...r,claimDate:claim.date,source:'claimer',url:claim.url,recordedAt:claimedAt};
}
function claimValues(rows,manual,automatic){
 return uniqueClaims(rows).map(c=>{
  const a=automatic[c.id]||c.aliases.map(k=>automatic[k]).find(Boolean),m=manual[c.id]||c.aliases.map(k=>manual[k]).find(Boolean);
  const known=m?.claimDate===c.date&&minorOK(m.minor)&&currencies.includes(m.currency)?{...m,source:'manual'}:a?.claimDate===c.date&&cleanClaimReference(a)?a:null;
  return {...c,value:known?{currency:known.currency,minor:known.minor,source:known.source,note:known.note||null,url:known.url||null,observedAt:known.observedAt||null}:null};
 });
}
const bucket=()=>({grossMinor:0,refundMinor:0,netMinor:0,savingsMinor:0,aboveReferenceMinor:0,freeValueMinor:0,purchases:0,references:0,refundedPurchases:0,valuedClaims:0,refundCount:0});
function addPurchase(b,p,hasRefund){b.grossMinor+=p.paidMinor;b.netMinor+=p.paidMinor;b.purchases++;if(hasRefund){b.refundedPurchases++;return}if(p.referenceMinor!=null){b.references++;b.savingsMinor+=Math.max(0,p.referenceMinor-p.paidMinor);b.aboveReferenceMinor+=Math.max(0,p.paidMinor-p.referenceMinor)}}
function addRefund(b,r){b.refundMinor+=r.amountMinor;b.netMinor-=r.amountMinor;b.refundCount++}
function addClaim(b,c){if(c.value){b.freeValueMinor+=c.value.minor;b.valuedClaims++}}
const allBuckets=()=>Object.fromEntries(currencies.map(c=>[c,bucket()]));
export function calculateStatistics({ledger=[],claims=[],manual={},automatic={},sessions=[],games=[],period='all'}){
 if(!periodOK(period))throw Error('Ongeldige periode.');
 const allClaims=claimValues(claims,manual,automatic),selectedClaims=allClaims.filter(c=>inPeriod(c.date,period)),transactions=ledger.filter(x=>inPeriod(x.date,period)),selectedSessions=sessions.filter(x=>inPeriod(x.date,period));
 const purchaseMap=new Map(ledger.filter(x=>x.type==='purchase').map(x=>[x.id,x])),refunded=new Map();
 for(const r of ledger.filter(x=>x.type==='refund'))refunded.set(r.purchaseId,(refunded.get(r.purchaseId)||0)+r.amountMinor);
 const totals=allBuckets(),breakdown=Object.fromEntries(purchaseKinds.map(k=>[k,allBuckets()])),platforms=Object.create(null),timeline=new Map();
 const group=date=>period==='all'?date.slice(0,4):period.length===4?date.slice(0,7):date;
 const row=date=>{const k=group(date);if(!timeline.has(k))timeline.set(k,{period:k,totals:allBuckets(),claims:0,unknownClaims:0,minutes:0,sessions:0});return timeline.get(k)};
 if(period!=='all'&&period.length===4)for(let i=1;i<=12;i++)row(period+'-'+String(i).padStart(2,'0')+'-01');
 if(period!=='all'&&period.length===7){const y=Number(period.slice(0,4)),m=Number(period.slice(5)),length=new Date(Date.UTC(y,m,0)).getUTCDate();for(let i=1;i<=length;i++)row(period+'-'+String(i).padStart(2,'0'))}
 for(const p of transactions){const r=row(p.date);if(p.type==='purchase'){
  for(const b of [totals[p.currency],breakdown[p.kind][p.currency],r.totals[p.currency]])addPurchase(b,p,refunded.has(p.id));
 }else{const parent=purchaseMap.get(p.purchaseId);if(!parent)continue;for(const b of [totals[parent.currency],breakdown[parent.kind][parent.currency],r.totals[parent.currency]])addRefund(b,p)}}
 for(const c of selectedClaims){
  platforms[c.platform]=(platforms[c.platform]||0)+1;const r=row(c.date);r.claims++;
  if(c.value){addClaim(totals[c.value.currency],c);addClaim(r.totals[c.value.currency],c)}else r.unknownClaims++;
 }
 const playMap=new Map();for(const s of selectedSessions){const r=row(s.date);r.minutes+=s.minutes;r.sessions++;const k=norm(s.title),old=playMap.get(k)||{title:s.title,minutes:0};old.minutes+=s.minutes;playMap.set(k,old)}
 return {period,totals,breakdown,claimStats:{total:selectedClaims.length,known:selectedClaims.filter(c=>c.value).length,unknown:selectedClaims.filter(c=>!c.value).length,rawCount:selectedClaims.reduce((a,c)=>a+c.rawCount,0),platforms},claims:selectedClaims,transactions:transactions.map(x=>x.type==='purchase'?{...x,refundedMinor:refunded.get(x.id)||0}:{...x,title:purchaseMap.get(x.purchaseId)?.title||'Retour',currency:purchaseMap.get(x.purchaseId)?.currency||null,kind:purchaseMap.get(x.purchaseId)?.kind||null}).sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt)),timeline:[...timeline.values()].sort((a,b)=>a.period.localeCompare(b.period)),sessions:selectedSessions.sort((a,b)=>b.date.localeCompare(a.date)),play:{minutes:selectedSessions.reduce((a,s)=>a+s.minutes,0),sessions:selectedSessions.length,top:[...playMap.values()].sort((a,b)=>b.minutes-a.minutes).slice(0,10),library:libraryStats(games)}};
}
export function createStatistics(store,{today=amsterdamDay,clock=()=>Date.now()}={}){
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f},write=(k,v)=>put.run(k,JSON.stringify(v));
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}};
 const ledger=()=>read('stats/ledger',[]),sessions=()=>read('stats/sessions',[]),claims=()=>read('smart/claims',[]),manual=()=>read('stats/claimValues',{}),automatic=()=>read('stats/claimEvidence',{}),stamp=()=>new Date(clock()).toISOString();
 function snapshot(period=today().slice(0,4)){
  const rows=ledger(),cl=claims(),play=sessions(),games=read('library/games',[]),refundMap=new Map();for(const r of rows.filter(x=>x.type==='refund'))refundMap.set(r.purchaseId,(refundMap.get(r.purchaseId)||0)+r.amountMinor);
  const s=calculateStatistics({ledger:rows,claims:cl,manual:manual(),automatic:automatic(),sessions:play,games,period});
  return {...s,today:today(),currencies,purchaseKinds,purchaseOptions:rows.filter(x=>x.type==='purchase').map(p=>({id:p.id,title:p.title,date:p.date,currency:p.currency,paidMinor:p.paidMinor,remainingMinor:p.paidMinor-(refundMap.get(p.id)||0)})),gameOptions:games.map(g=>({id:g.id,title:g.title,platform:g.platform})),years:[...new Set([today().slice(0,4),...rows.map(r=>r.date.slice(0,4)),...cl.filter(c=>dayOK(c.date)).map(c=>c.date.slice(0,4)),...play.map(s=>s.date.slice(0,4))])].sort().reverse()};
 }
 function dateInput(d){if(!dayOK(d)||d>today()||d<'1900-01-01')throw Error('Kies een geldige datum, niet in de toekomst.');return d}
 const ledgerRefund=(id,except=null)=>ledger().filter(x=>x.type==='refund'&&x.purchaseId===id&&x.id!==except).reduce((a,r)=>a+r.amountMinor,0);
 function savePurchase(x){
  const rows=ledger(),old=x.id?rows.find(r=>r.id===x.id&&r.type==='purchase'):null;if(x.id&&!old)throw Error('Aankoop niet gevonden.');if(!old&&rows.length>=10000)throw Error('Uitgavenregister vol (10000 regels).');
  if(!purchaseKinds.includes(x.kind))throw Error('Kies een aankoopcategorie.');
  const date=dateInput(x.date),c=currency(x.currency),paidMinor=money(x.paid),referenceMinor=x.reference==null?null:money(x.reference),note=short(x.referenceNote||'',500),url=urlInput(x.referenceUrl);
  if(referenceMinor!==null&&!note)throw Error('Vermeld de herkomst van de vergelijkbare referentieprijs.');
  const related=old?rows.filter(r=>r.type==='refund'&&r.purchaseId===old.id):[];
  if(related.length&&(c!==old.currency||related.some(r=>r.date<date)||related.reduce((a,r)=>a+r.amountMinor,0)>paidMinor))throw Error('Retourbetalingen zijn niet verenigbaar met deze wijziging.');
  const p={id:old?.id||randomUUID(),type:'purchase',date,title:short(x.title,220,true),kind:x.kind,store:short(x.store||'',100),currency:c,paidMinor,referenceMinor,referenceNote:referenceMinor===null?'':note,referenceUrl:referenceMinor===null?null:url,notes:short(x.notes||'',500),createdAt:old?.createdAt||stamp(),updatedAt:stamp()};
  write('stats/ledger',[...rows.filter(r=>r.id!==p.id),p]);return p;
 }
 function saveRefund(x){
  const rows=ledger(),old=x.id?rows.find(r=>r.id===x.id&&r.type==='refund'):null;if(x.id&&!old)throw Error('Retour niet gevonden.');if(!old&&rows.length>=10000)throw Error('Register vol.');
  const p=rows.find(r=>r.type==='purchase'&&r.id===x.purchaseId);if(!p)throw Error('Kies een geregistreerde aankoop.');
  const date=dateInput(x.date),amountMinor=money(x.amount);if(date<p.date||!amountMinor||amountMinor+ledgerRefund(p.id,old?.id)>p.paidMinor)throw Error('Retourbedrag of datum is niet geldig voor deze aankoop.');
  const r={id:old?.id||randomUUID(),type:'refund',purchaseId:p.id,date,amountMinor,notes:short(x.notes||'',500),createdAt:old?.createdAt||stamp(),updatedAt:stamp()};
  write('stats/ledger',[...rows.filter(v=>v.id!==r.id),r]);return r;
 }
 function deleteTxn(id){const rows=ledger();if(!rows.some(x=>x.id===id))throw Error('Regel niet gevonden.');if(rows.some(x=>x.type==='refund'&&x.purchaseId===id))throw Error('Verwijder eerst de bijbehorende retourregels.');write('stats/ledger',rows.filter(r=>r.id!==id))}
 function valueClaim(x){
  const c=uniqueClaims(claims()).find(v=>v.id===x.id);if(!c)throw Error('Claim niet gevonden.');
  const rows=manual();if(x.remove===true){delete rows[c.id];for(const k of c.aliases)delete rows[k];write('stats/claimValues',rows);return}
  const note=short(x.note,500,true),amount=money(x.value),cur=currency(x.currency);
  rows[c.id]={claimDate:c.date,minor:amount,currency:cur,note,url:urlInput(x.url),recordedAt:stamp()};write('stats/claimValues',rows);
 }
 function saveSession(x){
  const rows=sessions(),old=x.id?rows.find(r=>r.id===x.id):null;if(x.id&&!old)throw Error('Speelsessie niet gevonden.');if(!old&&rows.length>=10000)throw Error('Sessielimiet bereikt.');
  const game=x.gameId?read('library/games',[]).find(g=>g.id===x.gameId):null;if(x.gameId&&!game&&old?.gameId!==x.gameId)throw Error('Game niet gevonden.');
  if(!Number.isInteger(x.minutes)||x.minutes<1||x.minutes>1440)throw Error('Speeltijd moet 1–1440 minuten zijn.');
  const r={id:old?.id||randomUUID(),date:dateInput(x.date),title:game?game.title:short(x.title,220,true),gameId:game?.id||null,minutes:x.minutes,notes:short(x.notes||'',500),createdAt:old?.createdAt||stamp()};write('stats/sessions',[...rows.filter(s=>s.id!==r.id),r]);return r;
 }
 const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
 return {snapshot,async route(req){const u=new URL(req.url),p=u.pathname,period=u.searchParams.get('period')||today().slice(0,4);if(!periodOK(period))return json({error:'Ongeldige periode'},400);
  if(req.method==='GET'&&p==='/api/statistics')return json(snapshot(period));
  if(req.method!=='POST')return json({error:'Niet gevonden'},404);
  try{const x=await req.json();tx(()=>{
   if(p==='/api/statistics/purchase')savePurchase(x);
   else if(p==='/api/statistics/refund')saveRefund(x);
   else if(p==='/api/statistics/transaction/delete')deleteTxn(x.id);
   else if(p==='/api/statistics/claim')valueClaim(x);
   else if(p==='/api/statistics/session')saveSession(x);
   else if(p==='/api/statistics/session/delete'){if(!sessions().some(s=>s.id===x.id))throw Error('Sessie niet gevonden.');write('stats/sessions',sessions().filter(s=>s.id!==x.id))}
   else throw Error('Niet gevonden');
  });return json(snapshot(period))}catch(e){return json({error:e.message},400)}
 }};
}
