import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../storage.mjs';
import {createLibrary,steamMerge,claimMerge,editGame,libraryStats} from '../library.mjs';
import {createAI} from '../gemini.mjs';
test('Steam imports merge and preserve user preferences, claims deduplicate',()=>{
 let games=claimMerge([],[{platform:'Epic',title:'Epic game'},{platform:'epic',title:'Epic game'},{platform:'Steam',title:'Game',url:'https://store.steampowered.com/app/11/'}]);
 games=editGame(games,{id:'steam:11',status:'completed',favorite:true,notes:'Done',hours:null});
 games=steamMerge(games,[{appid:11,name:'Game',playtime_forever:120},{appid:12,name:'Other',playtime_forever:0}]);
 assert.equal(games.length,3);assert.equal(games.find(x=>x.id==='steam:11').notes,'Done');assert.equal(games.find(x=>x.id==='steam:11').status,'completed');assert.equal(libraryStats(games).totalMinutes,120);assert.equal(libraryStats(games).unknown,1);
});
test('failed or private Steam import preserves saved data and claims',async()=>{
 const store=createStore(':memory:');await store.put('smart/claims',JSON.stringify([{platform:'epic',title:'Free'}]));await store.put('assistant/preferences','{"currency":"UAH"}');
 let fail=false;const lib=createLibrary(store,{steamId:'76561198111111111',apiKey:'secret',fetcher:async u=>{assert.equal(u.hostname,'api.steampowered.com');return Response.json({response:fail?{}:{games:[{appid:11,name:'Test',playtime_forever:30}]}})}});
 assert.equal((await lib.sync()).stats.total,2);fail=true;const x=await lib.sync();assert.equal(x.stats.total,2);assert.ok(x.sync.error);assert.deepEqual(await(await store.get('assistant/preferences')).json(),{currency:'UAH'});store.db.close();
});
test('Gemini explicit opt-in, key only in header, persistent quota, no paid fallback',async()=>{
 const store=createStore(':memory:');let calls=0,local=0;const env={AI_PROVIDER:'gemini',GEMINI_API_KEY:'secret',GEMINI_FREE_TIER_CONFIRMED:'1',GEMINI_SHARE_CONTEXT:'1',GEMINI_DAILY_LIMIT:'1'};
 const fetcher=async (u,o)=>{calls++;assert.ok(u.includes('gemini-3.1-flash-lite'));assert.equal(o.headers['x-goog-api-key'],'secret');assert.ok(!o.body.includes('secret'));return Response.json({candidates:[{content:{parts:[{text:'Answer'}]}}]})};
 const fallback=async()=>{local++;return 'local'};
 const messages=[{role:'system',content:'Prompt'},{role:'user',content:'Vraag'}];
 await assert.rejects(createAI(store,fallback,{...env,GEMINI_SHARE_CONTEXT:'0'},fetcher).call(messages),/niet geactiveerd/);
 assert.equal(await createAI(store,fallback,env,fetcher).call(messages),'Answer');
 await assert.rejects(createAI(store,fallback,env,fetcher).call(messages),/daglimiet/);
 assert.equal(calls,1);assert.equal(local,0);assert.equal(await createAI(store,fallback,{},fetcher).call(messages),'local');store.db.close();
});
test('Gemini quota errors do not retry and count against the limit',async()=>{
 const store=createStore(':memory:');let calls=0;const ai=createAI(store,async()=>assert.fail('fallback'),{AI_PROVIDER:'gemini',GEMINI_API_KEY:'secret',GEMINI_FREE_TIER_CONFIRMED:'1',GEMINI_SHARE_CONTEXT:'1'},async()=>{calls++;return new Response('',{status:429})});
 await assert.rejects(ai.call([{role:'user',content:'Test'}]),/quota/);assert.equal(calls,1);assert.equal(ai.status().used,1);store.db.close();
});
