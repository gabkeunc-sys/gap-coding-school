import {requireValue as check} from './database.mjs';
const ops=new Map([['=',(a,b)=>a===b],['>=',(a,b)=>a>=b],['<=',(a,b)=>a<=b],['<',(a,b)=>a<b]]);
export function table(db,id,s){
 const admin=db.isAdmin(id),member=db.member(id);
 const visible={
  school_admins:r=>r.user_id===id,school_members:r=>r.user_id===id||admin,
  python_drafts:r=>member?.joined_at&&r.member_id===id,
  python_submissions:r=>admin||r.member_id===id,current_achievements:r=>admin||r.member_id===id,
  school_logins:()=>admin,lecture_chapters:()=>true,exam_rounds:r=>db.manages(id,r.course)
 };
 check(Object.hasOwn(visible,s.table));
 let rows=(s.table==='current_achievements'?db.latest():db.rows(s.table)).filter(visible[s.table]);
 for(const [k,op,v] of s.filters||[]){check(ops.has(op));rows=rows.filter(r=>Object.hasOwn(r,k)&&ops.get(op)(r[k],v))}
 if(s.cursor){
  const m=/^signed_in_at\.lt\.(.+),and\(signed_in_at\.eq\.(.+),id\.lt\.(\d+)\)$/.exec(s.cursor);
  check(m&&m[1]===m[2]);rows=rows.filter(r=>Date.parse(r.signed_in_at)<Date.parse(m[1])||(Date.parse(r.signed_in_at)===Date.parse(m[1])&&r.id<Number(m[3])));
 }
 if(s.write){
  const r=s.row;
  if(s.table==='python_drafts'){
   check(s.write==='upsert'&&member?.joined_at&&r.member_id===id&&db.get('python_lessons',r.lesson)&&typeof r.code==='string'&&r.code.length<=64000&&typeof r.stdin==='string');
   rows=[db.put(s.table,{member_id:id,lesson:r.lesson,code:r.code,stdin:r.stdin,updated_at:new Date().toISOString()})];
  }else{
   check(s.table==='lecture_chapters'&&admin&&typeof r.content?.title==='string'&&r.content.overview!=null&&r.content.examples?.length>=5);
   if(s.write==='insert'){check(typeof r.id==='string'&&!db.get(s.table,r.id));rows=[db.put(s.table,{id:r.id,content:r.content,revision:1,created_at:new Date().toISOString()})]}
   else{check(s.write==='update'&&s.filters?.some(([k])=>k==='id')&&s.filters.some(([k])=>k==='revision'));rows=rows.map(row=>{check(r.revision===row.revision+1);return db.put(s.table,{...row,content:r.content,revision:r.revision})})}
  }
  if(!s.columns)rows=[];
 }
 for(const [k,asc] of [...(s.orders||[])].reverse())rows.sort((a,b)=>(a[k]>b[k]?1:a[k]<b[k]?-1:0)*(asc?1:-1));
 const start=Math.max(0,s.start|0);rows=rows.slice(start,start+Math.min(1000,Math.max(0,s.limit??1000)));
 if(s.columns&&s.columns!=='*')rows=rows.map(row=>Object.fromEntries(s.columns.split(',').map(k=>k==='school_members(display_name)'&&s.table==='school_logins'?['school_members',{display_name:db.member(row.member_id)?.display_name}]:[k,Object.hasOwn(row,k)?row[k]:null])));
 if(s.one){check(rows.length<=1&&(s.one==='optional'||rows.length===1));return rows[0]??null}return rows;
}
