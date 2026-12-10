import {renderItem,materialEditor} from './exam-paper.js?v=img1';
import {questionNumber, choiceNumber} from './exam-number.js?v=img1';
const el=(tag,text='',parent)=>{const n=document.createElement(tag);n.textContent=text;if(parent)parent.append(n);return n};
const button=(parent,text,fn)=>{const b=el('button',text,parent);b.type='button';b.onclick=fn;return b};
function input(parent,label,value='',type='text'){const l=el('label',label,parent),n=el('input','',l);n.type=type;n.value=value;n.required=true;return n}
const date=val=>new Date(val).toLocaleString('ko-KR');
const localTime=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,16);
export async function coursePage(root,{db,course,lessons,view,openPractice,useBank}){
 root.replaceChildren();
 const page=el('div','',root);page.className='course-content';
 const status=el('p','불러오는 중…',page);status.setAttribute('role','status');
 const rpc=async(name,args)=>{const r=await db.rpc(name,args);if(r.error)throw Error(r.error.message);return r.data};
 const action=fn=>async e=>{e?.preventDefault();const b=e?.submitter||e?.currentTarget;if(b)b.disabled=true;try{await fn()}catch(err){status.textContent=err.message}finally{if(b)b.disabled=false}};
 const rerender=()=>coursePage(root,{db,course,lessons,view,openPractice,useBank});
 try{
 const data=await rpc('course_workspace',{c:course});status.textContent='';
 if(root.firstChild!==page)return;
 const prefs=data.settings||{},exams=data.exams||[];
 if(view==='grades'){
  el('h2','시험 성적',page);const completed=exams.filter(e=>e.attempt?.submitted);
  if(!completed.length)el('p','아직 제출한 시험이 없습니다.',page);
  for(const e of completed)el('p',e.title+' · '+(e.attempt.score==null?'결과 공개 '+date(e.results_at):e.attempt.score+'점'),page);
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
 if(view==='manage-exams'){
  if(!data.manage||!course){el('p','과정을 선택하거나 담당 과정을 배정한 뒤 시험을 등록하세요.',page);return}
  const form=el('form','',page);form.className='studio-form';el('h2','시험 등록',form);
  const title=input(form,'시험명'),now=Date.now(),op=input(form,'응시 시작',localTime(now),'datetime-local'),cl=input(form,'응시 마감',localTime(now+86400000),'datetime-local'),release=input(form,'결과 공개',localTime(now+86400000),'datetime-local');
  const fields=el('div','',form),questions=[];
  function addQuestion(seed={kind:'객관식'}){
   const group=el('fieldset','',fields);
   questionNumber(el('legend',seed.kind,group),questions.length+1);
   const prompt=input(group,'질문',seed.prompt||'');
   const readMaterial=materialEditor(group,seed.material,()=>{},db);
   const weight=input(group,'배점','1','number');weight.min=1;weight.max=100;
   const common=async()=>({kind:seed.kind,prompt:prompt.value,weight:Number(weight.value),material:await readMaterial()});
   if(seed.kind==='주관식'){
    const answer=input(group,'정답',seed.answer||'');
    questions.push(async()=>({...await common(),answer:answer.value}));
   }else{
    const options=[0,1,2,3].map(i=>{const option=input(group,'',seed.choices?.[i]||'');option.parentElement.prepend(choiceNumber(i));return option});
    const key=input(group,'정답 번호',String((seed.key??0)+1),'number');key.min=1;key.max=4;
    questions.push(async()=>({...await common(),choices:options.map(x=>x.value),key:Number(key.value)-1}));
   }
  }
  if(useBank){
   const bank=await db.from('question_bank').select('content').eq('status','등록').order('id');
   if(bank.error)el('p','문제은행 조회 실패 · '+bank.error.message,form);
   const choices=(bank.data||[]).map(row=>row.content);
   if(choices.length){
    const label=el('label','문제은행에서 선택',form),pick=el('select','',label);
    choices.forEach((q,i)=>pick.add(new Option(q.kind+' · '+q.title,String(i))));
    button(form,'선택 문항 추가',()=>addQuestion(choices[Number(pick.value)]));
   }
  }
  button(form,'＋ 객관식',()=>addQuestion());button(form,'＋ 주관식',()=>addQuestion({kind:'주관식'}));const submit=el('button','시험 공개',form);submit.type='submit';
  form.onsubmit=action(async()=>{if(!questions.length)throw Error('문항을 추가하세요.');await rpc('publish_school_exam',{c:course,t:title.value,qs:await Promise.all(questions.map(q=>q())),op:new Date(op.value).toISOString(),cl:new Date(cl.value).toISOString(),release_at:new Date(release.value).toISOString()});await rerender()});
  el('h2','등록한 시험',page);
 }
 if(!exams.length)el('p','등록된 시험이 없습니다.',page);
 for(const exam of exams){
  const card=el('section','',page);card.className='exam-row';el('h3',exam.title,card);
  const submitted=exam.attempt?.submitted,closed=Date.now()>=Date.parse(exam.closes_at);
  const state=submitted?'제출 완료':closed?'마감':Date.now()<Date.parse(exam.opens_at)?'응시 예정':exam.attempt?'진행 중':'응시 가능';
  el('p',[state,exam.questions.length+'문항','총 '+exam.questions.reduce((sum,q)=>sum+Number(q.weight),0)+'점',date(exam.opens_at)+' ~ '+date(exam.closes_at)].join(' · '),card);
  if(submitted&&exam.attempt.score!=null){
   el('b',exam.attempt.score+'점',card);
   const detail=el('details','',card);el('summary','문항별 결과',detail);
   exam.questions.forEach((q,i)=>{
    const mine=exam.attempt.answers?.[i],key=exam.attempt.correct?.[i];
    renderItem(detail,q,i+1,{value:mine,readonly:true,db});
    if(key!=null){
     const written=q.kind==='주관식';
     const correct=written?mine?.trim()===key:mine===key;
     const result=el('p',correct?'정답':'정답 · ',detail);
     if(!correct){if(!written)result.append(choiceNumber(key),' ');result.append(written?key:q.choices[key])}
    }
   });
  }
  if(view==='manage-exams'||submitted||closed||state==='응시 예정')continue;
  const start=button(card,exam.attempt?'이어서 응시':'응시하기',()=>{start.hidden=true;
   const form=el('form','',card);form.className='studio-form';const answers=exam.attempt?.answers?.slice()||Array(exam.questions.length).fill(null);
   exam.questions.forEach((q,i)=>renderItem(form,q,i+1,{db,value:answers[i],change:v=>{answers[i]=v}}));
   button(form,'임시 저장',action(async()=>{await rpc('answer_school_exam',{eid:exam.id,choices:answers,finish:false});status.textContent='답안을 저장했습니다.'}));
   button(form,'최종 제출',action(async()=>{if(answers.some(v=>v==null||String(v).trim()===''))throw Error('모든 문항에 답하세요.');if(!confirm('답안을 최종 제출할까요?'))return;await rpc('answer_school_exam',{eid:exam.id,choices:answers,finish:true});await rerender()}));
  })
 }
 }catch(err){status.textContent=err.message}
}
