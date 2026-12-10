const visibility = document.querySelector('.visibility');
visibility.addEventListener('click', () => {
 const password = document.getElementById('password');
 const reveal = password.type === 'password';
 password.type = reveal ? 'text' : 'password';
 visibility.setAttribute('aria-pressed', String(reveal));
});



for(const form of document.querySelectorAll('#entry form'))form.onsubmit=async e=>{
 e.preventDefault();
 const status=form.querySelector('[role=status]'),button=form.querySelector('button[type=submit]');
 const registration=form.id==='registerForm',id=form.elements.username.value.trim().toLowerCase(),password=form.elements.password.value;
 status.textContent='';
 const email=id+'@accounts.gapcoding.invalid';
 button.disabled=true;
 try{
  const {db,isAdmin}=await import('./access.js');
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
  location.replace(await isAdmin(result.data.user) ? './admin/?v=logout1#/overview' : './practice.html?v=logout1#/practice')
 }catch(error){status.textContent=error.message}
 finally{button.disabled=false}
};
