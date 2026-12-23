import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {spawnSync} from 'node:child_process';
import {analyse,trend,contextSummary,createAssistant,defaults} from '../assistant.mjs';
import {mcpHandler} from '../assistant-mcp.mjs';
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
test('MCP only advertises read tools, rejects unknown write requests and uses title filter',()=>{
 const handler=mcpHandler(read,()=>cat);const call=(name,args={})=>handler({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}});
 assert.equal(handler({jsonrpc:'2.0',id:2,method:'tools/list'}).result.tools.every(x=>x.annotations.readOnlyHint),true);
 assert.equal(call('save_price_comparison').error.code,-32602);
 const found=JSON.parse(call('find_game',{query:'Space'}).result.content[0].text);assert.equal(found.matches.length,1);assert.equal(found.matches[0].name,'Space game');
});
test('actual read-only stdio process requires opt-in and returns MCP JSON without writing database',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'petrov-mcp-')),database=path.join(dir,'data.sqlite'),store=createStore(database);
 for(const [k,v] of Object.entries(fixture))await store.put(k,JSON.stringify(v));store.db.close();
 const env={...process.env,DATABASE_PATH:database,ASSISTANT_MCP_ENABLED:'1'};
 const input=JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n'+JSON.stringify({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'find_game',arguments:{query:'Space'}}})+'\n';
 const r=spawnSync(process.execPath,['assistant-mcp.mjs'],{cwd:new URL('..',import.meta.url),env,input,encoding:'utf8'});assert.equal(r.status,0,r.stderr);const rows=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(rows.length,2);assert.equal(rows[1].result.isError,undefined);
 const denied=spawnSync(process.execPath,['assistant-mcp.mjs'],{cwd:new URL('..',import.meta.url),env:{...env,ASSISTANT_MCP_ENABLED:'0'},input,encoding:'utf8'});assert.notEqual(denied.status,0);
 fs.rmSync(dir,{recursive:true,force:true});
});
