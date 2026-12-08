import {createClient} from "npm:@supabase/supabase-js@2.49.4";
const headers={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Content-Type":"application/json"};
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers});
 if(req.method!=="POST")return reply({error:"POST required"},405);
 const token=req.headers.get("Authorization")?.replace(/^Bearer /,"");
 if(!token)return reply({error:"Google 로그인이 필요합니다."},401);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_ANON_KEY")!,{global:{headers:{Authorization:"Bearer "+token}}});
 const {data:{user}}=await db.auth.getUser(token);
 if(!user)return reply({error:"다시 로그인하세요."},401);
 const key=Deno.env.get("OPENAI_API_KEY");
 if(!key)return reply({error:"외부 AI 연결 설정을 기다리고 있습니다."},503);
 try{
 const {prompt}=await req.json();
 if(typeof prompt!=="string"||!prompt.trim()||prompt.length>12000)return reply({error:"질문 길이를 확인하세요."},400);
 const {data:allowed,error}=await db.rpc("take_tutor_turn");
 if(error||!allowed)return reply({error:"요청 한도에 도달했습니다. 잠시 뒤 다시 시도하세요."},429);
 const model=Deno.env.get("TUTOR_MODEL")||"gpt-4o-mini";
 const upstream=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({model,max_tokens:320,messages:[{role:"system",content:"한국어로 파이썬 실습을 돕습니다. 코드와 실행 결과를 참고하여 한 가지 구체적인 힌트를 주세요."},{role:"user",content:prompt}]}),signal:AbortSignal.timeout(45000)});
 if(!upstream.ok)return reply({error:"외부 AI 연결 실패 · 다시 시도하세요."},502);
 const data=await upstream.json();return reply({answer:data.choices[0].message.content,model})
 }catch{return reply({error:"요청에 실패했습니다. 다시 시도하세요."},502)}
});
