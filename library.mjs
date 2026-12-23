import {createHash,randomUUID} from 'node:crypto';
export const statuses=['backlog','playing','completed','paused','dropped','unclassified'];
const norm=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');
const hash=s=>createHash('sha256').update(s).digest('hex').slice(0,24);
const titleInput=x=>{if(typeof x!=='string'||!x.trim()||x.length>240)throw Error('Titel moet 1–240 tekens bevatten.');return x.trim()};
const minutes=x=>Number.isSafeInteger(x)&&x>=0?x:null;
export function libraryStats(games){
 const counts=Object.fromEntries(statuses.map(s=>[s,0]));let totalMinutes=0,known=0;
 for(const g of games){counts[g.status]=(counts[g.status]||0)+1;const m=g.manualMinutes??g.steamMinutes;if(m!=null){totalMinutes+=m;known++}}
 return {total:games.length,counts,totalMinutes,known,unknown:games.length-known,platforms:Object.fromEntries(['steam','epic','other'].map(p=>[p,games.filter(g=>g.platform===p).length])),top:games.filter(g=>(g.manualMinutes??g.steamMinutes??0)>0).sort((a,b)=>(b.manualMinutes??b.steamMinutes)-(a.manualMinutes??a.steamMinutes)).slice(0,5).map(g=>({title:g.title,minutes:g.manualMinutes??g.steamMinutes})),suggestions:games.filter(g=>['playing','backlog','paused'].includes(g.status)).sort((a,b)=>Number(b.favorite)-Number(a.favorite)||Number(b.status==='playing')-Number(a.status==='playing')||a.title.localeCompare(b.title)).slice(0,8).map(({title,status,platform})=>({title,status,platform}))};
}
const base=(id,platform,title,source)=>({id,platform,title,source,status:'backlog',favorite:false,notes:'',manualMinutes:null,steamMinutes:null,addedAt:new Date().toISOString()});
export function steamMerge(games,items){
 const map=new Map(games.map(g=>[g.id,g]));
 for(const x of items){if(!Number.isSafeInteger(x.appid)||x.appid<=0||typeof x.name!=='string'||!x.name.trim())continue;const id='steam:'+x.appid;const old=map.get(id)||games.find(g=>g.platform==='steam'&&norm(g.title)===norm(x.name)&&!/^steam:\d+$/.test(g.id));if(old&&old.id!==id)map.delete(old.id);map.set(id,{...base(id,'steam',x.name.slice(0,240),'steam'),...old,id,title:x.name.slice(0,240),source:'steam',steamMinutes:minutes(x.playtime_forever),recentMinutes:minutes(x.playtime_2weeks),lastPlayed:Number.isSafeInteger(x.rtime_last_played)&&x.rtime_last_played>0&&x.rtime_last_played<4102444800?new Date(x.rtime_last_played*1000).toISOString():old?.lastPlayed??null})}
 return [...map.values()];
}
export function claimMerge(games,claims){
 const map=new Map(games.map(g=>[g.id,g]));
 for(const c of claims){const p=norm(c.platform||c.store);const platform=p.includes('epic')?'epic':p.includes('steam')?'steam':null;if(!platform||!c.title||typeof c.title!=='string')continue;
 let appid=null;try{const u=new URL(c.url);if(u.hostname==='store.steampowered.com')appid=u.pathname.match(/^\/app\/(\d+)/)?.[1]}catch{}
 const id=platform==='steam'&&appid?'steam:'+appid:platform+':claim:'+hash(norm(c.title));
 if(map.has(id)||[...map.values()].some(g=>g.platform===platform&&norm(g.title)===norm(c.title)))continue;
 map.set(id,base(id,platform,c.title.slice(0,240),'claim'));
 }return [...map.values()];
}
export function editGame(games,x){
 if(!x||!statuses.includes(x.status)||typeof x.favorite!=='boolean'||typeof x.notes!=='string'||x.notes.length>2000||!(x.hours===null||typeof x.hours==='number'&&Number.isFinite(x.hours)&&x.hours>=0&&x.hours<=100000))throw Error('Ongeldige gamegegevens.');
 let game=x.id?games.find(g=>g.id===x.id):null;
 if(x.id&&!game)throw Error('Game niet gevonden.');
 if(!game){if(!['steam','epic','other'].includes(x.platform))throw Error('Kies een platform.');const title=titleInput(x.title);if(games.some(g=>g.platform===x.platform&&norm(g.title)===norm(title)))throw Error('Game staat al in je bibliotheek.');game=base('manual:'+randomUUID(),x.platform,title,'manual')}
 const next={...game,status:x.status,favorite:x.favorite,notes:x.notes.trim(),manualMinutes:x.hours===null?null:Math.round(x.hours*60)};
 return [...games.filter(g=>g.id!==game.id),next];
}
export function createLibrary(store,{steamId='',apiKey='',fetcher=fetch}={}){
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f},write=(k,v)=>put.run(k,JSON.stringify(v)),games=()=>read('library/games',[]);
 const snapshot=()=>{const rows=games();return {games:rows.sort((a,b)=>Number(b.favorite)-Number(a.favorite)||a.title.localeCompare(b.title)),stats:libraryStats(rows),sync:read('library/sync',{}),steamConfigured:!!apiKey&&/^\d{17}$/.test(steamId)}};
 let inFlight;
 async function sync(includeSteam=true){
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   let items=null,error=null;
   if(includeSteam&&apiKey&&/^\d{17}$/.test(steamId)){
    try{const u=new URL('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/');u.search=new URLSearchParams({key:apiKey,steamid:steamId,include_appinfo:'1',include_played_free_games:'1'});const r=await fetcher(u,{signal:AbortSignal.timeout(20000),redirect:'error'});if(!r.ok)throw Error();const j=await r.json();if(!Array.isArray(j.response?.games)||!j.response.games.length)throw Error();items=j.response.games}catch{error='Steam-import niet beschikbaar of bibliotheek leeg/niet zichtbaar. Bestaande games behouden.'}
   }else if(includeSteam)error='Steam Web API-key en SteamID nodig; claimhistorie blijft importeerbaar.';
   let result=claimMerge(games(),read('smart/claims',[]));if(items)result=steamMerge(result,items);
   if(result.length>50000)throw Error('Bibliotheeklimiet bereikt; gegevens behouden.');
   write('library/games',result);write('library/sync',{...read('library/sync',{}),claimsAt:new Date().toISOString(),...(includeSteam?{attemptAt:new Date().toISOString(),error,...(items?{steamAt:new Date().toISOString()}: {})}:{})});return snapshot()
  })();try{return await inFlight}finally{inFlight=null}
 }
 const json=(x,status=200)=>Response.json(x,{status,headers:{'cache-control':'private, no-store'}});
 return {snapshot,sync,async daily(day){if(read('library/daily','')===day)return;write('library/daily',day);return sync()},async route(req){const p=new URL(req.url).pathname;if(req.method==='GET'&&p==='/api/library')return json(snapshot());if(req.method!=='POST')return json({error:'Niet gevonden'},404);try{if(p==='/api/library/sync')return json(await sync());if(p==='/api/library/claims')return json(await sync(false));if(p==='/api/library/game'){const result=editGame(games(),await req.json());if(result.length>50000)throw Error('Bibliotheeklimiet bereikt.');write('library/games',result);return json(snapshot())}if(p==='/api/library/delete'){const {id}=await req.json();write('library/games',games().filter(g=>g.id!==id));return json(snapshot())}return json({error:'Niet gevonden'},404)}catch(e){return json({error:e.message},400)}}};
}
