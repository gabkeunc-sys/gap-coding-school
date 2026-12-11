import {requireValue as check} from './database.mjs';
const now=()=>new Date().toISOString();
const inRange=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
function submit(db,id,a){
 const {attempt,exercise,source,results,used_hint}=a,lesson=db.get('python_lessons',exercise);
 check(/^[a-f0-9-]{36}$/i.test(attempt)&&lesson&&typeof source==='string'&&source.length<=64000&&Array.isArray(results)&&results.length===lesson.expected.length&&JSON.stringify(results).length<=64000);
 const prev=db.get('python_submissions',attempt);if(prev){check(prev.member_id===id&&prev.lesson===exercise&&prev.code===source);return prev.score}
 const score=Math.round(100*results.filter((v,i)=>v===lesson.expected[i]).length/results.length);
 db.put('python_submissions',{id:attempt,member_id:id,lesson:exercise,code:source,outputs:results,score,assisted:!!used_hint,created_at:now()});
 const solved=new Set(db.rows('python_submissions').filter(r=>r.member_id===id&&r.score===100).map(r=>r.lesson)),lessons=db.rows('python_lessons');
 const rank=r=>Number((score<100||used_hint)&&r.unit===lesson.unit);
 const next=lessons.filter(r=>!solved.has(r.id)).sort((a,b)=>rank(b)-rank(a)||a.position-b.position)[0];
 for(const [metric,item,value,reason] of [['score',exercise,score,'실습 제출'],['progress','python',Math.round(100*solved.size/lessons.length),'완료한 문제 비율'],['mastery',lesson.unit,used_hint?Math.min(75,score):score,'최근 개념 실습'],['review',exercise,score<100||used_hint?'복습 권장':'독립 해결','최근 제출'],['recommendation','python',next?.id||'완료','다음 실습']]){
 db.put('achievement_events',{id:db.next('achievement_events'),member_id:id,metric,item,value,reason,actor_id:null,recorded_at:now()});
 }return score;
}
function answer(db,id,member,a){
 const exam=db.get('school_exams',a.eid),time=Date.now();check(exam&&exam.course===member.course&&time>=Date.parse(exam.opens_at)&&time<Date.parse(exam.closes_at));
 const keys=db.get('exam_keys',exam.id).answers,prev=db.get('school_exam_attempts',exam.id,id);check(!prev?.submitted_at&&Array.isArray(a.choices)&&a.choices.length===keys.length);
 let total=0,earned=0;exam.questions.forEach((q,i)=>{
 const v=a.choices[i];total+=q.weight;
 if(v==null||typeof v==='string'&&!v.trim()){check(!a.finish);return}
 check(q.kind==='주관식'?typeof v==='string':inRange(v,0,3));if((typeof v==='string'?v.trim():v)===keys[i])earned+=q.weight;
 });
 db.put('school_exam_attempts',{exam_id:exam.id,member_id:id,answers:a.choices,score:a.finish?Math.round(100*earned/total):null,submitted_at:a.finish?now():null});return null;
}
function workspace(db,id,c,manage){
 const time=Date.now(),attempts=db.rows('school_exam_attempts');
 const exams=db.rows('school_exams').filter(e=>e.course===c&&(manage||Date.parse(e.opens_at)<=time)).sort((a,b)=>Date.parse(b.opens_at)-Date.parse(a.opens_at)||b.id-a.id).map(e=>{
 const a=db.get('school_exam_attempts',e.id,id),released=time>=Date.parse(e.results_at);
 return {...e,attempt:a?{submitted:a.submitted_at,answers:!a.submitted_at||released?a.answers:null,score:released?a.score:null,correct:a.submitted_at&&released&&time>=Date.parse(e.closes_at)?db.get('exam_keys',e.id).answers:null}:null};
 });
 const students=db.rows('school_members').filter(m=>m.course===c&&m.member_kind==='student'&&m.joined_at);
 const ids=new Set(students.map(m=>m.user_id)),byId=new Map(exams.map(e=>[e.id,e]));
 return {manage,settings:db.get('course_preferences',c),exams,members:manage?ids.size:null,submissions:manage?db.rows('python_submissions').filter(s=>ids.has(s.member_id)).length:null,results:manage?attempts.filter(a=>a.submitted_at&&byId.has(a.exam_id)).sort((a,b)=>Date.parse(b.submitted_at)-Date.parse(a.submitted_at)).map(a=>({exam_id:a.exam_id,exam:byId.get(a.exam_id).title,name:db.member(a.member_id)?.display_name,score:a.score,submitted:a.submitted_at})):null};
}
function directory(db,a){
 const all=db.rows('auth.users').map(u=>{const m=db.member(u.id);return {id:u.id,username:u.email.split('@')[0],display_name:m?.display_name||'',course:m?.course||'',role:db.isAdmin(u.id)?'admin':m?.member_kind||'student'}});
 const term=(a.search_term||'').trim().toLowerCase(),rows=all.filter(r=>(!a.role_filter||a.role_filter===r.role)&&(!a.course_filter||a.course_filter===r.course)&&[r.username,r.display_name].some(x=>x.toLowerCase().includes(term))).sort((a,b)=>a.display_name.localeCompare(b.display_name)||a.username.localeCompare(b.username));
 const page=Math.min(Math.max(1,a.page_no|0),Math.max(1,Math.ceil(rows.length/25)));
 return {total:all.length,matches:rows.length,page,courses:[...new Set(all.map(r=>r.course).filter(Boolean))].sort(),members:rows.slice((page-1)*25,page*25)};
}
function publish(db,id,r,a){
 if(r.exam_id)return r.exam_id;
 check(r.revision===a.rev&&r.items.length===r.target&&r.items.reduce((s,q)=>s+q.weight,0)===r.points&&Date.parse(a.cl)>Date.parse(a.op)&&Date.parse(a.release_at)>=Date.parse(a.op));
 const keys=[],questions=r.items.map(q=>{
 check(q.prompt?.trim()&&inRange(q.weight,1,100));const out={prompt:q.prompt,kind:q.kind||'객관식',weight:q.weight};
 if(q.material?.type==='image'){check(db.get('storage.objects','exam-images',q.material.path)&&db.mayReadFile(id,db.get('storage.objects','exam-images',q.material.path)));out.material={type:'image',path:q.material.path,alt:String(q.material.alt||'')}}
 if(['passage','code'].includes(q.material?.type))out.material={type:q.material.type,text:String(q.material.text)};
 if(out.kind==='주관식'){check(typeof q.answer==='string'&&q.answer.trim());keys.push(q.answer.trim())}
 else{check(out.kind==='객관식'&&q.choices?.length===4&&q.choices.every(v=>typeof v==='string'&&v.trim())&&inRange(q.key,0,3));out.choices=q.choices;keys.push(q.key)}return out;
 });
 const eid=db.next('school_exams');db.put('school_exams',{id:eid,title:r.round_no+'회차 시험',course:r.course,author:id,questions,opens_at:a.op,closes_at:a.cl,results_at:a.release_at});
 db.put('exam_keys',{exam_id:eid,answers:keys});db.put('exam_rounds',{...r,exam_id:eid,revision:r.revision+1});return eid;
}
export function course(db,id,name,a){
 const member=db.member(id),c=(a.c||'').trim(),manage=db.manages(id,c);
 if(name==='is_joined_member')return !!member?.joined_at;
 check(member?.joined_at);
 if(name==='submit_python')return submit(db,id,a);
 if(name==='member_directory'){check(db.isAdmin(id));return directory(db,a)}
 if(name==='answer_school_exam')return answer(db,id,member,a);
 if(name==='course_workspace'){check(manage||member.course===c);return workspace(db,id,c,manage)}
 if(['round_save','round_publish'].includes(name)){
 const r=db.get('exam_rounds',a.rid);check(r&&db.manages(id,r.course));
 if(name==='round_publish')return publish(db,id,r,a);
 check(manage&&c&&!r.exam_id&&r.revision===a.rev&&Array.isArray(a.qs)&&a.qs.length<=60&&inRange(a.goal,1,60)&&inRange(a.marks,1,6000)&&!db.rows('exam_rounds').some(x=>x.id!==r.id&&x.course===c&&x.round_no===r.round_no));
 return db.put('exam_rounds',{...r,course:c,items:a.qs,target:a.goal,points:a.marks,active_item:Math.max(0,a.idx|0),revision:r.revision+1}).revision;
 }
 check(manage&&c);
 if(name==='round_create'){
 const rows=db.rows('exam_rounds').filter(r=>r.course===c),old=rows.find(r=>r.round_no===a.n);if(old)return old.id;
 check(a.n===Math.max(0,...rows.map(r=>r.round_no))+1);
 return db.put('exam_rounds',{id:crypto.randomUUID(),course:c,round_no:a.n,target:20,points:100,items:[],active_item:0,revision:1,exam_id:null}).id;
 }
 if(name==='save_course_preferences'){check(inRange(a.mark,0,100)&&Array.isArray(a.seq));db.put('course_preferences',{course:c,goal:String(a.g||'').slice(0,2000),sequence:a.seq,pass_mark:a.mark});return null}
 if(name==='course_insight'){
 const ids=new Set(db.rows('school_members').filter(m=>m.course===c&&m.member_kind==='student').map(m=>m.user_id)),groups=new Map();
 for(const r of db.latest())if(r.metric==='mastery'&&ids.has(r.member_id)){const g=groups.get(r.item)||[];g.push(r.value);groups.set(r.item,g)}
 const start=Math.floor((Date.now()+32400000)/86400000)*86400000-32400000-6*86400000;
 return {attempts:db.rows('python_submissions').filter(r=>ids.has(r.member_id)&&Date.parse(r.created_at)>=start).map(({lesson,score,created_at})=>({lesson,score,created_at})),mastery:[...groups].map(([item,g])=>({item,metric:'mastery',value:g.reduce((a,b)=>a+b,0)/g.length}))};
 }
 check(false);
}
