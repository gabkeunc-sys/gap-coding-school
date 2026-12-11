import {getDatabase} from '@netlify/database';
import bcrypt from 'bcryptjs';
import {createHash,randomBytes} from 'node:crypto';
import {seal,unseal,restore} from '../../server/transfer.mjs';
import {rpc,tableQuery} from '../../server/queries.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(message,status=400,code)=>json({message,code},status);
const cookie=(token,age)=>'__Host-gap_session='+token+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+age;
let pool;
async function createUser(db,email,password,meta){
 if(!/^[a-z0-9_]{3,32}@accounts\.gapcoding\.invalid$/.test(email)||email.startsWith('admin@')||typeof password!=='string'||password.length<8||Buffer.byteLength(password)>72)throw Error('invalid account');
 return (await db.query('insert into auth.users(email,encrypted_password,raw_user_meta_data) values($1,$2,$3) returning id,email',[email,await bcrypt.hash(password,11),JSON.stringify({full_name:String(meta?.full_name||email.split('@')[0]).slice(0,100),member_kind:meta?.member_kind==='professor'?'professor':'student'})])).rows[0];
}
async function sessionResponse(db,user){
 const token=randomBytes(32).toString('hex'),age=7*86400;
 await db.query("insert into auth.sessions(id,user_id,expires_at) values($1,$2,now()+interval '7 days')",[sha(token),user.id]);
 await db.query('update auth.users set last_sign_in_at=now() where id=$1',[user.id]);
 return json({data:{user,session:{user}}},200,{'Set-Cookie':cookie(token,age)});
}
async function keySettings(db,id,args){
 const {operation='read',settings}=args;
 if(['save','import'].includes(operation)){
  if(!settings||!['chat','messages','gemini'].includes(settings.format)||!settings.key||!settings.model||!/^https:\/\//.test(settings.endpoint)||JSON.stringify(settings).length>16384)throw Error('invalid settings');
  const value=seal(JSON.stringify(settings),id,'account-key');
  const change=operation==='save'?'do update set ciphertext=excluded.ciphertext':'do nothing';
  await db.query('insert into school_private.account_keys values($1,$2) on conflict(owner_id) '+change,[id,value]);
 }else if(operation==='delete')await db.query('insert into school_private.account_keys values($1,null) on conflict(owner_id) do update set ciphertext=null',[id]);
 else if(operation!=='read')throw Error('invalid operation');
 const r=(await db.query('select ciphertext from school_private.account_keys where owner_id=$1',[id])).rows[0];
 return r?.ciphertext?JSON.parse(unseal(r.ciphertext,id,'account-key')):null;
}
async function admin(db,b){
 switch(b.action){
 case 'list':return (await db.query("select id,split_part(email,'@',1) username from auth.users order by created_at limit 50 offset $1",[(Math.max(1,Number(b.page)||1)-1)*50])).rows;
 case 'add':await createUser(db,String(b.username).toLowerCase()+'@accounts.gapcoding.invalid',b.password,{});break;
 case 'edit':await db.query('update public.school_members set display_name=$1,course=$2 where user_id=$3',[String(b.name).trim().slice(0,100),String(b.course).trim().slice(0,200),b.id]);break;
 case 'password':
  if(typeof b.password!=='string'||b.password.length<8||Buffer.byteLength(b.password)>72)throw Error('invalid password');
  await db.query('update auth.users set encrypted_password=$1 where id=$2',[await bcrypt.hash(b.password,11),b.id]);
  await db.query('delete from auth.sessions where user_id=$1',[b.id]);break;
 case 'delete':
  if((await db.query('select 1 from public.school_admins where user_id=$1',[b.id])).rowCount)throw Error('protected');
  await db.query('delete from auth.users where id=$1',[b.id]);break;
 default:throw Error('unknown');
 }
 return {ok:true};
}
async function scoped(db,id){
 await db.query("select set_config('gap.user_id',$1,true)",[id]);
 await db.query('SET LOCAL ROLE gap_authenticated');
}
async function fileResponse(db,req,url,user){
 const path=url.searchParams.get('path'),bucket=url.searchParams.get('bucket');
 if(!['lecture-images','exam-images'].includes(bucket)||!path||path.length>250)return fail('잘못된 파일 경로입니다.');
 await scoped(db,user.id);
 if(req.method==='GET'){
  const row=(await db.query('select body,metadata from storage.objects where bucket_id=$1 and name=$2',[bucket,path])).rows[0];
  if(!row)return fail('파일을 찾을 수 없습니다.',404);
  return new Response(row.body,{headers:{'Content-Type':row.metadata.mimetype||'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 const mime=req.headers.get('content-type'),bytes=Buffer.from(await req.arrayBuffer());
 const ext={'image/webp':'webp','image/png':'png','image/jpeg':'jpg'}[mime];
 if(!ext||bytes.length>5242880||path!==user.id+'/'+sha(bytes)+'.'+ext)return fail('파일 형식을 확인하세요.');
 await db.query('insert into storage.objects(bucket_id,name,owner_id,metadata,body) values($1,$2,$3,$4,$5)',[bucket,path,user.id,JSON.stringify({mimetype:mime,size:bytes.length}),bytes]);
 return json({data:{path}});
}
export async function dispatch(db,req,context){
 const url=new URL(req.url),origin=req.headers.get('origin');
 if(!['GET','PUT','POST'].includes(req.method))return fail('허용되지 않은 요청입니다.',405);
 if(req.method!=='GET'&&origin&&origin!==url.origin)return fail('허용되지 않은 출처입니다.',403);
 if(req.method==='POST'&&!req.headers.get('content-type')?.startsWith('application/json'))return fail('JSON 요청이 필요합니다.',415);
 const b=req.method==='POST'?await req.json():{},token=(req.headers.get('cookie')||'').match(/(?:^|;\s*)__Host-gap_session=([0-9a-f]{64})(?:;|$)/)?.[1];
 if(b.op==='restore'){
  if(url.hostname!=='gap-coding-school.netlify.app'||typeof b.envelope!=='string'||b.envelope.length>3000000)return fail('허용되지 않은 요청입니다.',403);
  return json({data:await restore(db,b.envelope)});
 }
 if(['login','signup'].includes(b.op)){
  if(!(await db.query('select 1 from school_private.transfers limit 1')).rows.length)return fail('데이터 이전 중입니다.',503);
  const email=String(b.email||'').trim().toLowerCase(),password=b.password;
  if(!email||email.length>254||typeof password!=='string'||!password||Buffer.byteLength(password)>128)return fail('아이디 또는 비밀번호를 확인하세요.',400);
  const limit=(await db.query("insert into school_private.login_limits as l values($1,now(),1) on conflict(id) do update set starts_at=case when l.starts_at<now()-interval '5 minutes' then now() else l.starts_at end,attempts=case when l.starts_at<now()-interval '5 minutes' then 1 else l.attempts+1 end returning attempts",[sha((context.ip||'unknown')+'|'+b.op)])).rows[0];
  if(limit.attempts>50)return fail('잠시 후 다시 시도하세요.',429);
  if(b.op==='signup')return sessionResponse(db,await createUser(db,email,password,b.options?.data));
  const row=(await db.query('select id,email,encrypted_password from auth.users where email=$1 and deleted_at is null and (banned_until is null or banned_until<=now())',[email])).rows[0];
  if(!row||!await bcrypt.compare(password,row.encrypted_password))return fail('아이디 또는 비밀번호를 확인하세요.',401,'invalid_credentials');
  return sessionResponse(db,{id:row.id,email:row.email});
 }
 const user=token?(await db.query('select u.id,u.email from auth.sessions s join auth.users u on u.id=s.user_id where s.id=$1 and s.expires_at>now() and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())',[sha(token)])).rows[0]:null;
 if(b.op==='session')return json({data:{user:user||null}});
 if(b.op==='logout'){
  if(token)await db.query('delete from auth.sessions where id=$1',[sha(token)]);
  return json({data:null},200,{'Set-Cookie':cookie('',0)});
 }
 if(!user)return fail('로그인이 필요합니다.',401);
 if(req.method!=='POST')return fileResponse(db,req,url,user);
 if(b.op==='rpc'&&b.name==='account_api_settings')return json({data:await keySettings(db,user.id,b.args||{})});
 if(b.op==='function'&&b.name==='school-admin'){
  if(!(await db.query('select 1 from public.school_admins where user_id=$1',[user.id])).rowCount)return fail('관리자 권한이 필요합니다.',403);
  return json({data:await admin(db,b.body)});
 }
 await scoped(db,user.id);
 if(b.op==='rpc')return json({data:await rpc(db,b.name,b.args||{})});
 if(b.op==='table')return json({data:await tableQuery(db,b.spec)});
 return fail('지원하지 않는 요청입니다.',404);
}
export default async function handler(req,context){
 pool??=getDatabase().pool;
 const db=await pool.connect();
 try{await db.query('BEGIN');const res=await dispatch(db,req,context);await db.query('COMMIT');return res}
 catch(e){await db.query('ROLLBACK');console.error('school request failed',String(e.code||e.name).slice(0,20));return fail(e.code==='23505'?'이미 등록된 항목입니다.':'요청을 처리하지 못했습니다.',400,e.code==='23505'?'user_already_exists':undefined)}
 finally{db.release()}
}
