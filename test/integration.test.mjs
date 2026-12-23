import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createStore} from '../storage.mjs';
import {parseOffer,parseWishlist,epicGames,readRSS} from '../collectors.mjs';
const date='2026-12-23';
test('exact product match, mismatched variant excluded, unknown shipping omitted',()=>{
 const html='<script type="application/ld+json">'+JSON.stringify({'@type':'Product',mpn:'90DC00J8-B09000',offers:{priceCurrency:'EUR',price:279,availability:'https://schema.org/InStock'}})+'</script>';
 const source={shop:'Example',url:'https://example.com/product'};const p={sku:'1167136',mpn:'90DC00J8-B09000'};
 const found=parseOffer(html,p,source,date);assert.equal(found.price,279);assert.equal(found.stock,'Op voorraad');assert.equal(found.shipping,undefined);
 assert.equal(parseOffer(html,{...p,mpn:'90DC00J0-B09030'},source,date),null);
 assert.equal(parseOffer('<title>Access denied</title>',p,source,date),null);
});
test('wishlist parse and empty/non-wishlist protection',()=>{
 assert.deepEqual(parseWishlist('<title>Megekko.nl - Jouw verlanglijst</title><a href="/product/8200/979052/Processor">CPU</a>'),[{sku:'979052',url:'https://www.megekko.nl/product/8200/979052/Processor'}]);
 assert.throws(()=>parseWishlist('<title>Sign in</title>'));
 assert.throws(()=>parseWishlist('<title>Megekko.nl - Jouw verlanglijst</title>'));
});
test('real promotion dates, no mystery or free-to-play mistaken for free-to-keep',async()=>{
 const p={title:'Test title',productSlug:'test-123',categories:[{path:'games'},{path:'freegames/vaulted'}],price:{totalPrice:{originalPrice:0,discountPrice:0}},promotions:{promotionalOffers:[{promotionalOffers:[{startDate:'2026-12-23T16:00:00Z',endDate:'2026-12-24T16:00:00Z',discountSetting:{discountPercentage:0}}]}]}};
 const f=async()=>new Response(JSON.stringify({data:{Catalog:{searchStore:{elements:[p,{...p,productSlug:'[]'}, {...p,promotions:null}]}}}}));
 const a=await epicGames(f,Date.parse('2026-12-23T19:00:00Z'));assert.equal(a.length,1);assert.equal(a[0].url,'https://store.epicgames.com/nl/p/test-123');assert.match(a[0].details,/17:00/);
});
test('SQLite persistence across connections',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'petrov-db-'));const f=path.join(tmp,'x.sqlite');
 const s=createStore(f);await s.put('test/key','{"ok":true}');s.db.close();
 const b=createStore(f);assert.deepEqual(await(await b.get('test/key')).json(),{ok:true});assert.deepEqual((await b.list({prefix:'test/'})).objects,[{key:'test/key'}]); b.db.close();fs.rmSync(tmp,{recursive:true});
});
test('HTTP server auth, source data, same origin, Ollama request and manual history',async t=>{
 const mock=http.createServer(async(req,res)=>{let b='';for await(const c of req)b+=c;const x=JSON.parse(b);assert.equal(x.model,'local-test');assert.equal(x.stream,false);res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content:'Testantwoord uit lokale AI'}}))});
 await new Promise(r=>mock.listen(0,'127.0.0.1',r));const mp=mock.address().port;
 const reserve=http.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'petrov-server-'));
 const fixturePath=path.join(dir,'catalog.json');fs.writeFileSync(fixturePath,JSON.stringify([{sku:'1167136',mpn:'EXAMPLE-MPN',list:'45024',name:'Example case',category:'Behuizing',sources:[]}]));
 const db=createStore(path.join(dir,'db.sqlite'));await db.put('seeded','true');
 const date='2026-12-22',offer={date,sku:'1167136',shop:'Example',price:100,stock:'Op voorraad',shipping:5,url:'https://example.com/product'};
 await db.put('pricing/latest.json',JSON.stringify([offer]));await db.put('pricing/history.json',JSON.stringify({[date]:[offer]}));db.db.close();
 const base='http://127.0.0.1:'+port, password='integration-test-secret-only';
 const app=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),PUBLIC_ORIGIN:base,ADMIN_PASSWORD:password,ADMIN_USER:'ben',OLLAMA_URL:'http://127.0.0.1:'+mp,OLLAMA_MODEL:'local-test',DISABLE_SCHEDULER:'1',DATABASE_PATH:path.join(dir,'db.sqlite'),CATALOG_PATH:fixturePath},stdio:['ignore','pipe','pipe']});
 t.after(async()=>{app.kill();await new Promise(r=>mock.close(r));fs.rmSync(dir,{recursive:true,force:true})});
 const failures=[];app.stderr.on('data',x=>failures.push(x.toString()));
 const headers={authorization:'Basic '+Buffer.from('ben:'+password).toString('base64')};
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await new Promise(r=>setTimeout(r,80))}}
 assert.equal((await fetch(base)).status,401,failures.join('\n'));
 const home=await fetch(base,{headers});assert.equal(home.status,200);assert.match(await home.text(),/AI-assistent/);
 const cat=await (await fetch(base+'/api/catalog',{headers})).json();assert.equal(cat.products.length,1);
 const hist=await (await fetch(base+'/api/history/hardware?id=1167136&days=90',{headers})).json();assert.ok(hist.history.length>=1,'fixture history');
 const apiHeaders={...headers,'content-type':'application/json',origin:base};
 let r=await fetch(base+'/api/assistant',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:JSON.stringify({question:'Test'})});assert.equal(r.status,403);
 r=await fetch(base+'/api/assistant',{method:'POST',headers:apiHeaders,body:JSON.stringify({question:'Test'})});assert.equal(r.status,200);assert.equal((await r.json()).answer,'Testantwoord uit lokale AI');
 r=await fetch(base+'/api/manual-update',{method:'POST',headers:apiHeaders,body:JSON.stringify({date:new Date().toISOString().slice(0,10),slot:'20:00',items:[{category:'Gamescom',title:'Integration test',details:'test only',url:'https://example.com/'}]})});assert.equal(r.status,200);assert.ok((await r.json()).items.some(x=>x.title==='Integration test'));
 r=await fetch(base+'/api/list-names',{method:'POST',headers:apiHeaders,body:JSON.stringify({'45024':'Nieuwe naam','53757':'Processor'})});assert.equal(r.status,200);
 assert.equal((await (await fetch(base+'/api/list-names',{headers})).json()).names['45024'],'Nieuwe naam');
 const settings=await (await fetch(base+'/api/smart/settings',{headers})).json();assert.equal(settings.currency,'EUR');
 assert.equal((await fetch(base+'/api/smart/claims')).status,401);
 const claim={date:new Date().toISOString().slice(0,10),platform:'Epic',store:'Epic',title:'Integration test',url:'https://example.com/game'};
 const payload=JSON.stringify({claims:[claim]});
 assert.equal((await fetch(base+'/api/smart/claims',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:payload})).status,403);
 assert.equal((await fetch(base+'/api/smart/claims',{method:'POST',headers:apiHeaders,body:payload})).status,200);
 assert.deepEqual((await (await fetch(base+'/api/smart/claims',{headers})).json()).claims,[claim]);
 const lows=await (await fetch(base+'/api/smart/lowest?kind=hardware&id=1167136',{headers})).json();assert.ok(lows.lowest.EUR.price>0);

 const getUp=await (await fetch(base+'/api/upgrade',{headers})).json();assert.equal(getUp.build.budget,null);
 const up={budget:600,current:{},planned:{case:{name:'Example case',quantity:1,manualPrice:null,sku:'1167136',specs:{maxGpuMm:300}}}};
 assert.equal((await fetch(base+'/api/upgrade',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:JSON.stringify(up)})).status,403);
 assert.equal((await fetch(base+'/api/upgrade',{method:'POST',headers:apiHeaders,body:JSON.stringify(up)})).status,200);
 const saved=await (await fetch(base+'/api/upgrade',{headers})).json();assert.equal(saved.build.budget,600);assert.equal(saved.budget.knownTotal,105);

 const cl=await (await fetch(base+'/api/claimer',{headers})).json();assert.equal(cl.settings.autoSteam,false);
 assert.equal((await fetch(base+'/api/claimer/check',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:'{}'})).status,403);
 assert.equal((await fetch(base+'/api/claimer/check',{method:'POST',headers:apiHeaders,body:'{}'})).status,200);

 const gc=await (await fetch(base+'/api/gamescom',{headers})).json();assert.equal(gc.event.year,2027);
 assert.equal((await fetch(base+'/api/gamescom/plan',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:JSON.stringify(gc.plan)})).status,403);
 assert.equal((await fetch(base+'/api/gamescom/plan',{method:'POST',headers:apiHeaders,body:JSON.stringify({...gc.plan,budget:800})})).status,200);
 assert.equal((await(await fetch(base+'/api/gamescom',{headers})).json()).plan.budget,800);

 const lib=await (await fetch(base+'/api/library',{headers})).json();assert.equal(lib.stats.total,0);
 assert.equal((await fetch(base+'/api/library/game',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:'{}'})).status,403);
 const libSaved=await fetch(base+'/api/library/game',{method:'POST',headers:apiHeaders,body:JSON.stringify({platform:'epic',title:'Manual game',status:'playing',favorite:true,notes:'Test',hours:2})});assert.equal(libSaved.status,200);assert.equal((await libSaved.json()).stats.totalMinutes,120);
 assert.equal((await fetch(base+'/mcp',{method:'POST',headers:apiHeaders,body:'{}'})).status,404);
 const notifications=await (await fetch(base+'/api/notify',{headers})).json();assert.equal(notifications.settings.channels.email,false);assert.equal(notifications.scheduler,false);
 assert.equal((await fetch(base+'/api/notify')).status,401);
 assert.equal((await fetch(base+'/notify-sw.js')).status,401);
 const sw=await fetch(base+'/notify-sw.js',{headers});assert.equal(sw.status,200);assert.match(await sw.text(),/notificationclick/);
 assert.equal((await fetch(base+'/api/notify/settings',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:'{}'})).status,403);
 assert.equal((await fetch(base+'/api/notify/settings',{method:'POST',headers:apiHeaders,body:JSON.stringify({...notifications.settings,digestEnabled:false})})).status,200);
 const st=await (await fetch(base+'/api/statistics?period=all',{headers})).json();assert.equal(st.claimStats.total,1);assert.equal(st.claimStats.unknown,1);
 assert.equal((await fetch(base+'/api/statistics')).status,401);
 const entry=JSON.stringify({title:'Recorded purchase',date:claim.date,currency:'EUR',kind:'game',paid:4.99});
 assert.equal((await fetch(base+'/api/statistics/purchase',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:entry})).status,403);
 const savedStats=await fetch(base+'/api/statistics/purchase?period=all',{method:'POST',headers:apiHeaders,body:entry});assert.equal(savedStats.status,200);assert.equal((await savedStats.json()).totals.EUR.netMinor,499);
 assert.equal((await fetch(base+'/api/statistics?period=2026-13',{headers})).status,400);
 assert.equal((await (await fetch(base+'/api/notify',{headers})).json()).settings.digestEnabled,false);
 const dh=await (await fetch(base+'/api/deals',{headers})).json();assert.ok(dh.groups.some(g=>g.id==='hw:1167136'));assert.equal(dh.groups[0].lowest.price,100);
 assert.equal((await fetch(base+'/api/deals')).status,401);
 assert.equal((await fetch(base+'/api/deals/alert',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:'{}'})).status,403);
 assert.equal((await fetch(base+'/api/deals/source',{method:'POST',headers:apiHeaders,body:JSON.stringify({sku:'1167136',shop:'Coolblue',url:'https://www.coolblue.nl/product/42'})})).status,200);
 const ai=await (await fetch(base+'/api/assistant/analysis',{headers})).json();assert.equal(ai.preferences.currency,'EUR');
 assert.equal((await fetch(base+'/api/assistant/preferences',{method:'POST',headers:{...apiHeaders,origin:'https://untrusted.example'},body:JSON.stringify(ai.preferences)})).status,403);
 assert.equal((await fetch(base+'/api/assistant/preferences',{method:'POST',headers:apiHeaders,body:JSON.stringify({...ai.preferences,currency:'UAH'})})).status,200);
 const ab=await (await fetch(base+'/api/assistant/briefing',{method:'POST',headers:apiHeaders,body:'{}'})).json();assert.equal(ab.briefing.text,'Testantwoord uit lokale AI');

});
test('upgrade starts against existing v1.0.0 store without replacing records',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'petrov-upgrade-')),dbPath=path.join(dir,'dashboard.sqlite');
 const store=createStore(dbPath);
 const legacy={
  seeded:true,
  'preferences/list-names.json':{'45024':'Mijn eigen lijst','53757':'Eigen hardware'},
  'steam/latest.json':{date:'2026-12-22',items:[{id:42,name:'Personal historic game',eur:{amount:4},uah:{amount:40}}]},
  'steam/history.json':{'2026-12-22':{'42':[4,40]}},
  'updates/2026-12-22/1000.json':{date:'2026-12-22',slot:'10:00',items:[{category:'Overzicht',title:'Eigen update',details:'Oude gegevens behouden'}]},
  'jobs/brief/2026-12-22/10:00':{completedAt:'2026-12-22T09:00:00Z'}
 };
 for(const [k,v] of Object.entries(legacy))await store.put(k,JSON.stringify(v));
 store.db.close();
 const reserve=http.createServer();await new Promise(r=>reserve.listen(0,'127.0.0.1',r));const port=reserve.address().port;await new Promise(r=>reserve.close(r));
 const base='http://127.0.0.1:'+port,password='integration-test-secret-only';
 const app=spawn(process.execPath,['server.mjs'],{cwd:new URL('..',import.meta.url),env:{...process.env,PORT:String(port),PUBLIC_ORIGIN:base,ADMIN_PASSWORD:password,ADMIN_USER:'ben',DISABLE_SCHEDULER:'1',DATABASE_PATH:dbPath},stdio:'ignore'});
 t.after(async()=>{if(app.exitCode===null){app.kill();await new Promise(r=>app.once('exit',r))}fs.rmSync(dir,{recursive:true,force:true})});
 const headers={authorization:'Basic '+Buffer.from('ben:'+password).toString('base64')};
 for(let i=0;i<60;i++){try{await fetch(base);break}catch{await new Promise(r=>setTimeout(r,80))}}
 assert.equal((await (await fetch(base+'/api/steam',{headers})).json()).items[0].name,'Personal historic game');
 assert.equal((await (await fetch(base+'/api/list-names',{headers})).json()).names['45024'],'Mijn eigen lijst');
 assert.equal((await (await fetch(base+'/api/smart/lowest?kind=steam&id=42',{headers})).json()).lowest.UAH.price,40);
 const check=createStore(dbPath);for(const [k,v] of Object.entries(legacy))assert.deepEqual(await(await check.get(k)).json(),v);check.db.close();
});
