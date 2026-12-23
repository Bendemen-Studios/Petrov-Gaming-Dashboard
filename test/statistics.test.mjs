import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../storage.mjs';
import {createStatistics,uniqueClaims,claimKey,autoClaimEvidence} from '../statistics.mjs';
import {createClaimerStore} from '../claimer/core.mjs';
import {verifiedSteam,parseEpic} from '../claimer/discovery.mjs';
const DAY='2026-12-23';
const setup=()=>{const store=createStore(':memory:');const app=createStatistics(store,{today:()=>DAY,clock:()=>Date.parse(DAY+'T12:00Z')});return {store,app}};
const post=async(app,path,data,code=200)=>{const r=await app.route(new Request('http://localhost/api/statistics/'+path+'?period=all',{method:'POST',body:JSON.stringify(data)}));const x=await r.json();assert.equal(r.status,code,JSON.stringify(x));return x};
const p=(extra={})=>({title:'Game',kind:'game',date:'2026-11-02',currency:'EUR',paid:12.34,reference:20,referenceNote:'Receipt list price',...extra});
const claims=[{title:'Game',platform:'Steam',date:'2026-10-01',url:'https://store.steampowered.com/app/42/'},{title:'Game',platform:'Steam',date:'2026-10-02',url:'https://store.steampowered.com/app/42/Game/?x=1'},{title:'Game',platform:'Epic',date:'2026-10-02',url:'https://store.epicgames.com/nl/p/game'},{title:'Game',platform:'Epic',date:'2026-10-03',url:'https://store.epicgames.com/en-US/p/game/home'}];
test('exact cents, category, above-reference and separate currencies',async()=>{
 const {store,app}=setup();await post(app,'purchase',p());await post(app,'purchase',p({title:'CPU',kind:'hardware',paid:100.01,reference:99.99}));await post(app,'purchase',p({currency:'UAH',paid:500,reference:null}));
 const s=app.snapshot('2026-11');assert.equal(s.totals.EUR.grossMinor,11235);assert.equal(s.totals.EUR.savingsMinor,766);assert.equal(s.totals.EUR.aboveReferenceMinor,2);assert.equal(s.totals.UAH.netMinor,50000);assert.equal(s.breakdown.hardware.EUR.grossMinor,10001);assert.equal(s.timeline.length,30);store.db.close();
});
test('refunds on their own date, retrospective savings exclusion and guarded editing',async()=>{
 const {store,app}=setup();let s=await post(app,'purchase',p());const id=s.transactions[0].id;
 s=await post(app,'refund',{purchaseId:id,date:'2026-12-01',amount:3.34});const ref=s.transactions.find(x=>x.type==='refund').id;
 assert.equal(s.totals.EUR.netMinor,900);assert.equal(s.totals.EUR.savingsMinor,0);assert.equal(app.snapshot('2026-12').totals.EUR.netMinor,-334);assert.equal(app.snapshot('2026-11').totals.EUR.netMinor,1234);
 await post(app,'refund',{purchaseId:id,date:DAY,amount:9.01},400);await post(app,'purchase',p({id,currency:'USD'}),400);await post(app,'transaction/delete',{id},400);await post(app,'transaction/delete',{id:ref});assert.equal(app.snapshot('all').totals.EUR.savingsMinor,766);store.db.close();
});
test('claim identities are deduplicated by platform and date; unknown values stay unknown',async()=>{
 const {store,app}=setup();await store.put('smart/claims',JSON.stringify(claims));const u=uniqueClaims(claims);assert.equal(u.length,2);assert.equal(u.find(c=>c.platform==='steam').date,'2026-10-01');let s=app.snapshot('all');assert.equal(s.claimStats.unknown,2);assert.equal(s.claimStats.rawCount,4);
 const id=claimKey(claims[0]);await post(app,'claim',{id,value:14.99,currency:'EUR',note:'Archived store listing'});s=app.snapshot('2026');assert.equal(s.totals.EUR.freeValueMinor,1499);assert.equal(s.totals.EUR.savingsMinor,0);assert.equal(s.claimStats.known,1);await post(app,'claim',{id,remove:true});assert.equal(app.snapshot('all').claimStats.unknown,2);assert.deepEqual(await(await store.get('smart/claims')).json(),claims);store.db.close();
});
test('invalid amount, future date, missing sources and invalid periods remain non-mutating',async()=>{
 const {store,app}=setup();for(const extra of [{paid:1.002},{paid:-1},{date:'2026-02-30'},{date:'2027-01-01'},{referenceNote:''},{referenceUrl:'javascript:alert(1)'},{currency:'BTC'}])await post(app,'purchase',p(extra),400);
 assert.equal((await app.route(new Request('http://localhost/api/statistics?period=2026-13'))).status,400);assert.equal(app.snapshot('all').transactions.length,0);assert.equal(await store.get('stats/ledger'),null);store.db.close();
});
test('dated sessions are separate from lifetime library totals and existing keys survive',async()=>{
 const {store,app}=setup();const originals={'smart/claims':claims,'smart/notifications':[{id:'old',read:true}],'deals/sources':{a:1},'library/games':[{id:'g1',title:'Game',platform:'steam',status:'playing',manualMinutes:120}]};
 for(const [k,v] of Object.entries(originals))await store.put(k,JSON.stringify(v));
 let s=await post(app,'session',{gameId:'g1',date:DAY,minutes:45});assert.equal(s.play.minutes,45);assert.equal(s.play.library.totalMinutes,120);assert.equal(s.play.sessions,1);assert.equal(s.play.top[0].title,'Game');assert.equal(app.snapshot('2026-11').play.minutes,0);const other=createStatistics(store,{today:()=>DAY});assert.equal(other.snapshot('all').play.minutes,45);
 await post(app,'session',{title:'Game',date:DAY,minutes:1441},400);await post(app,'session/delete',{id:s.sessions[0].id});assert.equal(app.snapshot('all').play.minutes,0);for(const [k,v] of Object.entries(originals))assert.deepEqual(await(await store.get(k)).json(),v);store.db.close();
});
test('only explicit fresh original prices accompany confirmed new automatic claims',async()=>{
 const {store,app}=setup();const c=createClaimerStore(store);const now=Date.now();const offer=verifiedSteam('42',{'42':{success:true,data:{name:'Example',type:'game',is_free:false,price_overview:{initial:1999,final:0,discount_percent:100,currency:'EUR'}}}},now);
 assert.equal(offer.reference.minor,1999);assert.equal(autoClaimEvidence({date:DAY},offer.reference,new Date(now+7*3600000).toISOString()),null);
 c.upsert([offer]);c.result(offer,'manual','not confirmed');assert.equal(await store.get('stats/claimEvidence'),null);
 c.result(offer,'claimed','confirmed');const data=await(await store.get('stats/claimEvidence')).json();assert.equal(Object.values(data)[0].minor,1999);assert.equal(app.snapshot('all').totals.EUR.freeValueMinor,1999);
 c.result(offer,'claimed','confirmed again');assert.equal(app.snapshot('all').claimStats.total,1);store.db.close();
});
