import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibility,budgetSummary,quoteOffers,validateBuild,createUpgrade} from '../upgrade.mjs';
import {createStore} from '../storage.mjs';
const part=(name,specs={},sku=null,manualPrice=null,quantity=1)=>({name,specs,sku,manualPrice,quantity});
const build={budget:1000,current:{cpu:part('CPU',{socket:'AM4'}),motherboard:part('MB',{socket:'AM4',ramType:'DDR4',formFactor:'ATX',ramSlots:4,maxRamGb:128}),ram:part('memory',{ramType:'DDR4',capacityGb:32,modules:2}),case:part('case',{motherboardFormats:'ATX, mATX',psuFormats:'ATX',maxGpuMm:300,maxCoolerMm:160,radiatorsMm:'240, 280'}),psu:part('PSU',{watts:650,formFactor:'ATX'})},planned:{gpu:part('GPU',{lengthMm:310,recommendedPsuW:750},'42'),cpu:part('New CPU',{socket:'AM5'},null,200)}};
test('compatibility checks effective planned replacements, reports conflicts and missing specs',()=>{
 const map=Object.fromEntries(compatibility(build).map(x=>[x.id,x.status]));
 assert.equal(map.socket,'conflict');assert.equal(map.ram,'ok');assert.equal(map.ramSlots,'ok');assert.equal(map.form,'ok');assert.equal(map.gpuLength,'conflict');assert.equal(map.psu,'conflict');assert.equal(map.coolerSocket,'unknown');
 const plan={...build,planned:{...build.planned,cooler:part('AIO',{sockets:'AM5, AM4',radiatorMm:360})}};
 assert.equal(compatibility(plan).find(x=>x.id==='radiator').status,'conflict');
});
test('budget counts only planned parts and ranks confirmed delivered quotes separately from unknown shipping',()=>{
 const date='2026-12-23';
 const offers=[{sku:'42',shop:'A',date,price:100,shipping:null,stock:'Op voorraad'},{sku:'42',shop:'B',date,price:120,shipping:10,stock:'Op voorraad'},{sku:'42',shop:'C',date,price:110,shipping:30,stock:'Op voorraad'},{sku:'42',shop:'D',date,price:1,shipping:0,stock:'Uitverkocht'}];
 const quotes=quoteOffers(offers,'42');assert.equal(quotes.at(-1).shop,'A');assert.equal(quotes.at(-1).delivered,null);
 const result=budgetSummary(build,offers,date);assert.equal(result.lines.find(x=>x.slot==='gpu').quote.shop,'B');assert.equal(result.knownTotal,330);assert.equal(result.remaining,670);assert.equal(result.unknownShipping,1);assert.equal(result.complete,false);
 assert.equal(quoteOffers(offers,'42',2).every(o=>o.delivered===null),true);
 assert.equal(budgetSummary(build,offers,'2026-12-24').stale,1);
});
test('configuration validation and isolated persistent storage',async()=>{
 const store=createStore(':memory:');await store.put('smart/settings','{"currency":"UAH"}');
 const api=createUpgrade({UPDATES:store},()=>[{sku:'42'}]);
 const req=(data)=>new Request('http://localhost/api/upgrade',data===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
 assert.equal((await api.route(req(build))).status,200);
 const snapshot=await(await api.route(req())).json();assert.deepEqual(snapshot.build,build);
 assert.equal((await api.route(req({...build,budget:-5}))).status,400);
 assert.equal((await api.route(req({...build,planned:{gpu:part('X',{},'99')}}))).status,400);
 assert.deepEqual(await(await store.get('smart/settings')).json(),{currency:'UAH'});
 assert.deepEqual((await(await api.route(req())).json()).build,build);
 store.db.close();
});
