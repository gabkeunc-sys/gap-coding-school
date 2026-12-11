import {createCipheriv,createDecipheriv,createHash,hkdfSync,randomBytes} from 'node:crypto';

function secret(purpose){
 const master=process.env.GAP_MIGRATION_ARCHIVE_KEY;
 if(!/^[a-f0-9]{64}$/.test(master||''))throw Error('Missing production key');
 return Buffer.from(hkdfSync('sha256',Buffer.from(master,'hex'),Buffer.from('gap-coding-school'),Buffer.from(purpose),32));
}
export function seal(data,context,purpose){
 const nonce=randomBytes(12), cipher=createCipheriv('aes-256-gcm',secret(purpose),nonce);
 cipher.setAAD(Buffer.from(context));
 const body=Buffer.concat([cipher.update(data),cipher.final()]);
 return Buffer.concat([nonce,body,cipher.getAuthTag()]).toString('base64');
}
export function unseal(text,context,purpose){
 const bytes=Buffer.from(text,'base64');
 const cipher=createDecipheriv('aes-256-gcm',secret(purpose),bytes.subarray(0,12));
 cipher.setAAD(Buffer.from(context));cipher.setAuthTag(bytes.subarray(-16));
 return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]);
}
const order=['auth.users','auth.identities','public.school_members','public.school_admins','public.python_lessons','public.python_drafts','public.python_submissions','public.school_exams','school_private.exam_keys','public.school_exam_attempts','public.exam_rounds','public.lecture_chapters','public.course_preferences','public.achievement_events','public.school_logins','school_private.tutor_usage'];
export async function restore(db,envelope){
 const {snapshot,files}=JSON.parse(unseal(envelope,'netlify-production','migration'));
 await db.query('SELECT pg_advisory_xact_lock(20261211)');
 if((await db.query("SELECT 1 FROM school_private.transfers LIMIT 1")).rows.length)throw Error('Already restored');
 if((await db.query('select id from auth.users limit 1')).rows.length)throw Error('Destination is in use');
 const report={};
 for(const name of order){
  const rows=snapshot[name];
  if(!Array.isArray(rows))throw Error('Missing source collection');
  if(name==='public.python_lessons')await db.query('DELETE FROM public.python_lessons');
  if(name==='public.exam_rounds')await db.query('DELETE FROM public.exam_rounds');
  if(name==='public.school_members')await db.query('DELETE FROM public.school_members');
  const [schema,table]=name.split('.');
  const meta=await db.query('select column_name from information_schema.columns where table_schema=$1 and table_name=$2 and is_generated=\'NEVER\' order by ordinal_position',[schema,table]);
  if(rows.length){
   const columns=meta.rows.map(x=>x.column_name).filter(c=>Object.hasOwn(rows[0],c)).map(c=>'"'+c+'"').join(',');
   await db.query('INSERT INTO '+name+' ('+columns+') OVERRIDING SYSTEM VALUE SELECT '+columns+' FROM jsonb_populate_recordset(NULL::'+name+',$1::jsonb)',[JSON.stringify(rows)]);
  }
  const count=Number((await db.query('SELECT count(*) AS n FROM '+name)).rows[0].n);
  if(count!==rows.length)throw Error('Count mismatch '+name);
  report[name]=count;
 }
 for(const name of ['public.school_logins','public.achievement_events','public.school_exams']){
  await db.query("SELECT setval(pg_get_serial_sequence($1,'id'),coalesce(max(id),1),count(*)>0) FROM "+name,[name]);
 }
 for(const a of snapshot['school_private.api_settings']){
  const sec=snapshot.account_secrets.find(s=>s.id===a.secret_id);
  if(a.secret_id&&!sec)throw Error('Missing saved credential');
  const protectedValue=sec?seal(sec.settings,a.owner_id,'account-key'):null;
  await db.query('insert into school_private.account_keys values($1,$2)',[a.owner_id,protectedValue]);
  if(sec&&unseal(protectedValue,a.owner_id,'account-key').toString()!==sec.settings)throw Error('Key verification failed');
 }
 for(const f of snapshot['storage.objects']){
  const bytes=Buffer.from(files[f.bucket_id+'/'+f.name]||'','base64');
  if(!bytes.length||!f.name.endsWith(createHash('sha256').update(bytes).digest('hex')+'.webp'))throw Error('File verification failed');
  await db.query('insert into storage.objects(id,bucket_id,name,owner_id,metadata,body) values($1,$2,$3,$4,$5,$6)',[f.id,f.bucket_id,f.name,f.owner_id,JSON.stringify(f.metadata),bytes]);
 }
 report.files=snapshot['storage.objects'].length;report.keys=snapshot.account_secrets.length;
 await db.query("insert into school_private.transfers values('initial',now(),$1)",[JSON.stringify(report)]);
 return report;
}
