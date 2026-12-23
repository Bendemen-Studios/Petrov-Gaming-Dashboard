export function createAI(store,ollama,env=process.env,fetcher=fetch){
 const provider=env.AI_PROVIDER==='gemini'?'gemini':'ollama',model='gemini-3.1-flash-lite';
 const configured=!!env.GEMINI_API_KEY&&env.GEMINI_FREE_TIER_CONFIRMED==='1'&&env.GEMINI_SHARE_CONTEXT==='1';
 const cap=Math.min(100,Math.max(1,Number.parseInt(env.GEMINI_DAILY_LIMIT)||10));
 const db=store.db,get=db.prepare('SELECT v FROM kv WHERE k=?'),put=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
 const day=()=>new Date().toISOString().slice(0,10),key=()=> 'ai/gemini/quota/'+day();
 const used=()=>Number(JSON.parse(get.get(key())?.v||'0'));
 const status=()=>({provider,model:provider==='gemini'?model:env.OLLAMA_MODEL||'qwen2.5:7b',configured:provider==='ollama'||configured,limit:cap,used:provider==='gemini'?used():0,cloud:provider==='gemini'});
 let pending=0;
 async function call(messages,timeout=90000){
  if(provider==='ollama')return ollama(messages,timeout);
  if(!configured)throw Error('Gemini niet geactiveerd: API-key, free-tierbevestiging en toestemming voor contextdelen vereist.');
  if(used()>=cap)throw Error('Gemini daglimiet bereikt. Geen betaalde fallback.');
  if(pending>=1)throw Error('Gemini is bezig. Probeer later opnieuw.');
  // Persistent cap includes failed attempts. No retries, tools, grounding or paid fallback.
  put.run(key(),JSON.stringify(used()+1));pending++;
  try{
   const system=messages.filter(m=>m.role==='system').map(m=>m.content).join('\n').slice(0,8000);
   const contents=messages.filter(m=>m.role!=='system').map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:String(m.content).slice(0,30000)}]}));
   const r=await fetcher('https://generativelanguage.googleapis.com/v1beta/models/'+model+':generateContent',{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},body:JSON.stringify({systemInstruction:{parts:[{text:system}]},contents,generationConfig:{temperature:0.2,maxOutputTokens:800}}),redirect:'error',signal:AbortSignal.timeout(timeout)});
   if(r.status===429)throw Error('Gemini quota bereikt. Probeer later opnieuw.');
   if(!r.ok)throw Error('Gemini HTTP '+r.status);
   const j=await r.json(),answer=j.candidates?.[0]?.content?.parts?.filter(p=>!p.thought&&typeof p.text==='string').map(p=>p.text).join('');
   if(!answer?.trim())throw Error('Geen antwoord van Gemini.');return answer;
  }finally{pending--}
 }
 return {call,status};
}
