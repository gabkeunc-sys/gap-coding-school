import {openRounds} from './exam-rounds.js?v=review2';
import {renderItem} from './exam-paper.js?v=img1';
import {choiceNumber} from './exam-number.js?v=img1';
const el=(tag,text='',parent)=>{const n=document.createElement(tag);n.textContent=text;if(parent)parent.append(n);return n};
const button=(parent,text,fn)=>{const b=el('button',text,parent);b.type='button';b.onclick=fn;return b};
function input(parent,label,value='',type='text'){const l=el('label',label,parent),n=el('input','',l);n.type=type;n.value=value;n.required=true;return n}
const date=val=>new Date(val).toLocaleString('ko-KR');
function renderExamResult(card,exam,db) {
 const {answers,correct:keys,score}=exam.attempt;
 el('strong',score+'점',card).className='exam-score';
 const graded=Array.isArray(keys) && keys.length===exam.questions.length && Array.isArray(answers);
 const matches=graded && exam.questions.map((q,i)=>q.kind==='주관식'
  ? typeof answers[i]==='string' && answers[i].replace(/^[ \t\r\n]+|[ \t\r\n]+$/g,'')===keys[i]
  : answers[i]===keys[i]);
 if(graded){
  const count=matches.filter(Boolean).length;
  el('span','정답 '+count+'문항 · 오답 '+(matches.length-count)+'문항',card).className='exam-result-count';
 }
 const detail=el('details','',card);
 el('summary',graded?'문항별 채점 결과':'제출 답안',detail);
 exam.questions.forEach((q,i)=>{
  const row=el('section','',detail);
  row.className='exam-result-item';
  if(graded){
   row.dataset.result=matches[i]?'correct':'wrong';
   el('strong',matches[i]?'✓ 정답':'× 오답',row).className='exam-result-verdict';
  }
  renderItem(row,q,i+1,{value:answers?.[i],readonly:true,db});
  if(!graded)return;
  const comparison=el('dl','',row);
  comparison.className='exam-result-answers';
  for(const [label,value] of [['내 답',answers[i]],['정답',keys[i]]]){
   const group=el('div','',comparison);
   el('dt',label,group);
   const answer=el('dd','',group);
   if(value==null)answer.textContent='미응답';
   else if(q.kind==='주관식')answer.textContent=value;
   else answer.append(choiceNumber(value),' ',q.choices[value]);
  }
 });
}
export async function coursePage(root,{db,course,lessons,view,openPractice}){
 if(view==='manage-exams')return openRounds(root,db,{course});
 root.replaceChildren();
 const page=el('div','',root);page.className='course-content';
 const status=el('p','불러오는 중…',page);status.setAttribute('role','status');
 const rpc=async(name,args)=>{const r=await db.rpc(name,args);if(r.error)throw Error(r.error.message);return r.data};
 const action=fn=>async e=>{e?.preventDefault();const b=e?.submitter||e?.currentTarget;if(b)b.disabled=true;try{await fn()}catch(err){status.textContent=err.message}finally{if(b)b.disabled=false}};
 const rerender=()=>coursePage(root,{db,course,lessons,view,openPractice});
 try{
 const data=await rpc('course_workspace',{c:course});status.textContent='';
 if(root.firstChild!==page)return;
 const prefs=data.settings||{},exams=data.exams||[];
 if(view==='grades'){
  el('h2','학업성취',page);const completed=exams.filter(e=>e.attempt?.submitted);
  if(!completed.length)el('p','아직 제출한 시험이 없습니다.',page);
  for(const exam of completed){
   const card=el('section','',page);card.className='exam-row';el('h3',exam.title,card);
   if(exam.attempt.score==null)el('p','결과 공개 '+date(exam.results_at),card);
   else renderExamResult(card,exam,db);
  }
  return;
 }
 if(view==='analysis'){
  if(!course){el('p','관리자가 담당 과정을 배정하면 과정 현황이 표시됩니다.',page);return}
  if(!data.manage)throw Error('담당 과정 권한이 필요합니다.');
  el('h2',course,page);
  const metrics=el('div','',page);metrics.className='course-metrics';
  for(const [label,n] of [['수강 회원',data.members],['실습 제출',data.submissions],['등록 시험',exams.length],['시험 제출',data.results.length]]){const box=el('div','',metrics);el('small',label,box);el('strong',String(n),box)}
  el('h3','시험별 제출 현황',page);
  if(!exams.length)el('p','등록된 시험이 없습니다.',page);
  for(const e of exams){const done=data.results.filter(r=>r.exam_id===e.id);el('p',e.title+' · 제출 '+done.length+'건',page)}
  el('h3','최근 평가 결과',page);if(!data.results.length)el('p','아직 제출된 평가가 없습니다.',page);
  for(const r of data.results)el('p',[r.name,r.exam,r.score+'점',date(r.submitted)].join(' · '),page);return;
 }
 if(view==='course'){
  if(!course||!data.manage){el('p','관리자가 회원 관리에서 담당 과정을 배정하면 수업 설정을 열 수 있습니다.',page);return}
  const form=el('form','',page);form.className='studio-form';
  el('h2',course,form);const goal=input(form,'학습 목표',prefs.goal||'');goal.maxLength=2000;
  const mark=input(form,'목표 성취 점수',String(prefs.pass_mark??80),'number');mark.min=0;mark.max=100;
  el('h3','실습 순서',form);const list=el('ol','',form);
  const order=[...new Set([...(prefs.sequence||[]),...lessons.map(l=>l.id)])];
  for(const id of order){const lesson=lessons.find(l=>l.id===id);if(!lesson)continue;const li=el('li','',list);li.dataset.id=id;el('span',lesson.title,li);button(li,'↑',()=>{if(li.previousElementSibling)list.insertBefore(li,li.previousElementSibling)}).ariaLabel=lesson.title+' 위로';button(li,'↓',()=>{if(li.nextElementSibling)list.insertBefore(li.nextElementSibling,li)}).ariaLabel=lesson.title+' 아래로'}
  const save=el('button','수업 설정 저장',form);save.type='submit';
  form.onsubmit=action(async()=>{await rpc('save_course_preferences',{c:course,g:goal.value,mark:Number(mark.value),seq:[...list.children].map(li=>li.dataset.id)});status.textContent='수업 설정을 저장했습니다.'});return;
 }
 if(!exams.length)el('p','등록된 시험이 없습니다.',page);
 for(const exam of exams){
  const card=el('section','',page);card.className='exam-row';el('h3',exam.title,card);
  const submitted=exam.attempt?.submitted,closed=Date.now()>=Date.parse(exam.closes_at);
  const state=submitted?'제출 완료':closed?'마감':Date.now()<Date.parse(exam.opens_at)?'응시 예정':exam.attempt?'진행 중':'응시 가능';
  el('p',[state,exam.questions.length+'문항','총 '+exam.questions.reduce((sum,q)=>sum+Number(q.weight),0)+'점',date(exam.opens_at)+' ~ '+date(exam.closes_at)].join(' · '),card).className='desktop-exam-meta';
  const meta=el('div','',card);meta.className='phone-exam-meta';
  el('span',state,meta).className='exam-state';
  el('p',exam.questions.length+'문항 · 총 '+exam.questions.reduce((sum,q)=>sum+Number(q.weight),0)+'점',meta);
  const schedule=el('dl','',meta);
  for(const [label,time] of [['시작',exam.opens_at],['마감',exam.closes_at]]){
   el('dt',label,schedule);el('dd',date(time),schedule);
  }
  if(submitted&&exam.attempt.score!=null)renderExamResult(card,exam,db);
  if(submitted||closed||state==='응시 예정')continue;
  const start=button(card,exam.attempt?'이어서 응시':'응시하기',()=>{start.hidden=true;
   const form=el('form','',card);form.className='studio-form';const answers=exam.attempt?.answers?.slice()||Array(exam.questions.length).fill(null);
   exam.questions.forEach((q,i)=>renderItem(form,q,i+1,{db,value:answers[i],change:v=>{answers[i]=v}}));
   button(form,'임시 저장',action(async()=>{await rpc('answer_school_exam',{eid:exam.id,choices:answers,finish:false});status.textContent='답안을 저장했습니다.'}));
   button(form,'최종 제출',action(async()=>{if(answers.some(v=>v==null||String(v).trim()===''))throw Error('모든 문항에 답하세요.');if(!confirm('답안을 최종 제출할까요?'))return;await rpc('answer_school_exam',{eid:exam.id,choices:answers,finish:true});await rerender()}));
  })
 }
 }catch(err){status.textContent=err.message}
}
