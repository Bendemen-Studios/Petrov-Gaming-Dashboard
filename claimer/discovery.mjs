const epicURL='https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=NL&allowCountries=NL';
const steamSearch='https://store.steampowered.com/search/?maxprice=free&specials=1&category1=998&cc=nl&l=english';
const opts=()=>({signal:AbortSignal.timeout(20000),headers:{accept:'application/json,text/html','user-agent':'PetrovGamingDashboard/1.2.1'}});
async function get(url,fetcher,format){const r=await fetcher(url,opts());if(!r.ok)throw Error('HTTP '+r.status);return format==='json'?r.json():r.text()}
export function parseEpic(data,now=Date.now()){
 const els=data?.data?.Catalog?.searchStore?.elements;if(!Array.isArray(els))throw Error('Epic-feed niet leesbaar.');
 const out=[];
 for(const x of els){
  const p=x.price?.totalPrice,active=x.promotions?.promotionalOffers?.flatMap(y=>y.promotionalOffers||[])?.find(y=>Date.parse(y.startDate)<=now&&Date.parse(y.endDate)>now&&y.discountSetting?.discountPercentage===0);
  const slug=x.catalogNs?.mappings?.find(m=>m.pageType==='productHome')?.pageSlug||x.offerMappings?.find(m=>m.pageType==='productHome')?.pageSlug||x.productSlug;
  const base=x.categories?.some(c=>c.path==='games'||c.path==='games/edition/base')&&!x.categories?.some(c=>/dlc|add.on|demo/i.test(c.path));
  if(!base||!active||!(p?.originalPrice>0)||p.discountPrice!==0||typeof slug!=='string'||!/^[-a-zA-Z0-9_/]+$/.test(slug)||typeof x.id!=='string'||!/^[-a-zA-Z0-9_]{1,160}$/.test(x.id)||(typeof x.title!=='string'||!x.title.trim()))continue;
  out.push({platform:'Epic',id:x.id,title:x.title.slice(0,220),url:'https://store.epicgames.com/en-US/p/'+slug.replace(/\/home$/,''),endsAt:new Date(active.endDate).toISOString(),...(p.currencyCode==='EUR'&&p.currencyInfo?.decimals===2&&Number.isSafeInteger(p.originalPrice)&&p.originalPrice>0?{reference:{currency:'EUR',minor:p.originalPrice,observedAt:new Date(now).toISOString()}}:{})});
 }
 return out;
}
export function steamCandidates(html){
 const ids=new Set();
 for(const m of html.matchAll(/<a\b[^>]*href=["']https:\/\/store\.steampowered\.com\/app\/(\d{1,10})\/[^"']*["'][^>]*>[\s\S]*?<\/a>/gi))if(/(?:-100%|−100%)/.test(m[0]))ids.add(m[1]);
 return [...ids].slice(0,40);
}
export function verifiedSteam(id,p,now=Date.now()){
 const d=p?.[id]?.data,price=d?.price_overview;
 if(!p?.[id]?.success||d?.type!=='game'||d.is_free!==false||!(price?.initial>0)||price.final!==0||price.discount_percent!==100||typeof d.name!=='string')return null;
 return {platform:'Steam',id,title:d.name.slice(0,220),url:'https://store.steampowered.com/app/'+id+'/',endsAt:null,...(price.currency==='EUR'&&Number.isSafeInteger(price.initial)&&price.initial>0?{reference:{currency:'EUR',minor:price.initial,observedAt:new Date(now).toISOString()}}:{})};
}
export async function discoverEpic(fetcher=fetch){return parseEpic(await get(epicURL,fetcher,'json'))}
export async function verifySteam(id,fetcher=fetch){return verifiedSteam(id,await get('https://store.steampowered.com/api/appdetails?appids='+id+'&cc=nl&l=english',fetcher,'json'))}
export async function discoverSteam(fetcher=fetch){
 const ids=steamCandidates(await get(steamSearch,fetcher,'text')),out=[];
 for(const id of ids){const o=await verifySteam(id,fetcher);if(o)out.push(o)}
 return out;
}
