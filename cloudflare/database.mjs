const keys={
 'auth.users':['id'],'auth.identities':['id'],'storage.buckets':['id'],'storage.objects':['bucket_id','name'],
 school_members:['user_id'],school_admins:['user_id'],school_logins:['id'],python_drafts:['member_id','lesson'],
 python_lessons:['id'],python_submissions:['id'],school_exams:['id'],exam_keys:['exam_id'],school_exam_attempts:['exam_id','member_id'],
 exam_rounds:['id'],lecture_chapters:['id'],course_preferences:['course'],achievement_events:['id'],tutor_usage:['member_id','day'],
 account_keys:['owner_id'],sessions:['id'],limits:['id'],migration:['id']
};
export function requireValue(condition,message='잘못된 요청입니다.',status=400){
 if(!condition)throw Object.assign(Error(message),{status});
}
export class SchoolStore {
 constructor(storage){
  this.storage=storage;this.sql=storage.sql;
  this.sql.exec('CREATE TABLE IF NOT EXISTS records(collection TEXT NOT NULL,k TEXT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(collection,k))');
  this.sql.exec('CREATE TABLE IF NOT EXISTS file_parts(path TEXT NOT NULL,part INTEGER NOT NULL,bytes BLOB NOT NULL,PRIMARY KEY(path,part))');
  this.sql.exec('CREATE TABLE IF NOT EXISTS sequences(name TEXT PRIMARY KEY,n INTEGER NOT NULL)');
 }
 key(t,row){requireValue(Object.hasOwn(keys,t));return JSON.stringify(keys[t].map(k=>{requireValue(row[k]!=null);return row[k]}))}
 rows(t){return this.sql.exec('SELECT body FROM records WHERE collection=?',t).toArray().map(r=>JSON.parse(r.body))}
 get(t,...ids){const r=this.sql.exec('SELECT body FROM records WHERE collection=? AND k=?',t,JSON.stringify(ids)).toArray()[0];return r?JSON.parse(r.body):null}
 put(t,row){
  const key=this.key(t,row);
  this.sql.exec('INSERT INTO records VALUES(?,?,?) ON CONFLICT(collection,k) DO UPDATE SET body=excluded.body',t,key,JSON.stringify(row));
  if(typeof row.id==='number')this.sql.exec('INSERT INTO sequences VALUES(?,?) ON CONFLICT(name) DO UPDATE SET n=max(n,excluded.n)',t,row.id);
  return row;
 }
 remove(t,row){this.sql.exec('DELETE FROM records WHERE collection=? AND k=?',t,this.key(t,row))}
 next(t){return this.sql.exec('INSERT INTO sequences VALUES(?,1) ON CONFLICT(name) DO UPDATE SET n=n+1 RETURNING n',t).one().n}
 transact(fn){return this.storage.transactionSync(fn)}
 file(path,bytes){
  for(let i=0;i<bytes.length;i+=65536)this.sql.exec('INSERT INTO file_parts VALUES(?,?,?)',path,i/65536,bytes.slice(i,i+65536).buffer);
 }
 readFile(path){const parts=this.sql.exec('SELECT bytes FROM file_parts WHERE path=? ORDER BY part',path).toArray();return parts.length?new Blob(parts.map(r=>r.bytes)):null}
 member(id){return this.get('school_members',id)}
 isAdmin(id){return !!this.get('school_admins',id)}
 manages(id,course){const m=this.member(id);return this.isAdmin(id)||!!(course?.trim()&&m?.joined_at&&m.member_kind==='professor'&&m.course===course)}
 latest(){
  const byKey=new Map();
  for(const row of this.rows('achievement_events')){
   const key=JSON.stringify([row.member_id,row.metric,row.item]),prior=byKey.get(key);
   if(!prior||prior.id<row.id)byKey.set(key,row);
  }
  return [...byKey.values()];
 }
 mayReadFile(id,meta){
  if(meta.bucket_id==='lecture-images'||meta.owner_id===id||this.isAdmin(id))return true;
  const used=items=>items.some(q=>q.material?.type==='image'&&q.material.path===meta.name);
  if(this.rows('exam_rounds').some(r=>this.manages(id,r.course)&&used(r.items)))return true;
  const member=this.member(id);
  return !!member?.joined_at&&this.rows('school_exams').some(e=>e.course===member.course&&(Date.parse(e.opens_at)<=Date.now()||member.member_kind==='professor')&&used(e.questions));
 }
}
