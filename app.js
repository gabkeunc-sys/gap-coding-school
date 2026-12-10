import {db} from './access.js';
import {notesFor, rankNotes, runEvidence, usefulAnswer} from './tutor-context.js?v=concepts1';
import {similarities} from './tutor-search.js?v=chapters1';
import {renderInsights,resetInsights} from './insights.js?v=4';
import {cachedModelFiles} from './model-cache.js';
import {coursePage} from './course-ui.js?v=2';
import {showIdentity} from './identity.js';
import {config} from './config.js';
const $=id=>document.getElementById(id);
const [lessons,chapters]=await Promise.all(['./lessons.json?v=quiz1','./assets/chapter-rag.json?v=concepts1'].map(url=>fetch(url).then(r=>r.json())));
const corpus=notesFor(chapters,lessons);
for(const [index,chapter] of chapters.entries()){
 $('chapterSelect').add(new Option((index+1)+'장 · '+chapter.title,chapter.id));
}
$('chapterSelect').onchange=()=>{
 showChapter($('chapterSelect').value);
 $('quizBrief').open=false;
 $('chapterSelect').closest('.brief').scrollTop=0;
};
$('returnNotes').onclick=()=>{
 const chapter=chapters.find(ch=>ch.examples.some(ex=>(ex.quiz||ex.lesson)===lesson.id));
 showChapter(chapter.id);go('notes');
 requestAnimationFrame(()=>document.getElementById('note-'+lesson.id)?.scrollIntoView({block:'start'}));
};
const exerciseById=new Map(lessons.map(ex=>[ex.id,ex]));
const phone=navigator.userAgentData?.mobile===true||/iPhone|iPod|Android.*Mobile|Windows Phone|Opera Mini/i.test(navigator.userAgent);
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
function lines(){ $('lines').textContent=$('code').value.split('\n').map((_,i)=>i+1).join('\n')}
function setCode(value){$('code').value=value;lines()}
function draft(){return {code:$('code').value,stdin:$('stdin').value}}
function remember(){const d={...draft(),at:new Date().toISOString()};localStorage.setItem(key('draft'),JSON.stringify(d));pending=null;return d}
function persist(){const d=remember();if(!user)return;const row={member_id:user.id,lesson:lesson.id,code:d.code,stdin:d.stdin,updated_at:d.at};
saving=saving.catch(()=>{}).then(async()=>{const {error}=await db.from('python_drafts').upsert(row);if(owner===row.member_id&&lesson.id===row.lesson)note(error?'이 기기에 저장됨 · 연결 후 다시 저장하세요.':'개인 기록에 저장됨')})}
async function select(id){
 if (activeHelp) changeMode();
 lastRun=null;
 const selected=lessons.find(l=>l.id===id)||lessons[0];lesson=selected;localStorage.setItem('gap:last:'+owner,selected.id);
 $('lesson').value=selected.id;$('unit').textContent=selected.unit;$('title').textContent=selected.title;$('task').textContent=selected.task;
 $('sampleIn').textContent=selected.cases[0][0];$('sampleOut').textContent=selected.cases[0][1];
 const local=JSON.parse(localStorage.getItem(key('draft'))||'null');setCode(local?.code??selected.starter);$('stdin').value=local?.stdin??selected.cases[0][0];
 lastOutput='';$('output').textContent='실행 버튼을 누르면 결과가 표시됩니다.';assisted=!!localStorage.getItem(key('hint'));pending=null;$('chat').replaceChildren();note(user?'개인 학습 기록':'이 기기에 자동 저장');
 if(user){const uid=user.id,before=$('code').value,input=$('stdin').value;
 const {data}=await db.from('python_drafts').select('*').eq('member_id',uid).eq('lesson',id).maybeSingle();
 if(data&&lesson.id===id&&owner===uid&&before===$('code').value&&input===$('stdin').value&&(!local||data.updated_at>local.at)){setCode(data.code);$('stdin').value=data.stdin}}
}
for(const l of lessons)$('lesson').add(option(l.title,l.id));
$('lesson').onchange=()=>{go('practice/'+$('lesson').value)};
$('code').oninput=()=>{lines();remember()};$('stdin').oninput=remember;
$('code').onblur=persist;$('stdin').onblur=persist;
$('code').onscroll=()=>$('lines').scrollTop=$('code').scrollTop;
$('code').onkeydown=e=>{if(e.key==='Tab'){e.preventDefault();const el=e.target;el.setRangeText('    ',el.selectionStart,el.selectionEnd,'end');el.dispatchEvent(new Event('input'))}if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('run').click()}};
function release(){clearTimeout(timer);port?.close();port=null;busy=false;$('run').disabled=false;$('submit').disabled=false;$('lesson').disabled=false;$('stop').hidden=true}
function stop(message){python?.remove();python=null;release();lastOutput=message;$('output').textContent=message}
$('stop').onclick=()=>stop('실행을 중지했습니다.');
function run(submit){
 if(busy)return;
 lastRun=null;
 if(submit&&!user){note('제출 기록을 저장하려면 로그인하세요.');return}
 const d=draft(),selected=lesson,uid=owner;
 busy=true;$('run').disabled=true;$('submit').disabled=true;$('lesson').disabled=true;$('stop').hidden=false;$('output').textContent='파이썬 실행기 준비 중…';
 const inputs=submit?selected.cases.map(c=>c[0]):[d.stdin];
 const attempt=pending??crypto.randomUUID();if(submit)pending=attempt;
 const dispatch=()=>{const channel=new MessageChannel();port=channel.port1;
 port.onmessage=async({data})=>{clearTimeout(timer);if(data.error){stop('실행기 오류 · '+data.error);return}
 const rows=data.outputs;
 lastOutput=submit?rows.map((r,i)=>'입력 '+inputs[i]+'  |  문제에서 요구하는 출력 '+selected.cases[i][1]+'  |  내 출력 '+r.text.trimEnd()).join('\n'):rows[0].text.trimEnd();
 lastRun={lesson:selected.id, ...d, submitted:submit, ok:rows[0].ok, output:lastOutput};
 $('output').textContent=lastOutput||'(출력 없음)';
 try{if(submit&&user?.id===uid){const results=rows.map(r=>r.ok?r.text.trimEnd():null);
 const {data:score,error}=await db.rpc('submit_python',{attempt,exercise:selected.id,source:d.code,results,used_hint:assisted});
 if(error)throw error;pending=null;note('제출 완료 · '+score+'점');persist()}}
 catch(e){note('제출 저장 실패 · 다시 제출하세요. '+e.message)}
 finally{release()}};
 python.contentWindow.postMessage({code:d.code,inputs},'*',[channel.port2]);$('output').textContent='실행 중…'};
 timer=setTimeout(()=>stop('실행 시간이 초과되었습니다. 코드를 확인하고 다시 실행하세요.'),90000);
 if(python){dispatch();return}
 const frame=document.createElement('iframe');frame.setAttribute('sandbox','allow-scripts');frame.hidden=true;
 const listen=e=>{if(e.source!==frame.contentWindow||!e.data?.runnerReady)return;window.removeEventListener('message',listen);if(python===frame&&busy)dispatch()};
 window.addEventListener('message',listen);python=frame;frame.src='./runner.html';document.body.append(frame)
}
$('run').onclick=()=>run(false);$('submit').onclick=()=>run(true);
function scrollChat(){const area=$('discussion');area.scrollTop=area.scrollHeight}
function post(text){const p=node('p',text);p.className='user-message';$('chat').append(p);scrollChat()}
const modes=phone?[['외부 API','api']]:[['로컬 Qwen','local'],['규칙 기반','rule'],['외부 API','api']];
for(const [label,id] of modes)$('mode').add(option(label,id));
function locationLabel(){const m=$('mode').value;$('location').textContent=m==='local'?'로컬 '+(device||'검사 중')+' · Qwen':m==='rule'?'규칙 기반 · 로컬':'외부 API · OpenAI';$('disclosure').hidden=m!=='api'}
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
 ai=new Worker('./ai-worker.js?v=rag1',{type:'module'});const current=ai;
 const fail=()=>{if(ticket!==epoch||current!==ai)return;ai.terminate();ai=null;ready=false;
 const pendingHelp=activeHelp;
 if(device==='GPU'){device='CPU';locationLabel();showState('CPU로 모델 준비 중');prepare(pendingHelp?.prompt || '',ticket);return}
 $('mode').value='rule';changeMode();if(pendingHelp)displayHelp(pendingHelp,'');showState('모델 로딩 실패 · 규칙 기반 도움 사용 중')};
 ai.onerror=fail;ai.onmessage=({data})=>{if(ticket!==epoch||current!==ai)return;
 if(data.error){fail();return}if(data.status){showState(data.status);$('fileState').textContent=data.file?[data.file,data.percent==null?'':data.percent+'%'].filter(Boolean).join(' · '):'';
 if(data.percent==null)$('meter').removeAttribute('value');else $('meter').value=data.percent;return}
 if(data.ready){ready=true;$('modelControls').hidden=true;$('download').textContent='로딩 완료';$('meter').hidden=true;$('fileState').textContent='';
 if(prompt){showState('로컬 '+device+'에서 답변 작성 중');ai.postMessage({prompt})}
 else{setWorking(false);showState('로딩 완료 · 질문 가능')}return}
 if(Object.hasOwn(data,'answer')){if(activeHelp)displayHelp(activeHelp,data.answer);activeHelp=null;setWorking(false);showState('로딩 완료 · 질문 가능')}};
 showState('모델 캐시 확인 · 모델 준비 중');ai.postMessage({prepare:true,device})
}
function displayHelp(help, answer) {
 const valid = usefulAnswer(answer, help.prompt, help.q);
 let fallback = help.notes[0].body + ' ' + help.notes[0].hint;
 if (help.evidence.includes('IndentationError')) fallback = '오류가 난 줄과 바로 위 블록의 들여쓰기 깊이를 비교하세요. ' + fallback;
 if (help.evidence.includes('NameError')) fallback = '오류에 표시된 변수 이름과 정의한 이름을 비교하세요. ' + fallback;
 const body = valid ? answer.trim() : fallback;
 const row=document.createElement('article');row.className='tutor-answer';
 const avatar=document.createElement('img');avatar.src='./assets/gap-logo.png';avatar.alt='';row.append(avatar);
 const content=document.createElement('div');row.append(content);
 content.append(node('pre',help.evidence));
 for(const part of body.split(/(```[\s\S]*?```)/g).filter(Boolean)){
   const fenced=part.startsWith('```');
   content.append(node(fenced?'pre':'p',fenced?part.slice(3,-3).replace(/^[a-zA-Z0-9_+-]*\n/,''):part.trim()));
 }
 for(const note of help.notes){
   const link=node('button','참고 강의노트 · '+note.heading);link.type='button';
   link.prepend($('sourceIcon').content.cloneNode(true));
   link.onclick=()=>{
     const chapter=chapters.find(ch=>ch.examples.some(ex=>(ex.quiz||ex.lesson)===note.id));
     if(!chapter)return;
     showChapter(chapter.id);
     document.getElementById('note-'+note.id)?.scrollIntoView({block:'start'});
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
async function ask(q){
 if(working||!q.trim())return;
 const current=lesson, snapshot=draft(), m=$('mode').value, ticket=epoch;
 const evidence=runEvidence(current,snapshot,lastRun);
 activeHelp={q};setWorking(true);
 assisted=true;localStorage.setItem(key('hint'),'1');post(q);$('question').value='';
 const chapter=chapters.find(ch=>ch.examples.some(ex=>(ex.quiz||ex.lesson)===current.id));
 const index=chapter.examples.findIndex(ex=>(ex.quiz||ex.lesson)===current.id);
 const item=chapter.examples[index];
 const explainRun=q==='현재 코드와 실행 결과를 설명해 주세요.';
 const anchor=current.id;
 const query=[q,explainRun?current.title:item.heading].join(' ');
 let scores=[];
 if(!phone && m!=='rule'){
   showState('관련 강의노트를 검색 중');
   scores=await similarities(corpus.map(n=>n.text),query);
 }
 if(ticket!==epoch || lesson!==current)return;
 const notes=rankNotes(corpus,query,anchor,scores);
 const method=scores.length?'의미 검색':'단원·키워드 검색';
 const prompt=[
   '질문에 한국어로 답하세요. 질문을 반복하지 말고 이유와 다음 시도 한 가지를 설명하세요.',
   '문제: '+current.task,'작성 코드: '+snapshot.code.slice(0,3500),
   '확인한 실행 사실: '+evidence,'참고 강의노트(예제 출력은 위 작성 코드의 실행 결과와 구분): '+notes.map(n=>n.heading+'\n'+n.body+'\n'+n.example).join('\n'),
   '질문: '+q
 ].join('\n');
 activeHelp={q,prompt,notes,method,evidence};
 if(m==='rule'){displayHelp(activeHelp,'');activeHelp=null;setWorking(false);return}
 if(m==='local'){if(!device)await detect(ticket);if(ticket!==epoch)return;if(!ready){prepare(prompt,ticket);return}showState('로컬 '+device+'에서 답변 작성 중');ai.postMessage({prompt});return}
 try{if(!user)throw Error('외부 AI를 사용하려면 로그인하세요.');
 showState('답변 생성 중');const {data,error}=await db.functions.invoke('tutor',{body:{prompt}});
 if(error){let msg;try{msg=(await error.context.json()).error}catch{}throw Error(msg||'외부 API 연결 실패')}
 if(ticket===epoch){setWorking(false);displayHelp(activeHelp,data.answer);activeHelp=null;$('location').textContent='외부 API · '+data.model;showState('준비 완료')}}
 catch(e){if(ticket===epoch){setWorking(false);if(activeHelp)displayHelp(activeHelp,'');activeHelp=null;showState(e.message);$('question').value=q}}
 finally{if(ticket===epoch)setWorking(false)}
}
$('quickHint').onclick=()=>ask('현재 실습 문제를 풀 다음 단계의 힌트를 주세요.');
$('quickExplain').onclick=()=>ask('현재 코드와 실행 결과를 설명해 주세요.');
$('download').onclick=()=>{if(working||ready||!device||$('mode').value!=='local')return;setWorking(true);prepare(null,epoch)};
$('mode').onchange=changeMode;$('ask').onsubmit=e=>{e.preventDefault();ask($('question').value)};
function toggle(closed){if(!closed){$('expand').classList.remove('unread');$('expand').ariaLabel='학습 도움 펼치기'}$('practice').classList.toggle('help-folded',closed);$('expand').hidden=!closed;$('collapse').hidden=closed;}
$('collapse').onclick=()=>toggle(true);$('expand').onclick=()=>toggle(false);$('explain').onclick=()=>{toggle(false);$('question').value='현재 코드와 실행 결과를 설명해 주세요.';$('question').focus()};
$('auth').onclick=async()=>{if(!user)return;await saving;const {error}=await db.auth.signOut();if(error){note(error.message);return}location.replace('./?screen=login-5')};
let learningVersion=0,memberProfile={},assignedPrefs={},adminMode=false,currentView='',studioReady=false;
function closeLearning(){learningVersion++;resetInsights();$('dashboard').hidden=true;document.body.classList.remove('learning-view');window.scrollTo(0,0)}
async function showLearning(){
 const version=++learningVersion;resetInsights();
 const list=$('records'), panel=$('dashboard');
 list.replaceChildren();panel.hidden=false;document.body.classList.add('learning-view');window.scrollTo(0,0);
 function add(tag,value,parent=list){const el=document.createElement(tag);el.textContent=value;parent.append(el);return el}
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
 if(version!==learningVersion)return;loading.remove();if(currentView!=='grades')renderInsights(db,lessons,attempts,state.data);
 const records=state.data,find=(metric,item)=>records.find(r=>r.metric===metric&&r.item===item)?.value;
 const name=id=>lessons.find(l=>l.id===id)?.title||id;
 const pct=Number(find('progress','python')??0);
 if(assignedPrefs.goal)add('p','과정 목표 · '+assignedPrefs.goal);if(assignedPrefs.pass_mark!=null)add('p','목표 성취 점수 · '+assignedPrefs.pass_mark+'점');add('h3','전체 진도 · '+pct+'%');const bar=add('progress','');bar.max=100;bar.value=pct;bar.setAttribute('aria-label','전체 진도');
 const completed=new Set(attempts.filter(r=>r.score===100).map(r=>r.lesson)).size;
 add('p','만점으로 해결한 문제 '+completed+' / '+lessons.length+'개 · 총 제출 '+attempts.length+'회');
 practiceButton(lesson.id,'이어서 풀기 · '+lesson.title);
 const next=find('recommendation','python');
 if(next){add('h3','다음 추천 문제');if(lessons.some(l=>l.id===next))practiceButton(next,name(next));else add('p',String(next))}
 const gradesMode=currentView==='grades';if(gradesMode){list.replaceChildren();const examGrades=add('div','');coursePage(examGrades,{db,course:memberProfile.course,lessons,view:'grades'})}add('h3','문제별 성적');const table=add('table',''),head=add('tr','',table);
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
 }catch(err){loading.textContent='학습 기록 조회 실패 · '+err.message}
}
function go(to){if(location.hash==='#/'+to)applyRoute();else location.hash='/'+to}
function node(tag,text){
 const el=document.createElement(tag);el.textContent=text;return el;
}
function showChapter(id){
 const chapter=chapters.find(ch=>ch.id===id)||chapters[0];
 $('chapterSelect').value=chapter.id;
 $('chapterTitle').textContent=chapter.title;
 $('chapterIntro').textContent=chapter.overview;
 const concepts=chapter.examples.map(({concept})=>{
   const section=document.createElement('section');
   section.append(node('h3',concept.title),node('p',concept.text));
   return section;
 });
 $('chapterConcepts').replaceChildren(...concepts);
 const blocks=chapter.examples.map((example,index)=>{
   const quiz=exerciseById.get(example.quiz||example.lesson);
   const section=document.createElement('section');section.className='lecture-example';section.id='note-'+quiz.id;
   section.append(node('h2','예제 '+(index+1)+' · '+example.heading),node('p',example.body),node('pre',example.code));
   const io=document.createElement('dl');io.className='lecture-io';
   for(const [label,value] of [['예제 입력',example.input||'(입력 없음)'],['실행 결과',example.output]]){
     const box=document.createElement('div');box.append(node('dt',label),node('dd',value));io.append(box);
   }
   const exercise=document.createElement('section');exercise.className='lecture-quiz';
   const link=node('a','실습에서 풀기 →');link.href='#/practice/'+encodeURIComponent(quiz.id);
   exercise.append(node('h3','퀴즈 '+(index+1)),node('p',quiz.task),link);
   section.append(io,exercise);return section;
 });
 $('chapterExamples').replaceChildren(...blocks);
}
function focusPanel(target){
 if(target==='ask')toggle(false);
 const el=$(target==='ask'?'question':'code');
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
 currentView=wanted;if(!work||!wasWork)closeLearning();
 const learning=['grades','dashboard'].includes(wanted);
 $('extra').hidden=learning||work;$('practice').hidden=!work;
 const labels={notes:'강의노트',practice:'실습',analysis:'수업 현황 분석',course:'수업 설정',exams:'시험',grades:'성적',dashboard:'대시보드','manage-exams':'시험·평가 설정'};
 $('place').textContent=work?'파이썬 실습실':labels[wanted];
 for(const b of document.querySelectorAll('[data-route]')){if(b.dataset.route===(work?'practice':wanted)||(wanted==='manage-exams'&&b.dataset.route==='exams'))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
 if(work){
   if(!$('chapterExamples').children.length || (wanted==='practice' && exerciseById.has(quizId))){
     const chapter=chapters.find(ch=>ch.examples.some(ex=>(ex.quiz||ex.lesson)===lesson.id))||chapters[0];
     if(!$('chapterExamples').children.length || $('chapterSelect').value!==chapter.id)showChapter(chapter.id);
   }
   if(wanted==='notes'){
     $('quizBrief').open=false;
     $('chapterSelect').focus({preventScroll:true});
     if(matchMedia('(max-width:759px)').matches)$('chapterSelect').scrollIntoView({block:'nearest'});
   }
   if(!wasWork)toggle(false);
   if(wanted!=='notes' && (wasWork||wanted==='ask'))focusPanel(wanted);
   return;
 }
 if(learning){$('dashboard').querySelector('h2').textContent=wanted==='grades'?'내 성적':'내 대시보드';$('dashboard').querySelector('.insight-board').hidden=wanted==='grades';await showLearning();return}
 $('extraTitle').textContent=labels[wanted];$('extraContent').className='';
 await coursePage($('extraContent'),{db,course:memberProfile.course,lessons,view:wanted});
 if(wanted==='analysis'&&currentView==='analysis'&&memberProfile.course){const {data,error}=await db.rpc('course_insight',{c:memberProfile.course});if(currentView!=='analysis')return;if(error){const p=document.createElement('p');p.textContent=error.message;$('extraContent').append(p);return}chartArea.hidden=false;$('extraContent').append(chartArea);renderInsights(db,lessons,data.attempts,data.mastery)}
 
}
for(const b of document.querySelectorAll('[data-route]'))b.onclick=()=>{go(b.dataset.route==='exams'&&memberProfile.member_kind==='professor'&&!adminMode?'manage-exams':b.dataset.route)};
window.addEventListener('hashchange',applyRoute);
$('homeDash').onclick=()=>go('dashboard');$('close').onclick=()=>go('practice');
await select(localStorage.getItem('gap:last:guest'));changeMode();
try{const {data}=await db.auth.getSession();const identity=data.session?.user;authReady=true;
 if(identity){const member=await db.rpc('is_joined_member');if(member.error)throw member.error;if(member.data&&identity.email?.endsWith('@accounts.gapcoding.invalid'))user=identity;else await db.auth.signOut()}

 if(!user){location.replace('./?screen=login-5');}else{owner=user.id;const {data:admin,error:roleError}=await db.from('school_admins').select('user_id').eq('user_id',user.id).maybeSingle();if(roleError)throw roleError;await showIdentity(db,user,Boolean(admin));$('admin').hidden=!admin;
 document.body.classList.remove('entry');
 let id=localStorage.getItem('gap:last:'+owner);if(!id){const {data}=await db.from('python_drafts').select('lesson').eq('member_id',owner).order('updated_at',{ascending:false}).limit(1);id=data?.[0]?.lesson}await select(id);adminMode=!!admin;
 const {data:profile,error:profileError}=await db.from('school_members').select('course,member_kind').eq('user_id',user.id).single();if(profileError)throw profileError;memberProfile=profile;
 
 const teacher=profile.member_kind==='professor'&&!adminMode;
 for(const k of ['course','analysis'])document.querySelector('[data-route="'+k+'"]').hidden=!teacher;
 if(teacher){const examsMenu=document.querySelector('[data-route="exams"]');examsMenu.title=examsMenu.ariaLabel='시험·평가 설정';examsMenu.querySelector('.rail-tip').textContent='시험·평가 설정'}
 if(profile.course){const {data:space}=await db.rpc('course_workspace',{c:profile.course});assignedPrefs=space?.settings||{};const order=assignedPrefs.sequence||[];if(order.length){const rank=id=>order.includes(id)?order.indexOf(id):order.length;lessons.sort((a,b)=>rank(a.id)-rank(b.id));$('lesson').replaceChildren(...lessons.map(l=>new Option(l.title,l.id)));$('lesson').value=lesson.id}}
 studioReady=true;await applyRoute()}
}catch{location.replace('./?screen=login-5')}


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
