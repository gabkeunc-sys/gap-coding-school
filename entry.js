import {prepareIntro,enterSchool} from './intro.js?v=studio';
import {config} from './config.js';
let db,authReady=false;
for(const form of document.querySelectorAll('#entry form'))form.onsubmit=async e=>{
 e.preventDefault();
 const status=form.querySelector('[role=status]'),button=form.querySelector('button');
 if(!authReady){status.textContent='인증 연결을 준비 중입니다. 잠시 후 다시 시도하세요.';return}
 const registration=form.id==='registerForm',id=form.elements.username.value.trim().toLowerCase(),password=form.elements.password.value;
 status.textContent='';
 const email=id+'@accounts.gapcoding.invalid';
 button.disabled=true;
 prepareIntro();
 try{
  if(registration&&id==='admin')throw Error('이미 사용 중인 아이디입니다.');
  const result=registration
   ?await db.auth.signUp({email,password,options:{data:{full_name:form.elements.fullName.value.trim(),member_kind:form.elements.memberKind?.value||'student'}}})
   :await db.auth.signInWithPassword({email,password});
  if(result.error){
   const code=result.error.code;
   if(code==='invalid_credentials')throw Error('아이디 또는 비밀번호를 확인하세요.');
   if(code==='user_already_exists'||code==='email_exists')throw Error('이미 사용 중인 아이디입니다.');
   if(result.error.status===429)throw Error('요청이 많습니다. 잠시 후 다시 시도하세요.');
   throw result.error
  }
  if(!result.data.session)throw Error('로그인 세션을 열 수 없습니다.');
  form.elements.password.value='';
  await enterSchool(db,result.data.session.user)
 }catch(error){status.textContent=error.message}
 finally{button.disabled=false}
};

try{
 const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');
 db=createClient(config.url,config.key);authReady=true;
}catch{for(const status of document.querySelectorAll('#entry [role=status]'))status.textContent='인증 서버에 연결할 수 없습니다. 페이지를 새로고침하세요.'}
