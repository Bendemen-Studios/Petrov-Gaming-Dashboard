import {createHash,createECDH} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const exists=name=>{try{require.resolve(name);return true}catch{return false}};
export const digest=s=>createHash('sha256').update(s).digest('hex');
const mail=x=>typeof x==='string'&&/^[^\s@<>,;\r\n]+@[^\s@<>,;\r\n]+\.[^\s@<>,;\r\n]+$/.test(x);
export function discordURL(x){try{const u=new URL(x);return u.origin==='https://discord.com'&&/^\/api(?:\/v\d+)?\/webhooks\/\d{10,25}\/[A-Za-z0-9._-]{20,300}$/.test(u.pathname)&&!u.search&&!u.hash&&!u.username&&!u.password?u:null}catch{return null}}
const token=x=>typeof x==='string'&&x.length>=16&&x.length<=1000&&!/[\s\r\n]/.test(x);
function validVapid(e){try{const key=createECDH('prime256v1');if(!/^[A-Za-z0-9_-]+$/.test(e.VAPID_PRIVATE_KEY||'')||!/^[A-Za-z0-9_-]+$/.test(e.VAPID_PUBLIC_KEY||''))return false;key.setPrivateKey(Buffer.from(e.VAPID_PRIVATE_KEY,'base64url'));return key.getPublicKey().toString('base64url')===e.VAPID_PUBLIC_KEY&&mail((e.VAPID_SUBJECT||'').replace(/^mailto:/,''))&&e.VAPID_SUBJECT.startsWith('mailto:')}catch{return false}}
export function cleanSubscription(x){
 if(!x||typeof x.endpoint!=='string'||x.endpoint.length>2200||!x.keys)throw Error('Ongeldige pushaanmelding.');
 const u=new URL(x.endpoint),h=u.hostname;
 const ok=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','wns.windows.com'].includes(h)||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com')||h.endsWith('.wns.windows.com');
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!ok||u.pathname==='/')throw Error('Niet-ondersteunde pushdienst.');
 const b64=(s,n)=>typeof s==='string'&&/^[A-Za-z0-9_-]+$/.test(s)&&Buffer.from(s,'base64url').length===n&&Buffer.from(s,'base64url').toString('base64url')===s;
 if(!b64(x.keys.p256dh,65)||Buffer.from(x.keys.p256dh,'base64url')[0]!==4||!b64(x.keys.auth,16))throw Error('Ongeldige pushsleutel.');
 try{const e=createECDH('prime256v1');e.generateKeys();e.computeSecret(Buffer.from(x.keys.p256dh,'base64url'))}catch{throw Error('Ongeldige pushsleutel.')}
 if(x.expirationTime!=null&&(!Number.isFinite(x.expirationTime)||x.expirationTime<=Date.now()))throw Error('Pushaanmelding verlopen.');
 return {endpoint:x.endpoint,keys:{p256dh:x.keys.p256dh,auth:x.keys.auth},expirationTime:x.expirationTime??null};
}
export function transportConfig(env=process.env,{modules=exists}={}){
 const smtp=!!env.SMTP_HOST&&/^\d+$/.test(env.SMTP_PORT||'587')&&[465,587,2525].includes(Number(env.SMTP_PORT||587))&&mail(env.SMTP_FROM)&&mail(env.NOTIFY_EMAIL)&&!!env.SMTP_USER&&!!env.SMTP_PASSWORD;
 const discord=discordURL(env.DISCORD_WEBHOOK_URL),hux=token(env.HUX_BOT_TOKEN)&&/^[A-Za-z0-9_-]{1,120}$/.test(env.HUX_CHANNEL_ID||''),push=validVapid(env);
 return {email:{configured:smtp&&modules('nodemailer'),fingerprint:smtp?digest([env.SMTP_HOST,env.SMTP_PORT||587,env.SMTP_FROM,env.NOTIFY_EMAIL,env.SMTP_USER].join('|')):null,dependency:smtp&&!modules('nodemailer')?'nodemailer':null},discord:{configured:!!discord,fingerprint:discord?digest(discord.href):null},hux:{configured:!!hux,fingerprint:hux?digest(env.HUX_CHANNEL_ID+'|'+env.HUX_BOT_TOKEN):null},push:{configured:push&&modules('web-push'),fingerprint:push?digest(env.VAPID_PUBLIC_KEY):null,dependency:push&&!modules('web-push')?'web-push':null,publicKey:push?env.VAPID_PUBLIC_KEY:null}};
}
const safe=x=>String(x??'').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').trim();
const mentions=x=>x.replace(/@/g,'@\u200b');
export class DeliveryError extends Error{constructor(code,retry=true,retryAfter=0){super(code);this.code=code;this.retry=retry;this.retryAfter=retryAfter}}
function httpFailure(r,channel){const code=r.status;if(channel==='push'&&[404,410].includes(code))return new DeliveryError('Push-abonnement verlopen',false);const after=r.headers?.get?.('retry-after'),ms=after&&/^\d+(?:\.\d+)?$/.test(after)?Number(after)*1000:Math.max(0,Date.parse(after)-Date.now()||0);return new DeliveryError('HTTP '+code,code===429||code>=500,Math.min(86400000,ms))}
export function createTransport(env=process.env,{fetcher=fetch,load=name=>import(name),modules=exists,origin='http://127.0.0.1:2088'}={}){
 const config=()=>transportConfig(env,{modules});
 async function send(channel,event,sub,preview=false){
  if(!config()[channel]?.configured)throw new DeliveryError('Kanaal niet geconfigureerd',false);
  const title=safe(event.title).replace(/\s+/g,' ').slice(0,180),details=safe(event.details).slice(0,1400),link=origin+'/#notifications',message='Petrov Gaming — '+title+'\n'+details+'\n'+link;
  try{
   if(channel==='email'){
    const mod=await load('nodemailer'),nm=mod.default||mod,port=Number(env.SMTP_PORT||587),t=nm.createTransport({host:env.SMTP_HOST,port,secure:port===465,requireTLS:port!==465,auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD},connectionTimeout:15000,greetingTimeout:15000,socketTimeout:20000,tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},disableFileAccess:true,disableUrlAccess:true});
    try{const result=await t.sendMail({from:env.SMTP_FROM,to:env.NOTIFY_EMAIL,subject:'Petrov Gaming — '+title,text:message,messageId:'<'+digest(event.id+'|email')+'@petrov-gaming.local>'});if(!result.accepted?.length||result.rejected?.length)throw new DeliveryError('SMTP-ontvanger geweigerd',false)}finally{t.close?.()}return;
   }
   if(channel==='push'){
    const p=await load('web-push'),webpush=p.default||p;
    const payload={title:preview?title:'Petrov Gaming',body:preview?details.slice(0,220):'Je hebt een nieuwe melding. Open je dashboard.',tag:digest(event.id).slice(0,32)};
    try{await webpush.sendNotification(cleanSubscription(sub),JSON.stringify(payload),{vapidDetails:{subject:env.VAPID_SUBJECT,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY},TTL:Math.max(0,Math.min(3600,event.expiresAt?Math.floor((Date.parse(event.expiresAt)-Date.now())/1000):3600)),urgency:'normal',timeout:15000})}catch(e){if(e.statusCode)throw httpFailure({status:e.statusCode,headers:{get:k=>e.headers?.[k]}},'push');throw e}return;
   }
   const url=channel==='discord'?discordURL(env.DISCORD_WEBHOOK_URL):new URL('https://app.huxapp.eu/api/v1/channels/'+encodeURIComponent(env.HUX_CHANNEL_ID)+'/messages');
   if(channel==='discord')url.searchParams.set('wait','true');
   const r=await fetcher(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'content-type':'application/json',...(channel==='hux'?{authorization:'Bot '+env.HUX_BOT_TOKEN}:{})},body:JSON.stringify({content:mentions(message).slice(0,1900),...(channel==='discord'?{allowed_mentions:{parse:[],users:[],roles:[]}}:{})})});
   if(!r.ok)throw httpFailure(r,channel);
  }catch(e){if(e instanceof DeliveryError)throw e;const code=Number(e?.responseCode);if(code>=500&&code<600)throw new DeliveryError('SMTP '+code,false);if(code>=400&&code<500)throw new DeliveryError('SMTP '+code,true);throw new DeliveryError('Verbinding of transport mislukt',true)}
 }
 return {config,send};
}
