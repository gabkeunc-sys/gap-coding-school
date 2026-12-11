const tables=new Set(['school_members','school_admins','python_drafts','python_submissions','current_achievements','school_logins','exam_rounds','lecture_chapters']);
const procedures=new Set(['answer_school_exam','course_insight','course_workspace','is_joined_member','member_directory','round_create','round_publish','round_save','save_course_preferences','submit_python']);
const ident=value=>{if(typeof value!=='string'||!/^[a-z][a-z0-9_]{0,62}$/.test(value))throw Error('Invalid name');return '"'+value+'"'};
export async function rpc(db,name,args){
 if(!procedures.has(name))throw Error('Unknown procedure');
 const parts=Object.entries(args);
 const values=parts.map(([,v])=>v&&typeof v==='object'?JSON.stringify(v):v);
 if(name==='save_course_preferences')values[parts.findIndex(([k])=>k==='seq')]=args.seq;
 const query='select public.'+ident(name)+'('+parts.map(([k],i)=>ident(k)+' => $'+(i+1)).join(',')+') as data';
 return (await db.query(query,values)).rows[0].data;
}
export async function tableQuery(db,s){
 if(!tables.has(s.table))throw Error('Unknown table');
 const values=[], bind=v=>{values.push(v);return '$'+values.length};
 const rel='public.'+ident(s.table);
 const cols=(s.columns||'*').split(',').map(c=>c==='*'?'*':c==='school_members(display_name)'&&s.table==='school_logins'?
 "(select jsonb_build_object('display_name',display_name) from public.school_members m where m.user_id=school_logins.member_id) as school_members":ident(c)).join(',');
 const conditions=(s.filters||[]).map(([k,op,v])=>{if(!['=','>=','<=','<'].includes(op))throw Error('Invalid filter');return ident(k)+op+bind(v)});
 if(s.cursor){
  const m=/^signed_in_at\.lt\.(.+),and\(signed_in_at\.eq\.(.+),id\.lt\.(\d+)\)$/.exec(s.cursor);
  if(!m||m[1]!==m[2])throw Error('Invalid cursor');
  conditions.push('(signed_in_at,id)<('+bind(m[1])+','+bind(m[3])+')');
 }
 const where=conditions.length?' WHERE '+conditions.join(' AND '):'';
 let sql;
 if(!s.write){
  const order=(s.orders||[]).map(([k,asc])=>ident(k)+(asc?' ASC':' DESC')).join(',');
  const limit=Math.min(1000,Math.max(0,Math.trunc(s.limit??1000))),offset=Math.max(0,Math.trunc(s.start??0));
  sql='SELECT '+cols+' FROM '+rel+where+(order?' ORDER BY '+order:'')+' LIMIT '+bind(limit)+' OFFSET '+bind(offset);
 }else{
  const rules=s.table==='lecture_chapters'?{insert:['id','content'],update:['content','revision']}:s.table==='python_drafts'?{upsert:['member_id','lesson','code','stdin','updated_at']}:{};
  const allowed=rules[s.write], keys=Object.keys(s.row);
  if(!allowed||!keys.length||keys.some(k=>!allowed.includes(k)))throw Error('Invalid change');
  const val=k=>bind(typeof s.row[k]==='object'?JSON.stringify(s.row[k]):s.row[k]);
  if(s.write==='update'){
   if(!conditions.length)throw Error('Missing row');
   sql='UPDATE '+rel+' SET '+keys.map(k=>ident(k)+'='+val(k)).join(',')+where;
  }else{
   sql='INSERT INTO '+rel+' ('+keys.map(ident).join(',')+') VALUES ('+keys.map(val).join(',')+')';
   if(s.write==='upsert')sql+=' ON CONFLICT(member_id,lesson) DO UPDATE SET code=excluded.code,stdin=excluded.stdin,updated_at=excluded.updated_at';
  }
  if(s.columns)sql+=' RETURNING '+cols;
 }
 const {rows}=await db.query(sql,values);
 if(s.one){if(rows.length>1||(s.one==='required'&&!rows.length))throw Error('요청한 항목을 찾을 수 없습니다.');return rows[0]??null}
 return rows;
}
