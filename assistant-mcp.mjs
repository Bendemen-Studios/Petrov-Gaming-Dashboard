// Private stdio read-only entrypoint for OpenAI Secure MCP Tunnel. No HTTP listener.
import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {existsSync,readFileSync} from 'node:fs';
import {analyse,defaults} from './assistant.mjs';
import {amsterdamDay} from './logic.mjs';
const schema=(properties={})=>({type:'object',properties,additionalProperties:false});
const annotations={readOnlyHint:true,destructiveHint:false,openWorldHint:false};
export const tools=[
 {name:'gaming_summary',description:'Read the stored gaming overview: measured wishlist deals, hardware prices and upcoming releases. Not live prices.',inputSchema:schema(),annotations},
 {name:'find_game',description:'Search saved Steam wishlist by title, including recorded regional prices and trend. No account actions.',inputSchema:{...schema({query:{type:'string',minLength:1,maxLength:100}}),required:['query']},annotations},
 {name:'hardware_prices',description:'Read measured hardware offers and price trends, not live stock.',inputSchema:schema(),annotations},
 {name:'daily_gaming_briefings',description:'Read last seven saved local AI gaming briefings; generated text may be inaccurate.',inputSchema:schema(),annotations}
];
export function mcpHandler(read,catalog){
 const error=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
 const respond=(id,result)=>({jsonrpc:'2.0',id,result});
 return msg=>{
  if(!msg||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')return error(msg?.id??null,-32600,'Invalid request');
  if(msg.method.startsWith('notifications/'))return null;
  if(msg.id===undefined)return null;
  const id=msg.id;
  if(msg.method==='initialize')return respond(id,{protocolVersion:['2025-03-26','2025-06-18','2025-11-25','2026-07-28'].includes(msg.params?.protocolVersion)?msg.params.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'petrov-gaming-readonly',version:'1.4.0'}});
  if(msg.method==='ping')return respond(id,{});
  if(msg.method==='tools/list')return respond(id,{tools});
  if(msg.method!=='tools/call')return error(id,-32601,'Method not found');
  const name=msg.params?.name,args=msg.params?.arguments??{};
  if(!tools.some(x=>x.name===name)||!args||typeof args!=='object'||Array.isArray(args))return error(id,-32602,'Unknown tool or invalid arguments');
  try{
   const prefs={...defaults,...read('assistant/preferences',{})},a=analyse(read,catalog(),amsterdamDay(),prefs);
   let data;
   if(name==='gaming_summary')data={date:a.date,steamDate:a.steamDate,wishlistCount:a.wishlistCount,steam:a.steam.slice(0,12),hardware:a.hardware.slice(0,12),releases:a.releases,upgrade:a.upgrade,gamescom:a.gamescom,claimCount:a.claimCount};
   if(name==='find_game'){if(typeof args.query!=='string'||!args.query.trim()||args.query.length>100)return error(id,-32602,'Provide a game title');data={matches:a.steam.filter(x=>x.name.toLowerCase().includes(args.query.trim().toLowerCase())).slice(0,30)}}
   if(name==='hardware_prices')data={date:a.date,hardware:a.hardware.slice(0,100)};
   if(name==='daily_gaming_briefings')data={briefings:read('assistant/briefings',[]).slice(0,7).map(({date,text,error})=>({date,text,error}))};
   return respond(id,{content:[{type:'text',text:JSON.stringify(data)}]});
  }catch{return respond(id,{isError:true,content:[{type:'text',text:'Dashboardgegevens konden niet veilig worden gelezen.'}]})}
 };
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.env.ASSISTANT_MCP_ENABLED!=='1'){console.error('Read-only MCP is disabled. Set ASSISTANT_MCP_ENABLED=1 locally.');process.exit(1)}
 const root=dirname(fileURLToPath(import.meta.url)),db=new DatabaseSync(resolve(root,process.env.DATABASE_PATH||'data/dashboard.sqlite'),{readOnly:true});
 db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=5000');
 const get=db.prepare('SELECT v FROM kv WHERE k=?');
 const read=(k,f)=>{const r=get.get(k);return r?JSON.parse(r.v):f};
 const cp=resolve(root,process.env.CATALOG_PATH||'catalog.json');
 const catalog=()=>read('catalog/synced.json',existsSync(cp)?JSON.parse(readFileSync(cp,'utf8')):[]);
 const handler=mcpHandler(read,catalog),rl=createInterface({input:process.stdin,crlfDelay:Infinity});
 for await(const line of rl){if(line.length>65536){console.error('MCP request too large');continue}let result;try{result=handler(JSON.parse(line))}catch{result={jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}}if(result)process.stdout.write(JSON.stringify(result)+'\n')}
 db.close();
}
