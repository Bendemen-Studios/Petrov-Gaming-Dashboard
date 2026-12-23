import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
export function createStore(path){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path); db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
 const read=db.prepare('SELECT v FROM kv WHERE k=?'),write=db.prepare('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v'),list=db.prepare('SELECT k FROM kv WHERE substr(k,1,length(?))=? AND k>? ORDER BY k LIMIT ?');
 return {db,async get(k){const r=read.get(k);return r?{json:async()=>JSON.parse(r.v)}:null;},async put(k,v){write.run(k,v);},async list({prefix='',startAfter='',limit=128}={}){return{objects:list.all(prefix,prefix,startAfter,limit).map(r=>({key:r.k}))}}};
}
