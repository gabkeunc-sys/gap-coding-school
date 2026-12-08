import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const headers={"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type"};
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers})}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const token=req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({error:"로그인이 필요합니다."},401);
 const {data:{user},error}=await db.auth.getUser(token);
 if(error||!user)return reply({error:"다시 로그인하세요."},401);
 const {data:admin}=await db.from("school_admins").select("user_id").eq("user_id",user.id).maybeSingle();
 if(!admin)return reply({error:"관리자 권한이 필요합니다."},403);
 try{
 const b=await req.json();let result;
 switch(b.action){
 case "list":result=await db.auth.admin.listUsers({page:Math.max(1,Number(b.page)||1),perPage:50});
 if(result.error)throw result.error;
 return reply(result.data.users.map(u=>({id:u.id,username:u.email?.split('@')[0]})));
 case "add":{
 const id=String(b.username??"").trim().toLowerCase();
 if(!/^[a-z0-9_]{3,32}$/.test(id)||id==="admin"||typeof b.password!=="string"||b.password.length<8)return reply({error:"아이디 또는 비밀번호 형식을 확인하세요."},400);
 result=await db.auth.admin.createUser({email:id+"@accounts.gapcoding.invalid",password:b.password,email_confirm:true,user_metadata:{full_name:id}});
 break;
 }
 case "edit":result=await db.from("school_members").update({display_name:String(b.name).trim().slice(0,100),course:String(b.course).trim().slice(0,200)}).eq("user_id",b.id).select().single();break;
 case "delete":{
 const {data:protectedMember,error:lookup}=await db.from("school_admins").select("user_id").eq("user_id",b.id).maybeSingle();
 if(lookup)throw lookup;
 if(protectedMember)return reply({error:"관리자 계정은 회원 삭제 대상에서 제외됩니다."},409);
 result=await db.auth.admin.deleteUser(b.id);break;
 }
 case "explain":{
 const key=Deno.env.get("OPENAI_API_KEY");
 if(!key)return reply({error:"외부 해설 API 키가 설정되지 않았습니다."},503);
 const summary=JSON.stringify(b.summary??{});
 if(summary.length>8000)return reply({error:"집계 범위를 줄여 주세요."},400);
 const upstream=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model:Deno.env.get("TUTOR_MODEL")||"gpt-4o-mini",max_tokens:320,messages:[{role:"system",content:"익명 성적 집계에서 관찰된 강점과 보완점, 다음 연습을 한국어로 설명합니다. 기록이 없으면 자료 부족으로 표시하세요."},{role:"user",content:summary}]}),signal:AbortSignal.timeout(45000)});
 if(!upstream.ok)return reply({error:"외부 해설 API 요청에 실패했습니다."},502);
 return reply({answer:(await upstream.json()).choices[0].message.content});
 }
 case "password":{
 if(typeof b.password!=="string"||b.password.length<8)return reply({error:"비밀번호는 8자 이상이어야 합니다."},400);
 result=await db.auth.admin.updateUserById(b.id,{password:b.password});break;
 }
 default:return reply({error:"지원하지 않는 작업입니다."},400)
 }
 if(result.error)throw result.error;
 return reply({ok:true});
 }catch(e){return reply({error:e instanceof Error?e.message:"요청을 처리하지 못했습니다."},400)}
});
