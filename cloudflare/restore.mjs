import {requireValue} from './database.mjs';
import {sha,open,seal,from64} from './crypto.mjs';

const digest='b949ec23d537409a4e7a5131a897a57dff67dc67b76e0c3ac2a1324c992ad769';
export async function restore(db,env,request){
 const {payload}=await request.json();
 requireValue(typeof payload==='string'&&await sha(payload)===digest,'허용되지 않은 요청입니다.',403);
 const previous=db.get('migration','production');
 if(previous)return previous.counts;
 const {rows,files}=await open(env,payload,'cloudflare-production','migration');
 const counts={},images=[],credentials=[];
 for(const meta of rows['storage.objects']){
  const path=meta.bucket_id+'/'+meta.name,bytes=from64(files[path]);
  requireValue(await sha(bytes)===meta.name.split('/').pop().split('.')[0]);
  images.push([path,bytes]);
 }
 for(const row of rows['school_private.api_settings']){
  const raw=rows.account_secrets.find(secret=>secret.id===row.secret_id);
  requireValue(!row.secret_id||raw);
  const value=raw?JSON.parse(raw.settings):null;
  const ciphertext=value?await seal(env,value,row.owner_id):null;
  requireValue(!value||JSON.stringify(value)===JSON.stringify(await open(env,ciphertext,row.owner_id)));
  credentials.push({owner_id:row.owner_id,ciphertext});
 }
 return db.transact(()=>{
  if(db.get('migration','production'))return db.get('migration','production').counts;
  for(const [name,items] of Object.entries(rows)){
   if(['account_secrets','school_private.api_settings'].includes(name))continue;
   const collection=name.replace(/^(public|school_private)\./,'');
   for(const row of items)db.put(collection,row);
   counts[name]=db.rows(collection).length;requireValue(counts[name]===items.length);
  }
  for(const [path,bytes] of images){db.file(path,bytes);requireValue(db.readFile(path).size===bytes.length)}
  for(const row of credentials)db.put('account_keys',row);
  counts.files=images.length;counts.account_keys=credentials.length;
  db.put('migration',{id:'production',digest,counts});return counts;
 });
}
