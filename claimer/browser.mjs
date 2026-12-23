// Original, conservative UI adapter. Only normal store pages; never use private
// checkout calls, session export, CAPTCHA solving, or payment entry.
import {safeOffer} from './core.mjs';
const pause=(page,ms=1200)=>page.waitForTimeout(ms);
const body=async p=>(await p.locator('body').innerText({timeout:15000})).slice(0,100000);
const blocked=t=>/captcha|verify (?:that )?you are human|security verification|two.factor authentication|steam guard|enter (?:the |your )?verification code|age verification|access denied|too many requests/i.test(t);
const action=(status,message)=>({status,message});
const exactZero=s=>/^(?:€\s*0(?:[.,]00)?|0(?:[.,]00)?\s*€|\$\s*0(?:[.,]00)?|0(?:[.,]00)?\s*(?:USD|EUR)|free)$/i.test(String(s).trim());
const visible=async l=>await l.count()===1&&await l.isVisible();
const owned=t=>/^(?:in (?:your )?library|already (?:in your library|owned)|you (?:already )?own this game|successfully added to your (?:account|library))[.!]?$/im.test(t);
const normalHost=(url,hosts)=>{try{return hosts.includes(new URL(url).hostname)}catch{return false}};
export {exactZero,blocked,owned};
export async function claimSteam(page,offer){
 const o=safeOffer(offer);if(o.platform!=='Steam')return action('manual','Verkeerd platform.');
 await page.goto(o.url+'?l=english',{waitUntil:'domcontentloaded',timeout:45000});await pause(page);
 const text=await body(page);
 if(!normalHost(page.url(),['store.steampowered.com'])||blocked(text))return action('manual','Login, validatie of winkelblokkade vereist.');
 const title=page.locator('.apphub_AppName');if(!(await visible(title))||(await title.innerText()).trim()!==o.title)return action('manual','Productnaam niet betrouwbaar bevestigd.');
 if(owned(text))return action('owned','Winkel toont al eigendom.');
 // A 100% discount and the exact Add to Account control must be inside
 // the same purchase box. No Play Game/free-weekend or cart actions.
 const boxes=page.locator('.game_area_purchase_game').filter({hasText:/-100%|−100%/});
 const boxCount=await boxes.count();if(boxCount!==1)return action('manual','Geen unieke 100%-korting voor een permanente licentie.');
 const box=boxes.first(), btn=box.getByText('Add to Account',{exact:true});
 const prices=box.locator('.discount_final_price');
 if(!(await visible(btn))||!(await visible(prices))||!exactZero(await prices.innerText()))return action('manual','Geen unieke gratis Add to Account-knop.');
 await btn.click({timeout:10000});
 await pause(page,2500);
 const after=await body(page);
 if(blocked(after))return action('manual','Verificatie vereist na claimpoging.');
 // Never infer success from a click, redirect or lack of errors.
 if(owned(after))return action('claimed','Winkel bevestigt eigendom.');
 await page.reload({waitUntil:'domcontentloaded',timeout:45000});await pause(page);
 return owned(await body(page))?action('claimed','Winkel bevestigt eigendom na verversen.'):action('manual','Claimstatus niet bevestigd; controleer je bibliotheek.');
}
export async function claimEpic(page,offer){
 const o=safeOffer(offer);if(o.platform!=='Epic')return action('manual','Verkeerd platform.');
 if(o.endsAt&&Date.parse(o.endsAt)<=Date.now())return action('manual','Actie is verlopen.');
 await page.goto(o.url,{waitUntil:'domcontentloaded',timeout:45000});await pause(page,2500);
 let text=await body(page);
 if(!normalHost(page.url(),['store.epicgames.com'])||blocked(text))return action('manual','Login, validatie of winkelblokkade vereist.');
 const title=page.getByRole('heading',{name:o.title,exact:true});if(!(await visible(title)))return action('manual','Productnaam niet betrouwbaar bevestigd.');
 if(owned(text))return action('owned','Winkel toont al eigendom.');
 // Store UI changes frequently. Accept only the explicit zero-cost add-to-library
 // route, or a zero-total checkout with a single matching product title.
 const buy=page.getByRole('button',{name:/^(Get|Add to Library)$/i});
 if(!(await visible(buy)))return action('manual','Geen unieke claimknop gevonden.');
 let scope=buy,free=false;for(let i=0;i<4;i++){scope=scope.locator('..');const prices=scope.getByText(/^(Free|€\s*0[.,]00|0[.,]00\s*€|\$0\.00)$/i);if(await prices.count()===1&&await prices.isVisible()){free=true;break}}
 if(!free)return action('manual','Geen gratis prijs naast de claimknop gevonden.');
 await buy.click({timeout:10000});await pause(page,3000);
 text=await body(page);
 if(blocked(text))return action('manual','Verificatie vereist.');
 if(owned(text))return action('claimed','Winkel bevestigt bibliotheek.');
 // Checkout may be in an iframe. Only known Epic frames are eligible.
 const frames=page.frames().filter(f=>normalHost(f.url(),['store.epicgames.com','www.epicgames.com','purchase.epicgames.com']));
 for(const frame of frames){
  const total=frame.getByText(/^(?:Order Total|Total)$/i),button=frame.getByRole('button',{name:/^(Place Order|Get|Add to Library)$/i});
  if(!(await visible(total))||!(await visible(button)))continue;
  const row=total.locator('..');const rowText=await row.innerText();const amount=rowText.replace(/Order Total|Total/ig,'').trim();
  const product=frame.getByText(o.title,{exact:true});
  if(!exactZero(amount)||!(await visible(product)))continue;
  const ftext=await frame.locator('body').innerText();if(blocked(ftext)||/payment method required|add payment method|credit card number/i.test(ftext))return action('manual','Verificatie of betaalmethode vereist.');
  await button.click({timeout:10000});await pause(page,3000);
  break;
 }
 // Confirm from the original product page, not a generic checkout success.
 await page.goto(o.url,{waitUntil:'domcontentloaded',timeout:45000});await pause(page,2000);
 return owned(await body(page))?action('claimed','Winkel bevestigt bibliotheek.'):action('manual','Claimstatus niet bevestigd; controleer je Epic-bibliotheek.');
}
