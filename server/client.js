const base='/.netlify/functions/school';
async function request(op, fields={}) {
 try {
  const r=await fetch(base,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({op,...fields})});
  const body=await r.json();
  return r.ok?{data:body.data,error:null}:{data:null,error:{message:body.message||'요청을 처리하지 못했습니다.',code:body.code,status:r.status}};
 }catch{return {data:null,error:{message:'서버에 연결할 수 없습니다.'}}}
}
class Query {
 constructor(table){this.spec={table,filters:[],orders:[]}}
 select(cols='*'){this.spec.columns=cols;return this}
 eq(k,v){this.spec.filters.push([k,'=',v]);return this}
 gte(k,v){this.spec.filters.push([k,'>=',v]);return this}
 lte(k,v){this.spec.filters.push([k,"<=",v]);return this}
 lt(k,v){this.spec.filters.push([k,'<',v]);return this}
 or(cursor){this.spec.cursor=cursor;return this}
 order(k,opt={}){this.spec.orders.push([k,opt.ascending!==false]);return this}
 limit(n){this.spec.limit=n;return this}
 range(start,end){this.spec.start=start;return this.limit(end-start+1)}
 single(){this.spec.one='required';return this}
 maybeSingle(){this.spec.one='optional';return this}
 update(row){this.spec.write='update';this.spec.row=row;return this}
 insert(row){this.spec.write='insert';this.spec.row=row;return this}
 upsert(row){this.spec.write='upsert';this.spec.row=row;return this}
 then(ok,fail){return request('table',{spec:this.spec}).then(ok,fail)}
}
export const db={
 auth:{
  getSession:async()=>{const r=await request('session');return {data:{session:r.data?.user?{user:r.data.user}:null},error:r.error}},
  getUser:()=>request('session'),signInWithPassword:fields=>request('login',fields),
  signUp:fields=>request('signup',fields),signOut:()=>request('logout')
 },
 from:table=>new Query(table),rpc:(name,args={})=>request('rpc',{name,args}),
 functions:{invoke:(name,{body})=>request('function',{name,body})},
 storage:{from:bucket=>({
  createSignedUrl:async path=>({data:{signedUrl:base+'?'+new URLSearchParams({bucket,path})},error:null}),
  upload:async(path,file)=>{try{const r=await fetch(base+'?'+new URLSearchParams({bucket,path}),{method:'PUT',body:file});return r.ok?{data:{path}}:{error:{message:'파일을 저장하지 못했습니다.'}}}catch{return {error:{message:'파일을 저장하지 못했습니다.'}}}}
 })}
};
