import {renderLecture} from './lecture-view.js';
import {showImage} from './lecture-images.js';
import {loadChapters} from './lecture-chapters.js';
import {setupEditor,setupConsoleDivider} from './practice-editor.js?v=compact1';
import MarkdownIt from './assets/vendor/markdown-it-15.0.3.js';
import {db} from './access.js';
import {notesFor, runEvidence, localExplanation, arithmeticExplanation} from './tutor-context.js?v=lectures1';
import {similarities} from './tutor-search.js?v=codeRag1';
import {configureApi, requestAnswer} from './external-api.js?v=mobileDrawer1';
let apiSettings=()=>null;
let syncApiSettings=async()=>{throw Error('로그인 정보를 불러오는 중입니다. 잠시 후 다시 시도하세요.')};
import {renderInsights,resetInsights} from './insights.js?v=mobilePages1';
import {cachedModelFiles} from './model-cache.js';
import {coursePage} from './course-ui.js?v=mobilePages1';
import {showIdentity} from './identity.js';
import {config} from './config.js';
const $=id=>document.getElementById(id);
const [lessons,chapters]=await Promise.all([fetch('./lessons.json?v=quiz1').then(r=>r.json()),loadChapters(db)]);
const corpus=notesFor(chapters,lessons);
for(const [index,chapter] of chapters.entries()){
 $('chapterSelect').add(new Option((index+1)+'장 · '+chapter.title,chapter.id));
}
$('chapterSelect').onchange=()=>{
 showChapter($('chapterSelect').value);
 $('quizBrief').open=false;
 $('chapterSelect').closest('.brief').scrollTop=0;
};
function chapterForLesson(){
 const contains=ch=>ch.examples.some(ex=>(ex.quiz||ex.lesson)===lesson.id);
 return chapters.find(ch=>ch.id===$('chapterSelect').value && contains(ch)) || chapters.find(contains);
}
$('returnNotes').onclick=()=>{
 const chapter=chapterForLesson();
 if(!chapter){go('notes');return}
 showChapter(chapter.id);go('notes');
 requestAnimationFrame(()=>document.getElementById('note-'+lesson.id)?.scrollIntoView({block:'start'}));
};
const exerciseById=new Map(lessons.map(ex=>[ex.id,ex]));
const phone=navigator.userAgentData?.mobile===true||/iPhone|iPod|Android.*Mobile|Windows Phone|Opera Mini/i.test(navigator.userAgent);
const compact=matchMedia('(max-width:759px)');
const mobileApiOnly=()=>phone||compact.matches;
let user,lesson,assisted=false,python,port,timer,busy=false,ai,device='',ready=false,working=false,epoch=0;
let owner='guest',authReady=false,lastOutput='',saving=Promise.resolve(),pending=null;
let lastRun = null, activeHelp = null;
const key=(part,id=lesson.id)=>'gap-school:'+owner+':'+id+':'+part;
const note=text=>$('saveState').textContent=text;
function showState(text){
 const pending=working && !$('tutorLoader').hidden && !/준비 완료|실패|오류/.test(text);
 $('waitLabel').textContent=text;
 $('tutorLoader').classList.toggle('searching',text.includes('검색 중'));
 const state=$('state');
 state.dataset.kind=/실패|오류/.test(text)?'error':pending?'busy':/준비 완료|질문 가능|전송 대기/.test(text)?'ready':'idle';
 state.textContent=pending?'처리 중':text.replace('로딩 완료 · 질문 가능','준비 완료');
}
const option=(name,value)=>new Option(name,value);
const lines=setupEditor($('code'),$('lines'),$('highlight'));
setupConsoleDivider($('divider'),document.querySelector('.editor'),$('practice-console'));
function verdict(){
 const box=$('verdict');
 $('expectedBox').hidden=true; box.textContent='';box.dataset.state='';
 if(!lastRun)return;
 const stale=lastRun.code!==$('code').value || lastRun.stdin!==$('stdin').value;
 if(stale){box.dataset.state='old';box.textContent='이전 실행 결과';return}
 if(!lastRun.ok){box.dataset.state='error';box.textContent='! 실행 오류';return}
 const sample=lesson.cases.find(([input])=>input===lastRun.stdin);
 if(!sample){box.textContent='사용자 입력 · 실행 완료';return}
 const passed=lastRun.output===sample[1];
 box.dataset.state=passed?'pass':'mismatch';
 box.textContent=passed?'✓ 예제 통과':'△ 출력 불일치';
 $('expected').textContent=sample[1];$('expectedBox').hidden=passed;
}
function setCode(value){$('code').value=value;lines()}
function draft(){return {code:$('code').value,stdin:$('stdin').value}}
function remember(){verdict();const d={...draft(),at:new Date().toISOString()};localStorage.setItem(key('draft'),JSON.stringify(d));pending=null;return d}
function persist(){const d=remember();if(!user)return;const row={member_id:user.id,lesson:lesson.id,code:d.code,stdin:d.stdin,updated_at:d.at};
saving=saving.catch(()=>{}).then(async()=>{const {error}=await db.from('python_drafts').upsert(row);if(owner===row.member_id&&lesson.id===row.lesson)note(error?'이 기기에 저장됨 · 연결 후 다시 저장하세요.':'개인 기록에 저장됨')})}
async function select(id){
 if (activeHelp) changeMode();
 $('submission').hidden=true;lastRun=null;verdict();
 const selected=lessons.find(l=>l.id===id)||lessons[0];lesson=selected;localStorage.setItem('gap:last:'+owner,selected.id);
 $('lesson').value=selected.id;$('unit').textContent=selected.unit;$('title').textContent=selected.title;$('task').textContent=selected.task;
 $('sampleIn').textContent=selected.cases[0][0];$('sampleOut').textContent=selected.cases[0][1];
 const local=JSON.parse(localStorage.getItem(key('draft'))||'null');setCode(local?.code??selected.starter);setInput(local?.stdin??selected.cases[0][0]);
 lastOutput='';$('output').textContent='실행 버튼을 누르면 결과가 표시됩니다.';assisted=!!localStorage.getItem(key('hint'));pending=null;$('chat').replaceChildren();note(user?'개인 학습 기록':'이 기기에 자동 저장');
 if(user){const uid=user.id,before=$('code').value,input=$('stdin').value;
 const {data}=await db.from('python_drafts').select('*').eq('member_id',uid).eq('lesson',id).maybeSingle();
 if(data&&lesson.id===id&&owner===uid&&before===$('code').value&&input===$('stdin').value&&(!local||data.updated_at>local.at)){setCode(data.code);setInput(data.stdin)}}
}
for(const l of lessons)$('lesson').add(option(l.title,l.id));
$('lesson').onchange=()=>{go('practice/'+$('lesson').value)};
$('code').oninput=()=>{lines();remember()};$('stdin').oninput=()=>{sizeInput();remember()};
function sizeInput(){
 const input=$('stdin');
 input.rows=Math.min(7,Math.max(input.value.split('\n').length,lesson.cases[0][0].split('\n').length));
}
function setInput(value){$('stdin').value=value;sizeInput()}
$('stdin').onkeydown=event=>{
 if(event.key==='Enter' && !event.isComposing && event.keyCode!==229 && !event.shiftKey && ($('stdin').rows===1 || event.ctrlKey || event.metaKey)){
   event.preventDefault();
   if(!busy)run(false);
 }
};
$('code').onblur=persist;$('stdin').onblur=persist;

