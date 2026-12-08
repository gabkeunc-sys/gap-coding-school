export async function showIdentity(db, user, admin) {
 const {data,error}=await db.from('school_members').select('display_name,member_kind').eq('user_id',user.id).single();
 if(error)throw error;
 const account=document.querySelector('.account-identity');
 account.querySelector('.account-name').textContent=data.display_name?.trim() || user.email.split('@')[0];
 account.querySelector('.account-kind').textContent=admin?'관리자':data.member_kind==='professor'?'교수회원':'학생회원';
 account.hidden=false;
}
