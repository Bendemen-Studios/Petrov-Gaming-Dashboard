import fs from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createStore} from '../storage.mjs';
import {createClaimerStore} from './core.mjs';
import {discoverEpic,discoverSteam} from './discovery.mjs';
import {claimEpic,claimSteam} from './browser.mjs';
process.umask(0o077);
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const database=process.env.DATABASE_PATH||resolve(root,'data/dashboard.sqlite');
const profile=process.env.CLAIMER_PROFILE||resolve(root,'data/claimer-profile');
fs.mkdirSync(profile,{recursive:true,mode:0o700});
fs.chmodSync(profile,0o700);
const store=createStore(database),c=createClaimerStore(store);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let stopping=false,context=null;
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{stopping=true});
async function launch(headless=true){
 let chromium;
 try{({chromium}=await import('playwright'))}catch{throw Error('Playwright ontbreekt; installeer de optionele claimer-dependency.')}
 // Do not disable Chromium sandbox. Run under a dedicated non-root user.
 return chromium.launchPersistentContext(profile,{headless,chromiumSandbox:true,locale:'en-US',timezoneId:'Europe/Amsterdam',viewport:{width:1366,height:900},...(process.env.CLAIMER_CHROMIUM?{executablePath:process.env.CLAIMER_CHROMIUM}:{})});
}
async function login(){
 if(!process.env.DISPLAY&&!process.env.WAYLAND_DISPLAY)throw Error('Open eerst een beveiligde grafische VPS-sessie; zie README.');
 context=await launch(false);
 await (context.pages()[0]||await context.newPage()).goto('https://store.epicgames.com/en-US/');
 await (await context.newPage()).goto('https://store.steampowered.com/login/?l=english');
 console.log('Log zelf in bij beide winkels. Sluit de browser wanneer je klaar bent.');
 await new Promise(r=>context.on('close',r));
}
async function attempt(o){
 if(stopping)return;
 const settings=c.settings();
 if(!settings.enabled||!(o.platform==='Steam'?settings.steam&&settings.autoSteam:settings.epic&&settings.autoEpic))return;
 const old=c.state().items.find(x=>x.platform===o.platform&&x.id===o.id);
 if(!old||old.status!=='detected')return;
 if(o.endsAt&&Date.parse(o.endsAt)<=Date.now())return;
 // Persist before the first action. After crash/ambiguous response require a manual check.
 c.result(o,'attempting','Claimpoging gestart.');
 try{
  if(!context)context=await launch();
  const page=await context.newPage();
  try{
   const r=await (o.platform==='Epic'?claimEpic:claimSteam)(page,o);
   c.result(o,r.status,r.message);return r.status;
  }finally{await page.close().catch(()=>{})}
 }catch{
  c.result(o,'manual','Browser niet beschikbaar of claimstatus onzeker. Controleer login en bibliotheek voordat je opnieuw probeert.');return 'manual';
 }
}
async function cycle(settings,requestId){
 const errors=[],offers=[];
 for(const [name,on,fn] of [['Epic',settings.epic,discoverEpic],['Steam',settings.steam,discoverSteam]]){
  if(!on)continue;
  try{offers.push(...await fn())}catch{errors.push(name+': openbare bron niet betrouwbaar bereikbaar.')}
 }
 c.upsert(offers,errors);
 c.patch(s=>{s.handledRequest=requestId;s.lastHeartbeat=new Date().toISOString()});
 // If a former process stopped mid-claim, do not repeat until user checks.
 for(const item of c.state().items.filter(x=>x.status==='attempting'))c.result(item,'manual','Eerdere poging is onderbroken; controleer de bibliotheek.');
 let count=0;const stoppedPlatforms=new Set();
 try{for(const o of offers){
  if(stopping||count>=10)break;
  if(stoppedPlatforms.has(o.platform))continue;
  const isAuto=o.platform==='Steam'?settings.autoSteam:settings.autoEpic;
  if(!settings.enabled||!isAuto)continue;
  const item=c.state().items.find(x=>x.platform===o.platform&&x.id===o.id);
  if(item?.status!=='detected')continue;
  const status=await attempt(o);if(status==='manual')stoppedPlatforms.add(o.platform);count++;await sleep(10000);
 }}finally{if(context){await context.close().catch(()=>{});context=null}}
}
try{
 if(process.argv.includes('--login'))await login();
 else{
  while(!stopping){
   const settings=c.settings(),s=c.state(),now=Date.now();
   c.patch(x=>{x.lastHeartbeat=new Date().toISOString()});
   const requested=s.requestId&&s.requestId!==s.handledRequest;
   // Manual refresh is rate-limited to one successful scan per five minutes.
   const since=s.lastCheck?now-Date.parse(s.lastCheck):Infinity;
   if((requested&&since>=300000)||(settings.enabled&&since>=settings.intervalHours*3600000)){
    try{await cycle(settings,s.requestId)}catch{c.patch(x=>{x.errors=['Claimcontrole afgebroken; probeer later opnieuw.'];x.lastCheck=new Date().toISOString();x.handledRequest=s.requestId})}
   }
   for(let i=0;i<30&&!stopping;i++)await sleep(1000);
  }
 }
}finally{if(context)await context.close().catch(()=>{});store.db.close()}