$('code').onkeydown=e=>{if(e.key==='Tab'){e.preventDefault();const el=e.target;el.setRangeText('    ',el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new Event('input'))}if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('run').click()}};
function release(){clearTimeout(timer);port?.close();port=null;busy=false;$('run').hidden=false;$('run').disabled=false;$('submit').disabled=false;$('lesson').disabled=false;$('stop').hidden=true}
let grading=false;
function stop(message){
 python?.remove();python=null;
 if(grading)$('submissionStatus').textContent=message;
 else $('output').textContent=message;
 grading=false;release();
}
$('stop').onclick=()=>stop('실행을 중지했습니다.');
function run(submit){
 if(busy)return;
 if(submit&&!user){note('제출 기록을 저장하려면 로그인하세요.');return}
 const d=draft(),selected=lesson,uid=owner;
 grading=submit;
 const status=submit?$('submissionStatus'):$('output');
 if(submit){
   $('submission').hidden=false;
   $('caseDetails').open=false;$('caseDetails').hidden=true;
 }else{lastRun=null;verdict()}
 status.textContent=submit?'채점 중…':'파이썬 실행기 준비 중…';
 busy=true;$('run').hidden=true;$('run').disabled=true;$('submit').disabled=true;$('lesson').disabled=true;$('stop').hidden=false;
 const inputs=submit?selected.cases.map(c=>c[0]):[d.stdin];
 const attempt=pending??crypto.randomUUID();if(submit)pending=attempt;
 const dispatch=()=>{const channel=new MessageChannel();port=channel.port1;
 port.onmessage=async({data})=>{clearTimeout(timer);if(data.error){stop('실행기 오류 · '+data.error);return}
 const rows=data.outputs;
 const current=rows[inputs.indexOf(d.stdin)];
 if(current){
   lastOutput=current.text.replace(/\n$/,'');
   lastRun={lesson:selected.id,...d,ok:current.ok,output:lastOutput};
   $('output').textContent=lastOutput||'(출력 없음)';verdict();
 }
 if(!submit){release();return}
 $('stop').hidden=true;
 const results=rows.map(r=>r.ok?r.text.trimEnd():null);
 let passed=0;
 $('caseRows').replaceChildren();
 selected.cases.forEach(([input,expected],i)=>{
   const match=results[i]===expected;
   if(match)passed++;
   const row=document.createElement('tr');
   for(const value of [input,expected,rows[i].text.trimEnd(),match?'통과':rows[i].ok?'불일치':'실행 오류'])
     row.append(node('td',value||'(없음)'));
   $('caseRows').append(row);
 });
 const summary=rows.length+'개 중 '+passed+'개 통과';
 $('caseDetails').hidden=false;status.textContent=summary+' · 저장 중…';
 try{
   const {data:score,error}=await db.rpc('submit_python',{attempt,exercise:selected.id,source:d.code,results,used_hint:assisted});
   if(error)throw error;
   if(port!==channel.port1)return;
   pending=null;status.textContent='제출 완료 · '+score+'점 · '+summary;persist();
 }catch(e){if(port===channel.port1)status.textContent=summary+' · 저장 실패 · 다시 제출하세요.'}
 finally{if(port===channel.port1){grading=false;release()}}};
 python.contentWindow.postMessage({code:d.code,inputs},'*',[channel.port2]);if(!submit)status.textContent='실행 중…'};
 timer=setTimeout(()=>stop('실행 시간이 초과되었습니다. 코드를 확인하고 다시 실행하세요.'),90000);
 if(python){dispatch();return}
 const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts');frame.hidden=true;
 const listen=e=>{if(e.source!==frame.contentWindow||!e.data?.runnerReady)return;window.removeEventListener('message',listen);if(python===frame&&busy)dispatch()};
 window.addEventListener('message',listen);python=frame;frame.src='./runner.html';document.body.append(frame)
}
$('run').onclick=()=>run(false);$('submit').onclick=()=>run(true);
function scrollChat(){const area=$('discussion');area.scrollTop=area.scrollHeight}
function post(text){const p=node('p',text);p.className='user-message';$('chat').append(p);scrollChat()}
function updateTutorModes(){
 const mobile=mobileApiOnly();
 const modes=mobile?[['외부 API','api']]:[['로컬 Qwen','local'],['규칙 기반','rule'],['외부 API','api']];
 document.body.classList.toggle('mobile-api-only',mobile);
 $('mode').replaceChildren(...modes.map(([label,id])=>option(label,id)));
}
updateTutorModes();
compact.addEventListener('change',()=>{
 updateTutorModes();changeMode();
 const chart=$('chart-mode');
 if(chart && mobileApiOnly()){chart.value='api';chart.onchange?.()}
});
function locationLabel(){const m=$('mode').value;$('location').textContent=m==='local'?'로컬 '+(device||'검사 중')+' · Qwen':m==='rule'?'규칙 기반 · 로컬':'외부 API'+(apiSettings()?' · '+apiSettings().model:'');$('apiComposer').hidden=m!=='api';$('question').disabled=m!=='api';$('disclosure').hidden=m!=='api'}
function setWorking(value){
 working=value;
 for(const button of $('ask').querySelectorAll('button'))button.disabled=value;
 $('tutorLoader').hidden=!(value && $('mode').value!=='rule');
}
function changeMode(){
 activeHelp=null;epoch++;ai?.terminate();ai=null;ready=false;setWorking(false);
 const m=$('mode').value;
 $('modelControls').hidden=m!=='local';$('download').disabled=true;$('meter').hidden=true;$('fileState').textContent='';$('download').textContent='모델 다운로드';
 if(m==='local')device='';
 locationLabel();showState(m==='api'?'질문 전송 대기':m==='rule'?'문제별 힌트 준비 완료':'실행 환경 확인 중');
 if(m==='local')detect(epoch)
}
async function detect(ticket){let gpu=false;try{gpu=!!(await navigator.gpu?.requestAdapter())}catch{}if(ticket!==epoch)return;device=gpu?'GPU':'CPU';locationLabel();
 const cached=await cachedModelFiles();if(ticket!==epoch||working)return;
 const saved=[...cached].some(file=>/\.onnx(?:_data)?$/.test(file));
 showState(saved?'미로딩 · 저장된 모델 파일 있음':'미로딩 · 모델 준비 전');
 $('download').textContent=saved?'저장된 모델 불러오기':'모델 다운로드';$('download').disabled=false}
