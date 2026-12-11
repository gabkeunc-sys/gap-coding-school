import bcrypt from 'bcryptjs';
import {requireValue as check} from './database.mjs';
import {sha,token,hashPassword,seal,open} from './crypto.mjs';
import {course} from './course.mjs';
import {table} from './tables.mjs';

const json=(data,headers={})=>Response.json({data},{headers:{'Cache-Control':'no-store',...headers}});
const cookie=(value,age)=>'__Host-gap_session='+value+'; Path=/; Max-Age='+age+'; Secure; HttpOnly; SameSite=Lax';
const date=()=>new Date().toISOString();
const active=u=>u&&!u.deleted_at&&!(Date.parse(u.banned_until)>Date.now());
function validPassword(p){check(typeof p==='string'&&p.length>=8&&new TextEncoder().encode(p).length<=72)}
async function create(db,email,password,meta){
 check(/^[a-z0-9_]{3,32}@accounts\.gapcoding\.invalid$/.test(email)&&!email.startsWith('admin@'));validPassword(password);
 const hashed=await hashPassword(password);
 return db.transact(()=>{
 check(!db.rows('auth.users').some(u=>u.email===email),'이미 등록된 아이디입니다.',409);
 const id=crypto.randomUUID(),at=date();
 const u=db.put('auth.users',{id,email,encrypted_password:hashed,created_at:at,updated_at:at,email_confirmed_at:at});
 db.put('auth.identities',{id:crypto.randomUUID(),provider:'email',user_id:id,provider_id:id,email,created_at:at});
 db.put('school_members',{user_id:id,display_name:String(meta?.full_name||email.split('@')[0]).trim().slice(0,100),member_kind:meta?.member_kind==='professor'?'professor':'student',course:'',joined_at:at});return u;
 });
}
async function enter(db,req,b){
 const email=String(b.email||'').trim().toLowerCase(),password=b.password;
 check(email&&email.length<=254&&typeof password==='string'&&password.length<=128&&password.length>0);
 const limitId=await sha((req.headers.get('CF-Connecting-IP')||'unknown')+'|'+b.op+'|'+(b.op==='login'?email:''));
 const limit=db.get('limits',limitId);
 const attempts=limit&&Date.now()-limit.start<300000?{...limit,n:limit.n+1}:{id:limitId,start:Date.now(),n:1};
 db.put('limits',attempts);check(attempts.n<=50,'잠시 후 다시 시도하세요.',429);
 let u,newHash;
 if(b.op==='signup')u=await create(db,email,password,b.options?.data);
 else{
 u=db.rows('auth.users').find(u=>u.email===email);
 const h=u?.encrypted_password||'',valid=active(u)&&(h.startsWith('pbkdf2$')?h===await hashPassword(password,h.split('$')[1]):await bcrypt.compare(password,h));
 check(valid,'아이디 또는 비밀번호를 확인하세요.',401);
 if(!h.startsWith('pbkdf2$'))newHash=await hashPassword(password);
 }
 const value=token(),sessionId=await sha(value),age=604800;
 db.transact(()=>{
 const current=db.get('auth.users',u.id);check(active(current)&&current.encrypted_password===u.encrypted_password);
 db.put('auth.users',{...current,encrypted_password:newHash||current.encrypted_password,last_sign_in_at:date()});
 db.put('sessions',{id:sessionId,user_id:u.id,expires:Date.now()+age*1000});
 db.put('school_logins',{id:db.next('school_logins'),member_id:u.id,signed_in_at:date()});
 });
 const user={id:u.id,email:u.email};return json({user,session:{user}},{'Set-Cookie':cookie(value,age)});
}
async function settings(db,env,id,{operation='read',settings:s}){
 if(['save','import'].includes(operation)){
 check(s&&['chat','messages','gemini'].includes(s.format)&&typeof s.key==='string'&&s.key.trim()&&s.model?.trim()&&/^https:\/\/[^\s]+$/.test(s.endpoint)&&JSON.stringify(s).length<=16384);
 const ciphertext=await seal(env,s,id);
 if(operation==='save'||!db.get('account_keys',id))db.put('account_keys',{owner_id:id,ciphertext});
 }else if(operation==='delete')db.put('account_keys',{owner_id:id,ciphertext:null});
 else check(operation==='read');
 const row=db.get('account_keys',id);return row?.ciphertext?open(env,row.ciphertext,id):null;
}
async function admin(db,b){
 const user=db.get('auth.users',b.id||'');
 if(b.action==='list')return db.rows('auth.users').sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)).slice((Math.max(1,b.page|0)-1)*50,Math.max(1,b.page|0)*50).map(u=>({id:u.id,username:u.email.split('@')[0]}));
 if(b.action==='add'){await create(db,String(b.username).toLowerCase()+'@accounts.gapcoding.invalid',b.password,{});return {ok:true}}
 check(user);const id=user.id;
 if(b.action==='edit')db.put('school_members',{...db.member(id),display_name:String(b.name).trim().slice(0,100),course:String(b.course).trim().slice(0,200)});
 else if(b.action==='password'){
 validPassword(b.password);const encrypted_password=await hashPassword(b.password);
 db.transact(()=>{const current=db.get('auth.users',id);check(current);db.put('auth.users',{...current,encrypted_password,updated_at:date()});for(const r of db.rows('sessions'))if(r.user_id===id)db.remove('sessions',r)});
 }else if(b.action==='delete'){
 check(!db.isAdmin(id));db.transact(()=>{
 for(const [t,k] of Object.entries({'auth.identities':'user_id',school_members:'user_id',school_logins:'member_id',sessions:'user_id',python_drafts:'member_id',python_submissions:'member_id',achievement_events:'member_id',school_exam_attempts:'member_id',tutor_usage:'member_id',account_keys:'owner_id'}))for(const row of db.rows(t))if(row[k]===id)db.remove(t,row);
 for(const row of db.rows('achievement_events'))if(row.actor_id===id)db.put('achievement_events',{...row,actor_id:null});
 for(const row of db.rows('school_exams'))if(row.author===id)db.put('school_exams',{...row,author:null});
 db.remove('auth.users',user);
 });
 }else check(false);
 return {ok:true};
}
async function files(db,id,req,url){
 const bucket=url.searchParams.get('bucket'),path=url.searchParams.get('path');
 check(['exam-images','lecture-images'].includes(bucket)&&path&&path.length<=250);
 const ref=bucket+'/'+path,meta=db.get('storage.objects',bucket,path);
 if(req.method==='GET'){
 check(meta&&db.mayReadFile(id,meta),'파일을 찾을 수 없습니다.',404);
 return new Response(db.readFile(ref),{headers:{'Content-Type':meta.metadata.mimetype,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 check(req.method==='PUT'&&(db.isAdmin(id)||bucket==='exam-images'&&db.manages(id,db.member(id)?.course)));
 const mime=req.headers.get('Content-Type'),extensions={'image/png':'png','image/webp':'webp','image/jpeg':'jpg'};
 check(Object.hasOwn(extensions,mime)&&Number(req.headers.get('Content-Length')||0)<=5242880);
 const bytes=new Uint8Array(await req.arrayBuffer());check(bytes.length>0&&bytes.length<=5242880&&path===(bucket==='exam-images'?id+'/':'')+await sha(bytes)+'.'+extensions[mime]);
 db.transact(()=>{if(!db.get('storage.objects',bucket,path)){db.put('storage.objects',{id:crypto.randomUUID(),bucket_id:bucket,name:path,owner_id:id,created_at:date(),metadata:{mimetype:mime,size:bytes.length}});db.file(ref,bytes)}});
 return json({path});
}
export async function handle(db,env,req){
 const url=new URL(req.url),origin=req.headers.get('Origin');check(req.method==='GET'||!origin||origin===url.origin,'허용되지 않은 출처입니다.',403);
 check(db.get('migration','production'),'데이터 이전 중입니다.',503);
 let b={};if(req.method==='POST'){check(req.headers.get('Content-Type')?.startsWith('application/json')&&Number(req.headers.get('Content-Length')||0)<=2000000);b=await req.json()}
 if(['signup','login'].includes(b.op))return enter(db,req,b);
 const value=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-gap_session=([0-9a-f]{64})(?:;|$)/)?.[1],session=value&&db.get('sessions',await sha(value));
 const u=session&&session.expires>Date.now()&&db.get('auth.users',session.user_id),user=active(u)?{id:u.id,email:u.email}:null;
 if(b.op==='session')return json({user});
 if(b.op==='logout'){if(session)db.remove('sessions',session);return json(null,{'Set-Cookie':cookie('',0)})}
 check(user,'로그인이 필요합니다.',401);
 if(b.op==='close_release_test'&&await sha(user.email)==='0da81467e2ececf75c5bf68bdf38c0f7dfea5e0e0888bc1c60fa6750bb391568')return json(await admin(db,{action:'delete',id:user.id}));
 if(req.method!=='POST')return files(db,user.id,req,url);
 if(b.op==='function'&&b.name==='school-admin'){check(db.isAdmin(user.id),'관리자 권한이 필요합니다.',403);return json(await admin(db,b.body))}
 if(b.op==='rpc'&&b.name==='account_api_settings')return json(await settings(db,env,user.id,b.args||{}));
 if(b.op==='table')return json(db.transact(()=>table(db,user.id,b.spec)));
 if(b.op==='rpc')return json(db.transact(()=>course(db,user.id,b.name,b.args||{})));
 check(false);
}
