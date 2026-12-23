import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../storage.mjs';
import {createDeals,normalizeItadDeal,cleanHardwareSource,fresh,dailyMin} from '../deals.mjs';
const date='2026-12-23',yesterday='2026-12-22',id='01849783-6a26-7147-ab32-71804ca47e8e',now=Date.parse(date+'T12:00:00Z');
const cat=[{sku:'42',name:'Exact GPU',mpn:'GPU-42',sources:[]}];
const deal=(amount=8,more={})=>({shop:{id:1,name:'GOG'},price:{amount,currency:'EUR'},regular:{amount:30,currency:'EUR'},cut:73,voucher:'CODE',timestamp:date+'T10:00:00Z',expiry:date+'T23:59:00Z',url:'https://example.com/product?affiliate=original',...more});
const request=(lib,path,x)=>lib.route(new Request('http://localhost/api/deals'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(x)}));
test('strict normalized prices, expiry, unmodified affiliate URL and currency',()=>{
 const d=normalizeItadDeal(deal(), 'steam:42','Test',new Date(now).toISOString());assert.equal(d.price,8);assert.equal(d.voucher,'CODE');assert.equal(d.url,deal().url);
 assert.equal(normalizeItadDeal(deal(8,{price:{amount:8,currency:'USD'}}),'steam:42','Test',''),null);
 assert.ok(fresh({...d,day:date},date,now));assert.equal(fresh({...d,day:date,expiry:yesterday},date,now),false);assert.equal(fresh({...d,day:date,failed:true},date,now),false);
 assert.equal(dailyMin([{...d,price:8}],[{...d,price:10}])[0].price,8);
});
test('hardware source rejects arbitrary fetch/credentials/queries and checks exact catalog',()=>{
 assert.equal(cleanHardwareSource({sku:'42',shop:'Coolblue',url:'https://www.coolblue.nl/product/42'},cat).mpn,'GPU-42');
 for(const url of ['https://localhost/product/42','https://coolblue.nl.evil.example/product','https://coolblue.nl/product?url=http://localhost','https://coolblue.nl:8443/product','https://user@coolblue.nl/product','https://coolblue.nl/account/login'])assert.throws(()=>cleanHardwareSource({sku:'42',shop:'Coolblue',url},cat));
});
test('ITAD exact wishlist ID, NL/EUR, local historical minima, cross-shop alerts, stale error protection and existing data',async()=>{
 const store=createStore(':memory:');const put=(k,v)=>store.put(k,JSON.stringify(v));
 const steam={date,items:[{id:42,name:'Test game',eur:{amount:12,discount:20},uah:{amount:400,discount:20}}]};await put('steam/latest.json',steam);await put('steam/history.json',{[yesterday]:{'42':[10,300]}});await put('smart/claims',[{title:'Original'}]);await put('assistant/preferences',{currency:'EUR',gameBudget:10,preferredDiscount:30});
 let fail=false,calls=0,amount=8;
 const lib=createDeals(store,()=>cat,{day:()=>date,clock:()=>now,apiKey:'private-key',fetcher:async(u,o)=>{calls++;assert.equal(u.hostname,'api.isthereanydeal.com');assert.equal(o.headers['ITAD-API-Key'],'private-key');assert.equal(u.searchParams.has('key'),false);if(fail)return new Response('',{status:429,headers:{'retry-after':'600'}});if(u.pathname.includes('lookup')){assert.equal(u.searchParams.get('appid'),'42');return Response.json({found:true,game:{id,title:'Test game'}})}assert.equal(u.searchParams.get('country'),'NL');if(u.pathname.includes('prices')){assert.deepEqual(JSON.parse(o.body),[id]);return Response.json([{id,historyLow:{all:{amount:5,currency:'EUR'}},deals:[deal(amount)]}])}return Response.json({list:[]})}});
 let snap=await lib.refresh(),eu=snap.groups.find(g=>g.currency==='EUR'&&g.id==='steam:42'),ua=snap.groups.find(g=>g.currency==='UAH');
 assert.equal(eu.best.price,8);assert.equal(eu.offers.length,2);assert.equal(eu.lowest.price,8);assert.equal(eu.previousLow.price,10);assert.equal(eu.providerLow.price,5);assert.equal(eu.atLow,true);assert.equal(eu.personal,true);assert.equal(ua.best.price,400);assert.equal(ua.lowest.price,300);
 assert.equal((await request(lib,'/alert',{productId:'steam:42',currency:'EUR',mode:'low',enabled:true})).status,200);
 assert.equal((await(await store.get('smart/notifications')).json()).length,1);await lib.refresh();assert.equal((await(await store.get('smart/notifications')).json()).length,1);
 fail=true;const before=calls;snap=await lib.refresh();assert.equal(calls,before+1);eu=snap.groups.find(g=>g.currency==='EUR'&&g.id==='steam:42');assert.equal(eu.best.price,12);assert.ok(eu.offers.find(o=>o.shop==='GOG').failed);assert.equal(eu.lowest.price,8);
 await lib.refresh();assert.equal(calls,before+1);assert.deepEqual(await(await store.get('steam/latest.json')).json(),steam);assert.deepEqual(await(await store.get('smart/claims')).json(),[{title:'Original'}]);
 assert.equal((await request(lib,'/refresh',{})).status,429);store.db.close();
});
test('extra hardware exact MPN, unknown delivery fees, manual coupon expiry and failed refresh',async()=>{
 const store=createStore(':memory:');let match=true;
 const lib=createDeals(store,()=>cat,{day:()=>date,clock:()=>now,fetcher:async(url,o)=>{assert.equal(o.redirect,'error');return new Response('<script type="application/ld+json">'+JSON.stringify({'@type':'Product',mpn:match?'GPU-42':'wrong',offers:{priceCurrency:'EUR',price:99,availability:'https://schema.org/InStock'}})+'</script>')}});
 assert.equal((await request(lib,'/source',{sku:'42',shop:'Coolblue',url:'https://www.coolblue.nl/product/42'})).status,200);
 let v=await lib.refresh();assert.equal(v.groups[0].best.price,99);assert.equal(v.groups[0].best.shipping,null);
 match=false;v=await lib.refresh();assert.equal(v.groups[0].best,null);assert.equal(v.groups[0].lowest.price,99);
 assert.equal((await request(lib,'/coupon',{shop:'Coolblue',code:'TEST',expiry:date,conditions:'voorwaarden',url:'https://coolblue.nl/product/42'})).status,200);assert.equal(lib.snapshot().coupons[0].active,true);
 assert.equal((await request(lib,'/coupon',{shop:'Coolblue',code:'TEST',expiry:yesterday,conditions:'',url:'https://coolblue.nl/product/42'})).status,400);
 store.db.close();
});