function prepare(prompt,ticket){
 $('download').disabled=true;$('download').textContent='모델 준비 중';$('meter').hidden=false;$('meter').removeAttribute('value');$('fileState').textContent='';
 ai=new Worker('./ai-worker.js?v=codeRag1',{type:'module'});const current=ai;
 const fail=()=>{if(ticket!==epoch||current!==ai)return;ai.terminate();ai=null;ready=false;
 const pendingHelp=activeHelp;
 if(device==='GPU'){device='CPU';locationLabel();showState('CPU로 모델 준비 중');prepare(pendingHelp?.prompt || '',ticket);return}
 $('mode').value='rule';changeMode();if(pendingHelp)displayHelp(pendingHelp,'');showState('모델 로딩 실패 · 규칙 기반 도움 사용 중')};
 ai.onerror=fail;ai.onmessage=({data})=>{if(ticket!==epoch||current!==ai)return;
 if(data.error){fail();return}if(data.status){showState(data.status);$('fileState').textContent=data.file?[data.file,data.percent==null?'':data.percent+'%'].filter(Boolean).join(' · '):'';
 if(data.percent==null)$('meter').removeAttribute('value');else $('meter').value=data.percent;return}
 if(data.ready){ready=true;$('modelControls').hidden=true;$('download').textContent='로딩 완료';$('meter').hidden=true;$('fileState').textContent='';
 if(prompt){showState('로컬 '+device+'에서 현재 코드 분석 중');ai.postMessage({task:'rag',prompt})}
 else{setWorking(false);showState('로딩 완료 · 질문 가능')}return}
 if(Object.hasOwn(data,'answer')){if(activeHelp)displayHelp(activeHelp,localExplanation(data.answer,activeHelp));activeHelp=null;setWorking(false);showState('로딩 완료 · 질문 가능')}};
 showState('모델 캐시 확인 · 모델 준비 중');ai.postMessage({prepare:true,device})
}
const markdown = new MarkdownIt({html:false, breaks:true}).disable('image');
function displayHelp(help, answer) {
 const body=answer || help.passages[0];
 const row=document.createElement('article');row.className='tutor-answer';
 const avatar=document.createElement('img');avatar.src='./assets/gap-logo.png';avatar.alt='';row.append(avatar);
 const content=document.createElement('div');row.append(content);
 if(help.evidence)content.append(node('pre',help.evidence));
 const message=document.createElement('div');
 message.className='tutor-markdown';
 message.innerHTML=markdown.render(body);
 content.append(message);
 for(const note of help.notes){
   const link=node('button','참고 강의노트 · '+note.heading);link.type='button';
   link.prepend($('sourceIcon').content.cloneNode(true));
   link.onclick=()=>{
     const chapter=chapters.find(ch=>ch.id===note.chapterId);
     if(!chapter)return;
     if(compact.matches)go('notes');
     showChapter(chapter.id);
     requestAnimationFrame(()=>document.getElementById('note-'+note.id)?.scrollIntoView({block:'start'}));
   };
   content.append(link);
 }
 $('chat').append(row);
 const area=$('discussion');
 area.scrollTop+=row.getBoundingClientRect().top-area.getBoundingClientRect().top;
 if($('practice').classList.contains('help-folded')){
   $('expand').classList.add('unread');$('expand').ariaLabel='학습 도움 펼치기 · 새 답변';
 }
}
const actions={explain:'현재 코드와 실행 결과를 설명해 주세요.',hint:'현재 실습 문제의 힌트를 주세요.'};
async function ask(kind){
 const mode=$('mode').value, general=kind==='general';
 if(working || (general && mode!=='api') || (!general && !Object.hasOwn(actions,kind)))return;
 const q=general?$('question').value.trim():actions[kind];
 if(!q)return;
 const ticket=epoch, current=lesson, snapshot=draft();
 const source=corpus.find(item=>item.id===current.id && item.chapterId===chapterForLesson()?.id) || corpus.find(item=>item.id===current.id);
 if(!general&&!source){showState('이 실습에 연결된 강의노트가 없습니다.');return}
 const evidence=general?'':runEvidence(current,snapshot,lastRun);
 const passages=general?[]:(kind==='hint'?[source.hint,source.body]:[source.body,source.hint]).filter(Boolean);
 const help={q,kind,code:snapshot.code,stdin:snapshot.stdin,notes:general?[]:[source],passages,evidence};
 activeHelp=help;setWorking(true);
 let settings;
 if(mode==='api'){
   showState('계정 API 설정 확인 중');
   try{settings=await syncApiSettings()}catch(error){
     if(ticket===epoch){activeHelp=null;setWorking(false);showState(error.message)}
     return;
   }
   if(ticket!==epoch)return;
   locationLabel();
   if(!settings){activeHelp=null;setWorking(false);showState('메뉴의 개인 설정에서 API 키를 등록하세요.');return}
 }
 post(q);
 if(general)$('question').value='';
 else{assisted=true;localStorage.setItem(key('hint'),'1')}
 if(mode==='rule'){
   displayHelp(help,arithmeticExplanation(help)||passages[0]);activeHelp=null;setWorking(false);return;
 }
 if(mode==='local'){
   showState('현재 코드와 관련된 강의노트 검색 중');
   const documents=[...passages,source.example].filter(Boolean);
   const scores=await similarities(documents,[q,current.task,snapshot.code].join('\n'));
   if(ticket!==epoch || current!==lesson)return;
   const ranked=documents.map((text,i)=>({text,score:scores[i]??-i})).sort((a,b)=>b.score-a.score);
   help.prompt=JSON.stringify({
     요청:q, 실습문제:current.task, 현재코드:snapshot.code, 실행입력:snapshot.stdin,
     실행기록:evidence, 지정강의노트:{제목:source.heading,관련구절:ranked.slice(0,2).map(hit=>hit.text)}
   });
   if(!device)await detect(ticket);
   if(ticket!==epoch)return;
   if(!ready){prepare(help.prompt,ticket);return}
   showState('로컬 '+device+'에서 현재 코드 분석 중');
   ai.postMessage({task:'rag',prompt:help.prompt});return;
 }
 try{
   showState('외부 API 답변 생성 중');
   const prompt=general?q:[q,current.task,snapshot.code,evidence,...passages].join('\n');
   const answer=await requestAnswer(settings,prompt);
   if(ticket===epoch){setWorking(false);displayHelp(help,answer);showState('준비 완료')}
 }catch(error){
   if(ticket===epoch){setWorking(false);showState(error.message);if(general)$('question').value=q}
 }finally{if(ticket===epoch){activeHelp=null;setWorking(false)}}
}
$('quickHint').onclick=()=>ask('hint');
$('quickExplain').onclick=()=>ask('explain');
$('download').onclick=()=>{if(working||ready||!device||$('mode').value!=='local')return;setWorking(true);prepare(null,epoch)};
$('mode').onchange=changeMode;$('ask').onsubmit=e=>{e.preventDefault();ask('general')};
function toggle(closed){if(!closed){$('expand').classList.remove('unread');$('expand').ariaLabel='학습 도움 펼치기'}$('practice').classList.toggle('help-folded',closed);$('expand').hidden=!closed;$('collapse').hidden=closed;}
$('collapse').onclick=()=>toggle(true);$('expand').onclick=()=>toggle(false);
$('auth').onclick=async()=>{if(!user)return;await saving;const {error}=await db.auth.signOut();if(error){note(error.message);return}location.replace('./?v=entry4')};
let learningVersion=0,memberProfile={},assignedPrefs={},adminMode=false,currentView='',studioReady=false;
function closeLearning(){learningVersion++;resetInsights();$('dashboard').hidden=true;document.body.classList.remove('learning-view');$('dashboard').scrollTop=0}
const chartModes={
 mobileApiOnly,getMode:()=>$('mode').value,api:()=>apiSettings(),syncApi:()=>syncApiSettings(),
 setMode:mode=>{if($('mode').value!==mode){$('mode').value=mode;changeMode()}}
};
async function showLearning(){
 const version=++learningVersion;resetInsights();
 const list=$('records'), panel=$('dashboard');
 list.replaceChildren();panel.hidden=false;document.body.classList.add('learning-view');$('dashboard').scrollTop=0;
 let recordGroup=list;
 function add(tag,value,parent=recordGroup){const el=document.createElement(tag);el.textContent=value;parent.append(el);return el}
 function practiceButton(id,label){const b=add('button',label);b.onclick=()=>{if(busy)return;persist();select(id);go('practice')}}
 if(!user){add('p','회원가입 후 내 점수와 진도를 확인할 수 있습니다.');practiceButton(lesson.id,'실습 계속하기');return}
 const loading=add('p','학습 기록을 불러오는 중…');
 try{
 const [state,first]=await Promise.all([
 db.from('current_achievements').select('metric,item,value').eq('member_id',user.id),
 db.from('python_submissions').select('id,lesson,score,assisted,created_at').eq('member_id',user.id).order('created_at',{ascending:false}).order('id').range(0,499)
 ]);
 if(state.error||first.error)throw state.error||first.error;
 const attempts=[...first.data];
 for(let start=500;attempts.length===start;start+=500){
 const page=await db.from('python_submissions').select('id,lesson,score,assisted,created_at').eq('member_id',user.id).order('created_at',{ascending:false}).order('id').range(start,start+499);
 if(page.error)throw page.error;attempts.push(...page.data)}
 if(version!==learningVersion)return;loading.remove();
 const records=state.data,find=(metric,item)=>records.find(r=>r.metric===metric&&r.item===item)?.value;
 const latest=new Map();
 for(const row of attempts)if(!latest.has(row.lesson))latest.set(row.lesson,row.score);
 const exampleIds=chapter=>[...new Set(chapter.examples.map(ex=>ex.quiz||ex.lesson).filter(Boolean))];
 const mean=values=>values.length?Math.round(values.reduce((sum,v)=>sum+v,0)/values.length):null;
 const measured=ids=>ids.filter(id=>latest.has(id)).map(id=>Number(find('score',id)??latest.get(id)));
 if(currentView==='dashboard'){
  const result=memberProfile.course ? await db.rpc('course_workspace',{c:memberProfile.course}) : {data:{exams:[]}};
  if(version!==learningVersion)return;
  if(result.error)add('p','시험 성적을 불러오지 못했습니다.');
  const exams=(result.data?.exams||[]).filter(e=>e.attempt?.submitted && e.attempt.score!=null);
  const comparison=[mean(measured([...new Set(chapters.flatMap(exampleIds))])),mean(exams.map(e=>Number(e.attempt.score)))];
  renderInsights(db,lessons,attempts,state.data,undefined,{...chartModes,comparison});
 }
 const name=id=>lessons.find(l=>l.id===id)?.title||id;
 const pct=Number(find('progress','python')??0);
 if(assignedPrefs.goal)add('p','과정 목표 · '+assignedPrefs.goal);if(assignedPrefs.pass_mark!=null)add('p','목표 성취 점수 · '+assignedPrefs.pass_mark+'점');add('h3','전체 진도 · '+pct+'%');const bar=add('progress','');bar.max=100;bar.value=pct;bar.setAttribute('aria-label','전체 진도');
 const completed=new Set(attempts.filter(r=>r.score===100).map(r=>r.lesson)).size;
 add('p','만점으로 해결한 문제 '+completed+' / '+lessons.length+'개 · 총 제출 '+attempts.length+'회');
 practiceButton(lesson.id,'이어서 풀기 · '+lesson.title);
 const next=find('recommendation','python');
 if(next){add('h3','다음 추천 문제');if(lessons.some(l=>l.id===next))practiceButton(next,name(next));else add('p',String(next))}
 const gradesMode=currentView==='grades';if(gradesMode){list.replaceChildren();const examGrades=add('section','',list);examGrades.className='grade-exams';recordGroup=add('section','',list);recordGroup.className='grade-practice';coursePage(examGrades,{db,course:memberProfile.course,lessons,view:'grades'})}
 add('h2','학습이해도');
 for(const [i,chapter] of chapters.entries()){
  const ids=exampleIds(chapter),values=measured(ids);
  const row=add('p','');row.className='chapter-progress';
  add('span',(i+1)+'장 · '+chapter.title,row);
  add('span',' · ',row).className='progress-separator';
  add('span',values.length?mean(values)+'%':'미측정',row).className='chapter-score';
  add('span',' · ',row).className='progress-separator';
  add('span','예시 제출 '+values.length+'/'+ids.length+'개',row).className='chapter-count';
 }
 add('h3','실습별 제출 기록');const scroll=add('div','');scroll.className='table-scroll';scroll.tabIndex=0;
 scroll.setAttribute('role','region');scroll.setAttribute('aria-label','실습별 제출 기록');
 const table=add('table','',scroll),head=add('tr','',table);
 for(const t of ['문제','현재 점수','최고점','제출'])add('th',t,head);
 for(const l of lessons){const history=attempts.filter(x=>x.lesson===l.id);const row=add('tr','',table);
 const b=add('button',l.title,add('td','',row));b.onclick=()=>{if(busy)return;persist();select(l.id);go('practice')};
 add('td',find('score',l.id)??'미제출',row);add('td',history.length?Math.max(...history.map(x=>x.score)):'—',row);add('td',history.length+'회',row)}
 add('h3','개념별 숙달도');const mastery=records.filter(r=>r.metric==='mastery');
 if(!mastery.length)add('p','첫 제출 후 개념별 숙달도를 표시합니다.');for(const r of mastery)add('p',r.item+' · '+r.value+'%');
 add('h3','복습');const reviews=records.filter(r=>r.metric==='review');
 if(!reviews.length)add('p','아직 복습 기록이 없습니다.');for(const r of reviews)add('p',name(r.item)+' · '+r.value);
 const details=add('details','');add('summary','제출 이력 ('+attempts.length+'회)',details);
 for(const r of attempts)add('p',new Date(r.created_at).toLocaleString('ko-KR')+' · '+name(r.lesson)+' · '+r.score+'점'+(r.assisted?' · 도움 사용':''),details);
 }catch(err){if(version===learningVersion){loading.remove();$('explainStatus').textContent='학습 기록 조회 실패 · '+err.message;add('p',$('explainStatus').textContent)}}
}
function go(to){if(location.hash==='#/'+to)applyRoute();else location.hash='/'+to}
function node(tag,text){
 const el=document.createElement(tag);el.textContent=text;return el;
}
function showChapter(id){
 const chapter=chapters.find(ch=>ch.id===id)||chapters[0];
 $('chapterSelect').value=chapter.id;
 renderLecture($('lecture'),chapter,exerciseById,(box,picture)=>showImage(db,box,picture));
}
function focusPanel(target){
 if(target==='ask')toggle(false);
 const el=$(target==='ask'?($('mode').value==='api'?'question':'quickHint'):'code');
 el.focus({preventScroll:true});
 if(matchMedia('(max-width:759px)').matches)el.scrollIntoView({block:'nearest'});
}
async function applyRoute(){
 if(!studioReady)return;
 const [screen,quizId]=location.hash.slice(2).split('/');
 let wanted=screen;
 if(screen==='practice' && exerciseById.has(quizId) && lesson.id!==quizId){
  if(busy)stop('실행을 중지했습니다.');
  persist();const opening=location.hash;await select(quizId);if(location.hash!==opening)return;
 }
 const teacher=memberProfile.member_kind==='professor'&&!adminMode;
 const initial='practice';

 if(!['notes','practice','ask','exams','grades','dashboard',...(teacher?['course','analysis','manage-exams']:[])].includes(wanted)){wanted=initial;history.replaceState(null,'','#/'+wanted)}
 const workspaceViews=['notes','practice','ask'];
 const work=workspaceViews.includes(wanted),wasWork=workspaceViews.includes(currentView);
 const chartArea=document.querySelector('.insight-board');if(chartArea.parentElement!==$('dashboard'))$('dashboard').insertBefore(chartArea,$('records'));
 $('practice').dataset.panel=wanted;
 for(const tab of document.querySelectorAll('[data-panel].lesson-tab'))tab.setAttribute('aria-pressed',String(tab.dataset.panel===wanted));
 if(currentView!==wanted){$('extra').scrollTop=0;$('practice').scrollTop=0}
 currentView=wanted;if(!work||!wasWork)closeLearning();
 const learning=['grades','dashboard'].includes(wanted);
 $('extra').hidden=learning||work;$('practice').hidden=!work;
 const labels={notes:'강의노트',practice:'실습',analysis:'수업 현황 분석',course:'수업 설정',exams:'시험',grades:'성적',dashboard:'대시보드','manage-exams':'시험 출제'};
 $('place').textContent=work?'파이썬 실습실':labels[wanted];
 for(const b of document.querySelectorAll('[data-route]')){if(b.dataset.route===(work?'practice':wanted)||(wanted==='manage-exams'&&b.dataset.route==='exams'))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
 if(work){
   if(!$('chapterExamples').children.length || (wanted==='practice' && exerciseById.has(quizId))){
     const chapter=chapterForLesson()||chapters[0];
     if(!$('chapterExamples').children.length || $('chapterSelect').value!==chapter.id)showChapter(chapter.id);
   }
   if(wanted==='notes'){
     $('quizBrief').open=false;
     $('chapterSelect').focus({preventScroll:true});
     if(matchMedia('(max-width:759px)').matches)$('chapterSelect').scrollIntoView({block:'nearest'});
   }
   if(!wasWork)toggle(false);
   if(!compact.matches && wanted!=='notes' && (wasWork||wanted==='ask'))focusPanel(wanted);
   return;
 }
 if(learning){$('dashboard').querySelector('h2').textContent=wanted==='grades'?'내 성적':'내 대시보드';$('dashboard').querySelector('.insight-board').hidden=wanted==='grades';await showLearning();return}
 $('extraTitle').textContent=labels[wanted];$('extraContent').className='';
 await coursePage($('extraContent'),{db,course:memberProfile.course,lessons,view:wanted});
 if(wanted==='analysis'&&currentView==='analysis'&&memberProfile.course){const {data,error}=await db.rpc('course_insight',{c:memberProfile.course});if(currentView!=='analysis')return;if(error){const p=document.createElement('p');p.textContent=error.message;$('extraContent').append(p);return}chartArea.hidden=false;$('extraContent').append(chartArea);renderInsights(db,lessons,data.attempts,data.mastery,undefined,chartModes)}
 
}

const mobileMenu=$('mobileMenu'),rail=document.querySelector('.studio-rail');
const railAnchor=document.createComment('학습 메뉴 위치');rail.before(railAnchor);
function positionMenu(){
 if(compact.matches)mobileMenu.append(rail);
 else{if(mobileMenu.open)mobileMenu.close();railAnchor.after(rail)}
}
positionMenu();compact.addEventListener('change',positionMenu);
$('menuOpen').onclick=()=>{if(!compact.matches)return;mobileMenu.append(rail);mobileMenu.showModal();$('menuOpen').setAttribute('aria-expanded','true')};
$('menuClose').onclick=()=>mobileMenu.close();
mobileMenu.onclose=()=>{positionMenu();$('menuOpen').setAttribute('aria-expanded','false')};
mobileMenu.onclick=e=>{if(e.target===mobileMenu && e.clientX>=mobileMenu.getBoundingClientRect().right)mobileMenu.close()};
rail.addEventListener('click',e=>{if(mobileMenu.open && e.target.closest('[data-route]'))mobileMenu.close()});
for(const tab of document.querySelectorAll('.lesson-tabs button')){
 tab.classList.add('lesson-tab');
 tab.onclick=()=>go(tab.dataset.panel);
}
$('mobileExplain').onclick=()=>{toggle(false);go('ask');ask('explain')};
for(const b of document.querySelectorAll('[data-route]'))b.onclick=()=>{go(b.dataset.route==='exams'&&memberProfile.member_kind==='professor'&&!adminMode?'manage-exams':b.dataset.route)};
window.addEventListener('hashchange',applyRoute);
rail.addEventListener('click',e=>{if(mobileMenu.open && e.target.closest('#personalSettings'))mobileMenu.close()},true);
await select(localStorage.getItem('gap:last:guest'));changeMode();
try{const {data}=await db.auth.getSession();const identity=data.session?.user;authReady=true;
 if(identity){const member=await db.rpc('is_joined_member');if(member.error)throw member.error;if(member.data&&identity.email?.endsWith('@accounts.gapcoding.invalid'))user=identity;else await db.auth.signOut()}

 if(!user){location.replace('./?v=entry4');}else{owner=user.id;({read:apiSettings,sync:syncApiSettings}=await configureApi(db,owner,locationLabel));locationLabel();const {data:admin,error:roleError}=await db.from('school_admins').select('user_id').eq('user_id',user.id).maybeSingle();if(roleError)throw roleError;await showIdentity(db,user,Boolean(admin));$('admin').hidden=!admin;
 document.body.classList.remove('entry');
 let id=localStorage.getItem('gap:last:'+owner);if(!id){const {data}=await db.from('python_drafts').select('lesson').eq('member_id',owner).order('updated_at',{ascending:false}).limit(1);id=data?.[0]?.lesson}await select(id);adminMode=!!admin;
 const {data:profile,error:profileError}=await db.from('school_members').select('course,member_kind').eq('user_id',user.id).single();if(profileError)throw profileError;memberProfile=profile;
 
 const teacher=profile.member_kind==='professor'&&!adminMode;
 for(const k of ['course','analysis'])document.querySelector('[data-route="'+k+'"]').hidden=!teacher;
 if(teacher){const examsMenu=document.querySelector('[data-route="exams"]');examsMenu.title=examsMenu.ariaLabel='시험 출제';examsMenu.querySelector('.rail-tip').textContent='시험 출제'}
 if(profile.course){const {data:space}=await db.rpc('course_workspace',{c:profile.course});assignedPrefs=space?.settings||{};const order=assignedPrefs.sequence||[];if(order.length){const rank=id=>order.includes(id)?order.indexOf(id):order.length;lessons.sort((a,b)=>rank(a.id)-rank(b.id));$('lesson').replaceChildren(...lessons.map(l=>new Option(l.title,l.id)));$('lesson').value=lesson.id}}
 studioReady=true;await applyRoute()}
}catch{location.replace('./?v=entry4')}


const profileMenu = document.querySelector('.profile-switch');
if (profileMenu) {
  document.addEventListener('click', event => {
    if (!profileMenu.contains(event.target)) profileMenu.open = false;
  });
  profileMenu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      profileMenu.open = false;
      profileMenu.querySelector('summary').focus();
    }
  });
}
