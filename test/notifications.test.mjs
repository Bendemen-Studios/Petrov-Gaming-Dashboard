import test from 'node:test';
import assert from 'node:assert/strict';
import {createECDH,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {createStore} from '../storage.mjs';
import {createNotifications,defaults} from '../notifications.mjs';
import {createTransport,transportConfig,cleanSubscription,DeliveryError,discordURL} from '../notify/transport.mjs';
const DAY='2026-12-23',at=Date.parse(DAY+'T19:00:00Z'),time=n=>new Date(n).toISOString();
const cfg={email:{configured:true,fingerprint:'email-secret-hash'},discord:{configured:true,fingerprint:'discord-secret-hash'},hux:{configured:true,fingerprint:'hux-secret-hash'},push:{configured:true,fingerprint:'vapid-hash',publicKey:'public-key'}};
const opts=(x={})=>({...defaults,channels:{email:false,discord:false,hux:false,push:false},...x});
const note=(id,createdAt,type='price')=>({id,title:'Saved alert',details:'Details',createdAt:time(createdAt),date:DAY,type,read:false});
const call=(app,path,body)=>app.route(new Request('http://localhost/api/notify'+path,{method:'POST',body:JSON.stringify(body)}));
test('no historical resend or default external send; persistent dedupe and retry state',async()=>{
 const store=createStore(':memory:');let now=at,fail=true,sends=0;const original=note('old',at-1000);
 await store.put('smart/notifications',JSON.stringify([original]));await store.put('library/games',JSON.stringify([{id:'original'}]));
 const transport={config:()=>cfg,send:async(c,e)=>{assert.equal(c,'discord');assert.equal(e.id,'new');sends++;if(fail)throw new DeliveryError('HTTP 429',true,120000)}};
 const app=createNotifications(store,{clock:()=>now,transport,scheduler:false});
 await app.tick();assert.equal(sends,0);assert.equal(app.status().subscriptions.length,0);
 app.saveSettings(opts({channels:{...opts().channels,discord:true},digestEnabled:false,giveawayEnabled:false}));
 now+=1000;await store.put('smart/notifications',JSON.stringify([note('new',now),original]));await app.tick();
 assert.equal(sends,1);assert.equal(app.status().deliveryCounts.retry,1);assert.equal(app.status().deliveries[0].next_at,now+120000);
 await app.tick();assert.equal(sends,1);now+=120000;fail=false;
 const restarted=createNotifications(store,{clock:()=>now,transport,scheduler:false});await restarted.tick();await restarted.tick();assert.equal(sends,2);assert.equal(restarted.status().deliveryCounts.sent,1);
 assert.deepEqual(await(await store.get('smart/notifications')).json(),[note('new',at+1000),original]);assert.deepEqual(await(await store.get('library/games')).json(),[{id:'original'}]);
 assert.ok(!JSON.stringify(restarted.status()).includes('secret-hash'));store.db.close();
});
test('digest and exact giveaway deadlines are idempotent and preserve reads; owned, stale, unknown expiry excluded',async()=>{
 const store=createStore(':memory:');let now=at;
 await store.put('smart/notifications',JSON.stringify([{...note('old',at-1000),read:true}]));
 await store.put('smart/claims',JSON.stringify([{platform:'Epic',title:'Already owned',url:'https://store.epicgames.com/nl/p/owned'}]));
 await store.put('notify/epic',JSON.stringify({checkedAt:time(now),items:[{title:'Fresh giveaway',url:'https://store.epicgames.com/nl/p/fresh',endsAt:time(now+3600000)},{title:'Already owned',url:'https://store.epicgames.com/en-US/p/owned',endsAt:time(now+3600000)},{title:'Expired',url:'https://store.epicgames.com/nl/p/expired',endsAt:time(now-1000)},{title:'Unknown time',url:'https://store.epicgames.com/nl/p/unknown',endsAt:'2026-12-24 10:00:00'}]}));
 await store.put('discover/latest.json',JSON.stringify({checkedAt:time(now-40*3600000),items:[{title:'Stale',source:'https://www.gamerpower.com/giveaway/stale',deadline:time(now+3600000)}]}));
 await store.put('updates/'+DAY+'/1200.json',JSON.stringify({items:[{category:'Steam',title:'Wishlist update'}]}));
 const app=createNotifications(store,{clock:()=>now,transport:{config:()=>cfg,send:async()=>assert.fail('no optin')},scheduler:false});
 app.collect();app.collect();const notes=await(await store.get('smart/notifications')).json();assert.equal(notes.length,3);assert.equal(notes.filter(n=>n.type==='giveaway').length,1);assert.match(notes.find(n=>n.type==='digest').details,/Wishlist update/);assert.equal(notes.find(n=>n.id==='old').read,true);store.db.close();
});
test('test channel opt-in, rate limits, disable and changed credentials cancel pending messages',async()=>{
 const store=createStore(':memory:');let now=at,sent=0,config=structuredClone(cfg);const app=createNotifications(store,{clock:()=>now,transport:{config:()=>config,send:async()=>{sent++}},scheduler:false});
 assert.equal((await call(app,'/test',{channel:'hux'})).status,400);
 app.saveSettings(opts({channels:{...opts().channels,hux:true},digestEnabled:false,giveawayEnabled:false}));now++;
 assert.equal((await call(app,'/test',{channel:'hux'})).status,200);assert.equal((await call(app,'/test',{channel:'hux'})).status,400);
 config.hux.fingerprint='changed';await app.tick();assert.equal(sent,0);assert.equal(app.status().deliveryCounts.cancelled,1);assert.equal(app.status().channels.hux.active,false);
 app.saveSettings(opts({channels:{...opts().channels,hux:true},digestEnabled:false,giveawayEnabled:false}));now+=61000;assert.equal((await call(app,'/test',{channel:'hux'})).status,200);await app.tick();assert.equal(sent,1);store.db.close();
});
function sub(){const e=createECDH('prime256v1');e.generateKeys();return {endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{p256dh:e.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')},expirationTime:null}}
test('strict endpoint and push subscription storage, separate device opt-in and expired subscription removal',async()=>{
 const store=createStore(':memory:');let now=at;const a=sub(),transport={config:()=>cfg,send:async(c,e,s)=>{assert.equal(c,'push');assert.deepEqual(s,a);throw new DeliveryError('Push-abonnement verlopen',false)}};
 assert.deepEqual(cleanSubscription(a),a);
 for(const endpoint of ['https://localhost/a','https://fcm.googleapis.com.evil.example/a','https://fcm.googleapis.com:444/a','https://user@fcm.googleapis.com/a','http://fcm.googleapis.com/a'])assert.throws(()=>cleanSubscription({...a,endpoint}));
 const app=createNotifications(store,{clock:()=>now,transport,scheduler:false});assert.equal((await call(app,'/subscribe',{subscription:a,label:'Desktop'})).status,200);
 assert.equal(JSON.stringify(app.status()).includes(a.endpoint),false);
 app.saveSettings(opts({channels:{...opts().channels,push:true},digestEnabled:false,giveawayEnabled:false}));now++;
 assert.equal((await call(app,'/test',{channel:'push'})).status,200);await app.tick();assert.equal(app.status().subscriptions.length,0);assert.equal(app.status().deliveryCounts.failed,1);store.db.close();
});
test('Discord and Hux outbound contracts suppress mentions and keep secrets out of message body',async()=>{
 const env={DISCORD_WEBHOOK_URL:'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123',HUX_BOT_TOKEN:'secret-bot-token-123',HUX_CHANNEL_ID:'channel-123'};
 assert.ok(discordURL(env.DISCORD_WEBHOOK_URL));assert.equal(discordURL('https://discord.com.evil.test/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz123'),null);
 let calls=0;const t=createTransport(env,{origin:'https://gaming.example.test',fetcher:async(u,o)=>{calls++;assert.equal(o.redirect,'error');const b=JSON.parse(o.body);assert.ok(!b.content.includes('@everyone'));assert.ok(!b.content.includes(env.HUX_BOT_TOKEN));if(calls===1){assert.equal(u.hostname,'discord.com');assert.equal(u.searchParams.get('wait'),'true');assert.deepEqual(b.allowed_mentions.parse,[])}else{assert.equal(u.href,'https://app.huxapp.eu/api/v1/channels/channel-123/messages');assert.equal(o.headers.authorization,'Bot '+env.HUX_BOT_TOKEN)}return new Response(null,{status:204})}});
 await t.send('discord',{id:'1',title:'@everyone',details:'Details'});await t.send('hux',{id:'2',title:'@everyone',details:'Details'});assert.equal(calls,2);
});
test('SMTP requires TLS; Web Push generic preview by default; optional package payload options',async()=>{
 const e=createECDH('prime256v1');e.generateKeys();const env={SMTP_HOST:'smtp.example.test',SMTP_PORT:'587',SMTP_USER:'mailuser',SMTP_PASSWORD:'private-password',SMTP_FROM:'from@example.test',NOTIFY_EMAIL:'to@example.test',VAPID_SUBJECT:'mailto:from@example.test',VAPID_PUBLIC_KEY:e.getPublicKey().toString('base64url'),VAPID_PRIVATE_KEY:Buffer.concat([Buffer.alloc(32-e.getPrivateKey().length),e.getPrivateKey()]).toString('base64url')};
 let smtp=0,push=0;
 const t=createTransport(env,{modules:()=>true,load:async name=>name==='nodemailer'?{createTransport:o=>{assert.equal(o.requireTLS,true);assert.equal(o.tls.rejectUnauthorized,true);return{sendMail:async m=>{smtp++;assert.equal(m.to,env.NOTIFY_EMAIL);assert.ok(!m.text.includes(env.SMTP_PASSWORD));return {accepted:[m.to],rejected:[]}},close(){}}}}:{sendNotification:async(s,p,o)=>{push++;assert.equal(o.vapidDetails.publicKey,env.VAPID_PUBLIC_KEY);assert.ok(!p.includes('Private title'));assert.equal(o.TTL,3600)}}});
 assert.equal(transportConfig(env,{modules:()=>true}).push.configured,true);
 await t.send('email',{id:'1',title:'Private title',details:'Details'});await t.send('push',{id:'2',title:'Private title',details:'Details'},sub(),false);assert.equal(smtp,1);assert.equal(push,1);
});
test('actual optional Web Push package creates encrypted payload without network',async t=>{
 const req=createRequire(new URL('../notify/transport.mjs',import.meta.url));let path;try{path=req.resolve('web-push')}catch{t.skip('Optional packages not installed');return}
 const mod=await import(path),wp=mod.default||mod,keys=wp.generateVAPIDKeys();
 const details=wp.generateRequestDetails(sub(),'private test payload',{vapidDetails:{subject:'mailto:test@example.test',publicKey:keys.publicKey,privateKey:keys.privateKey},TTL:60});
 assert.ok(details.headers.Authorization||details.headers.authorization);assert.ok(Buffer.isBuffer(details.body));assert.equal(details.body.includes(Buffer.from('private test payload')),false);
});
