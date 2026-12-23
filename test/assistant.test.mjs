import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {analyse,trend,contextSummary,createAssistant,defaults} from '../assistant.mjs';
import {createStore} from '../storage.mjs';
import {amsterdamDay} from '../logic.mjs';
const date=amsterdamDay(),yesterday=new Date(Date.parse(date)-86400000).toISOString().slice(0,10);
const fixture={'steam/latest.json':{date,items:[{id:1,name:'Space game',type:0,eur:{amount:10,discount:50},uah:{amount:300,discount:50},r:1},{id:2,name:'Other',type:0,eur:{amount:30,discount:10},uah:{amount:400,discount:10},r:2}]},'steam/history.json':{[yesterday]:{'1':[20,200],'2':[20,350]}},'pricing/latest.json':[{sku:'123',shop:'Shop',price:99,shipping:null,date,stock:'Op voorraad',url:'https://example.com/product'}],'pricing/history.json':{[yesterday]:[{sku:'123',price:120,stock:'Op voorraad'}]},'smart/claims':[{title:'Existing'}]};
const read=(k,f)=>fixture[k]??f,cat=[{sku:'123',name:'CPU'}];
test('price advice uses matching currency, measured date, separate budget and sufficient history',()=>{
 const eu=analyse(read,cat,date,{...defaults,gameBudget:15});assert.equal(eu.steam[0].name,'Space game');assert.equal(eu.steam[0].low,10);assert.equal(eu.steam[0].change,-50);assert.equal(eu.steam[0].advice,'compare');assert.equal(eu.steam[1].withinBudget,false);assert.equal(eu.hardware[0].low,99);assert.equal(eu.hardware[0].shipping,null);
 const ua=analyse(read,cat,date,{...defaults,currency:'UAH',gameBudget:350});assert.equal(ua.steam[0].low,200);assert.equal(ua.steam[0].advice,'wait');assert.equal(ua.steam[0].change,50);
 assert.equal(trend([],10,date,date).advice,'insufficient');assert.equal(trend([],10,yesterday,date).advice,'stale');
 assert.equal(contextSummary(eu,defaults,'Other').steam[0].name,'Other');
});
test('preferences and daily briefings are persisted; failed rerun never deletes success',async()=>{
 const store=createStore(':memory:');for(const [k,v] of Object.entries(fixture))await store.put(k,JSON.stringify(v));
 let calls=0,fail=false;
 const a=createAssistant(store,()=>cat,async m=>{calls++;assert.ok(m[0].content.includes('geen tools'));if(fail)throw Error('offline');return 'Test advies'},async()=>[]);
 let r=await a.route(new Request('http://localhost/api/assistant/preferences',{method:'POST',body:JSON.stringify({...defaults,currency:'UAH',gameBudget:350})}));assert.equal(r.status,200);
 const first=await a.daily();assert.equal(first.text,'Test advies');assert.equal((await a.daily()).id,first.id);assert.equal(calls,1);
 fail=true;assert.equal((await a.daily(true)).id,first.id);
 assert.deepEqual(await(await store.get('smart/claims')).json(),fixture['smart/claims']);
 assert.equal(a.prefs().currency,'UAH');store.db.close();
});
