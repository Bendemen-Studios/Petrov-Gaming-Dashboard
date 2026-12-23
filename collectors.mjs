const ua='PetrovGamingDashboard/1.0 (+personal price tracker)';
export const stamp=(date)=>new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'medium',timeStyle:'short'}).format(new Date(date));
const item=(category,title,details,url)=>({category,title:String(title).slice(0,140),details:String(details).slice(0,650),url});
export async function fetchText(url,{fetcher=fetch,ms=18000}={}){
 const r=await fetcher(url,{headers:{'user-agent':ua,accept:'application/json,application/rss+xml,application/xml,text/html'},signal:AbortSignal.timeout(ms),redirect:'follow'});
 if(!r.ok)throw Error('HTTP '+r.status); return await r.text();
}
export async function epicGames(fetcher=fetch,now=Date.now()){
 const u='https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=nl-NL&country=NL&allowCountries=NL';
 const payload=JSON.parse(await fetchText(u,{fetcher})), els=payload?.data?.Catalog?.searchStore?.elements;
 if(!Array.isArray(els))throw Error('Epic response ontbreekt');
 const items=[];
 for(const x of els){
  const active=x.promotions?.promotionalOffers?.flatMap(p=>p.promotionalOffers||[])?.find(p=>p.discountSetting?.discountPercentage===0&&Date.parse(p.startDate)<=now&&Date.parse(p.endDate)>now);
  const t=x.price?.totalPrice, base=x.categories?.some(c=>c.path==='games'||c.path==='games/edition/base')&& !x.categories?.some(c=>/add.on|dlc/i.test(c.path));
  const slug=x.catalogNs?.mappings?.find(m=>m.pageType==='productHome')?.pageSlug||x.offerMappings?.find(m=>m.pageType==='productHome')?.pageSlug||x.productSlug;
  if(!active||!base||!(t?.originalPrice>0||x.categories?.some(c=>c.path==='freegames/vaulted'))||t?.discountPrice!==0||typeof slug!=='string'||!/^[-a-zA-Z0-9_/]+$/.test(slug))continue;
  const url='https://store.epicgames.com/nl/p/'+slug.replace(/\/home$/,'');
  items.push({...item('Gratis games',x.title,'Epic PC: volledige basisgame, €0 (tijdelijke 100%-korting), tot '+stamp(active.endDate)+' Nederlandse tijd. Controleer €0 bij claimen.',url),endsAt:typeof active.endDate==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(active.endDate)?new Date(active.endDate).toISOString():null});
 }
 return items;
}
// Store pages may omit structured data. Never invent or substitute a variant.
export function productsFromHTML(html){
 const out=[];const walk=x=>{if(Array.isArray(x))return x.forEach(walk);if(!x||typeof x!=='object')return;
 if([x['@type']].flat().includes('Product')||(x.mpn&&x.offers))out.push(x);
 if(x['@graph'])walk(x['@graph']);};
 for(const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){try{walk(JSON.parse(m[1].trim()))}catch{}}
 return out;
}
const normalize=x=>String(x??'').trim().toUpperCase();
export function parseOffer(html,product,source,date){
 const rows=productsFromHTML(html).filter(p=>normalize(p.mpn)===normalize(product.mpn));
 if(rows.length!==1)return null;
 const data=rows[0]; const raw=Array.isArray(data.offers)?data.offers:[data.offers];const found=raw.filter(o=>o&&o.priceCurrency==='EUR'&&o.price!==''&&Number.isFinite(Number(o.price))&&Number(o.price)>0&&Number(o.price)<=25000);
 if(found.length!==1)return null;
 const o=found[0],stock=/InStock$/i.test(o.availability)?'Op voorraad':/BackOrder|PreOrder|PreSale/i.test(o.availability)?'Bestelbaar':/OutOfStock|SoldOut|Discontinued/i.test(o.availability)?'Uitverkocht':'Onbekend';
 // Shipping intentionally omitted unless exact destination is checked; structured rates may be conditional.
 return {date,sku:product.sku,shop:source.shop,price:Number(o.price),stock:source.shop.toLowerCase()==='redable'?'Onbekend':stock,url:source.url};
}
export async function collectPrices(catalog,date,fetcher=fetch){
 const offers=[],failures=[];
 const tasks=catalog.flatMap(product=>product.sources.map(src=>({product,src})));
 for(let i=0;i<tasks.length;i+=4)await Promise.all(tasks.slice(i,i+4).map(async({product,src})=>{
   try{const o=parseOffer(await fetchText(src.url,{fetcher}),product,src,date);if(!o)throw Error('Exacte MPN of EUR-prijs ontbreekt');offers.push(o)}
   catch(e){failures.push(product.sku+' '+src.shop+': '+e.message)}
 }));
 return{offers,failures};
}
function clean(s){return String(s||'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim()}
export function readRSS(xml,category,now=Date.now()){
 const get=(s,t)=>s.match(new RegExp('<'+t+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+t+'>','i'))?.[1]||'';
 const out=[];
 for(const m of xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)){
  const s=m[2],title=clean(get(s,'title')),pub=get(s,'pubDate')||get(s,'published')||get(s,'updated'),date=Date.parse(clean(pub));
  const href=clean(get(s,'link'))||s.match(/<link\b[^>]*href=["']([^"']+)["']/i)?.[1];
  if(!title||!href?.startsWith('https://')||!Number.isFinite(date)||date>now+86400000||now-date>3*86400000)continue;
  out.push(item(category,title,'Bronpublicatie '+stamp(date)+'. '+clean(get(s,'description')||get(s,'summary')||get(s,'content')).slice(0,450),href));
 }
 return out.slice(0,3);
}
export const rssSources=[
 {category:'Releases',url:'https://store.steampowered.com/feeds/news.xml'},
 {category:'Releases',url:'https://blog.scssoft.com/feeds/posts/default?alt=rss'},
 {category:'Hardware',url:'https://www.techpowerup.com/rss/news'},
 {category:'Ramageddon',url:'https://www.trendforce.com/rss'}
];
export async function collectRSS(fetcher=fetch){
 const items=[],errors=[];
 await Promise.all(rssSources.map(async s=>{try{const xml=await fetchText(s.url,{fetcher});if(!/<(rss|feed)\b/i.test(xml))throw Error('Geen feed');items.push(...readRSS(xml,s.category))}catch(e){errors.push(s.category+': '+e.message)}}));return{items,errors};
}
export async function gamescomCheck(fetcher=fetch){
 const url='https://gamescomwear.com/en/X-MAS-BOX/';const h=await fetchText(url,{fetcher});
 if(!/X-MAS BOX/i.test(h))throw Error('Gamescom-pagina niet leesbaar');
 const single=/SINGLE DAY TICKETS/i.test(h)&&/75[.,]00/.test(h), all=/ALL 4.DAYS/i.test(h)&&/195[.,]00/.test(h);
 return item('Gamescom','Officiële Gamescom-voucherpagina gecontroleerd',single&&all?'De pagina bevat een voucherbundel (€75 enkele dag, €195 vier dagen). Geen bevestiging van beschikbare configuraties. Reguliere ticket- en live hotelprijzen moeten apart worden gecontroleerd.':'De winkelpagina is bereikbaar; actuele prijzen of voorraad niet betrouwbaar uitgelezen.',url);
}
export function parseWishlist(html){
 if(!/<title>\s*Megekko\.nl\s*-\s*Jouw verlanglijst\s*<\/title>/i.test(html))throw Error('Geen verifieerbare Megekko-verlanglijst');
 const map=new Map();
 for(const m of html.matchAll(/href=["'](\/product\/\d+\/(\d+)\/[^"']+)["']/gi)){map.set(m[2],new URL(m[1].replace(/&amp;/g,'&'),'https://www.megekko.nl').href)}
 if(!map.size)throw Error('Geen producten betrouwbaar uitgelezen; vorige lijst blijft bewaard');
 return [...map].map(([sku,url])=>({sku,url}));
}
export async function syncWishlists(current,links,fetcher=fetch){
 let catalog=[...current];const states=[];
 for(const [list,url] of Object.entries(links)){
  if(!url)continue;
  try{
   const u=new URL(url);if(u.origin!=='https://www.megekko.nl'||!u.pathname.startsWith('/account/verlanglijst/'+list+'/'))throw Error('Ongeldige privé-deellink');
   const entries=parseWishlist(await fetchText(u.href,{fetcher}));
   const next=[];
   for(const e of entries){
    const old=catalog.find(p=>p.sku===e.sku);
    if(old){next.push({...old,list});continue}
    const data=productsFromHTML(await fetchText(e.url,{fetcher})).filter(p=>p.mpn&&p.name&&p.offers);
    if(data.length!==1)throw Error('Nieuw artikel '+e.sku+': geen unieke fabrikantcode gevonden');
    const p=data[0]; const product={sku:e.sku,mpn:String(p.mpn),list,category:'Megekko',name:String(p.name).slice(0,200),reference:null,sources:[{shop:'Megekko',url:e.url}]};
    const offers=Array.isArray(p.offers)?p.offers:[p.offers];const price=offers.find(o=>o?.priceCurrency==='EUR'&&Number(o.price)>0);
    if(price)product.reference=Number(price.price);next.push(product)
   }
   catalog=catalog.filter(p=>p.list!==list).concat(next);states.push({list,count:next.length,ok:true})
  }catch(e){states.push({list,ok:false,error:'Deellijst niet betrouwbaar gelezen; vorige onderdelen behouden.'})}
 }
 return{catalog,states};
}
export async function discoverGiveaways(fetcher=fetch){
 const url='https://www.gamerpower.com/api/giveaways?platform=pc&type=game&sort-by=date';
 const rows=JSON.parse(await fetchText(url,{fetcher}));
 if(!Array.isArray(rows))throw Error('Geen leesbare GamerPower-feed');
 return rows.filter(x=>x.type==='Game'&&x.status==='Active'&&typeof x.title==='string'&&typeof x.gamerpower_url==='string'&&x.gamerpower_url.startsWith('https://www.gamerpower.com/')).slice(0,20).map(x=>({title:x.title.slice(0,160),platforms:String(x.platforms||'').slice(0,160),source:x.gamerpower_url,deadline:x.end_date==='N/A'?null:String(x.end_date||'').slice(0,40)}));
}
