import {notesFor, rankNotes, runEvidence, usefulAnswer} from './tutor-context.js?v=2';
import {similarities} from './tutor-search.js';
import {renderInsights,resetInsights} from './insights.js?v=4';
import {cachedModelFiles} from './model-cache.js';
import {coursePage} from './course-ui.js?v=2';
import {showIdentity} from './identity.js';
import {config} from './config.js';
const $=id=>document.getElementById(id);
const lessons=await fetch('./lessons.json').then(r=>r.json());
const phone=navigator.userAgentData?.mobile===true||/iPhone|iPod|Android.*Mobile|Windows Phone|Opera Mini/i.test(navigator.userAgent);
let db,user,lesson,assisted=false,python,port,timer,busy=false,ai,device='',ready=false,working=false,epoch=0;
let owner='guest',authReady=false,lastOutput='',saving=Promise.resolve(),pending=null;
let lastRun = null, activeHelp = null;
const key=(part,id=lesson.id)=>'gap-school:'+owner+':'+id+':'+part;
const note=text=>$('saveState').textContent=text;
const showState=text=>$('state').textContent=text;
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
 showNotes();$('lesson').value=selected.id;$('unit').textContent=selected.unit;$('title').textContent=selected.title;$('task').textContent=selected.task;
 $('sampleIn').textContent=selected.cases[0][0];$('sampleOut').textContent=selected.cases[0][1];
 const local=JSON.parse(localStorage.getItem(key('draft'))||'null');setCode(local?.code??selected.starter);$('stdin').value=local?.stdin??selected.cases[0][0];
 lastOutput='';$('output').textContent='실행 버튼을 누르면 결과가 표시됩니다.';assisted=!!localStorage.getItem(key('hint'));pending=null;$('chat').replaceChildren();note(user?'개인 학습 기록':'이 기기에 자동 저장');
 if(user){const uid=user.id,before=$('code').value,input=$('stdin').value;
 const {data}=await db.from('python_drafts').select('*').eq('member_id',uid).eq('lesson',id).maybeSingle();
 if(data&&lesson.id===id&&owner===uid&&before===$('code').value&&input===$('stdin').value&&(!local||data.updated_at>local.at)){setCode(data.code);$('stdin').value=data.stdin}}
}
for(const l of lessons)$('lesson').add(option(l.title,l.id));
$('lesson').onchange=()=>{persist();select($('lesson').value)};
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
function post(text){const p=document.createElement('p');p.textContent=text;$('chat').append(p);p.scrollIntoView({block:'nearest'})}
const modes=phone?[['외부 API','api']]:[['로컬 Qwen','local'],['규칙 기반','rule'],['외부 API','api']];
for(const [label,id] of modes)$('mode').add(option(label,id));
function locationLabel(){const m=$('mode').value;$('location').textContent=m==='local'?'로컬 '+(device||'검사 중'):m==='rule'?'규칙 기반 · 로컬':'외부 API · OpenAI';$('disclosure').hidden=m!=='api'}
function changeMode(){
 activeHelp=null;epoch++;ai?.terminate();ai=null;ready=false;working=false;$('ask').querySelector('button').disabled=false;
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
 if(data.ready){ready=true;$('download').textContent='로딩 완료';$('meter').hidden=true;$('fileState').textContent='';
 if(prompt){showState('로딩 완료 · 답변 생성 중');ai.postMessage({prompt})}
 else{working=false;$('ask').querySelector('button').disabled=false;showState('로딩 완료 · 질문 가능')}return}
 if(Object.hasOwn(data,'answer')){if(activeHelp)displayHelp(activeHelp,data.answer);activeHelp=null;working=false;$('ask').querySelector('button').disabled=false;showState('로딩 완료 · 질문 가능')}};
 showState('모델 캐시 확인 · 모델 준비 중');ai.postMessage({prepare:true,device})
}
function displayHelp(help, answer) {
 const valid = usefulAnswer(answer, help.prompt, help.q);
 let fallback = help.notes[0].body + ' ' + help.notes[0].hint;
 if (help.evidence.includes('IndentationError')) fallback = '오류가 난 줄과 바로 위 블록의 들여쓰기 깊이를 비교하세요. ' + fallback;
 if (help.evidence.includes('NameError')) fallback = '오류에 표시된 변수 이름과 정의한 이름을 비교하세요. ' + fallback;
 const body = valid ? answer.trim() : fallback;
 post([help.evidence, body, '근거 · ' + help.method + ' · ' + help.notes.map(n => n.heading).join(', ')].join('\n\n'));
}
async function ask(q){
 if(working||!q.trim())return;
 const current=lesson, snapshot=draft(), m=$('mode').value, ticket=epoch;
 const evidence=runEvidence(current,snapshot,lastRun);
 working=true;activeHelp={q};$('ask').querySelector('button').disabled=true;
 assisted=true;localStorage.setItem(key('hint'),'1');post(q);$('question').value='';
 const corpus=notesFor(lessons,noteContent);
 const query=[q,current.unit,current.title,snapshot.code.slice(0,400)].join(' ');
 let scores=[];
 if(!phone && m!=='rule'){
   showState('강의노트 의미 검색 중 · 첫 사용 시 임베딩 모델 준비');
   scores=await similarities(corpus.map(n=>n.text),query);
 }
 if(ticket!==epoch || lesson!==current)return;
 const notes=rankNotes(corpus,query,current.id,scores);
 const method=scores.length?'의미 검색':'단원·키워드 검색';
 const prompt=[
   '질문에 한국어로 답하세요. 질문을 반복하지 말고 이유와 다음 시도 한 가지를 설명하세요.',
   '문제: '+current.task,'작성 코드: '+snapshot.code.slice(0,3500),
   '확인한 실행 사실: '+evidence,'참고 강의노트: '+notes.map(n=>n.body+'\n'+n.example).join('\n'),
   '질문: '+q
 ].join('\n');
 activeHelp={q,prompt,notes,method,evidence};
 if(m==='rule'){displayHelp(activeHelp,'');activeHelp=null;working=false;$('ask').querySelector('button').disabled=false;return}
 if(m==='local'){if(!device)await detect(ticket);if(ticket!==epoch)return;if(!ready){prepare(prompt,ticket);return}showState('로딩 완료 · 답변 생성 중');ai.postMessage({prompt});return}
 try{if(!user)throw Error('외부 AI를 사용하려면 로그인하세요.');
 showState('답변 생성 중');const {data,error}=await db.functions.invoke('tutor',{body:{prompt}});
 if(error){let msg;try{msg=(await error.context.json()).error}catch{}throw Error(msg||'외부 API 연결 실패')}
 if(ticket===epoch){displayHelp(activeHelp,data.answer);activeHelp=null;$('location').textContent='외부 API · '+data.model;showState('준비 완료')}}
 catch(e){if(ticket===epoch){if(activeHelp)displayHelp(activeHelp,'');activeHelp=null;showState(e.message);$('question').value=q}}
 finally{if(ticket===epoch){working=false;$('ask').querySelector('button').disabled=false}}
}
$('download').onclick=()=>{if(working||ready||!device||$('mode').value!=='local')return;working=true;$('ask').querySelector('button').disabled=true;prepare(null,epoch)};
$('mode').onchange=changeMode;$('ask').onsubmit=e=>{e.preventDefault();ask($('question').value)};
function toggle(closed){$('practice').classList.toggle('help-folded',closed);$('expand').hidden=!closed;$('collapse').hidden=closed;}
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
const noteContent={"range":["반복 범위","range(start, stop)은 start부터 stop 바로 앞까지의 정수를 차례로 만듭니다. 합계를 반복문 밖에서 초기화하면 이전 회차의 값이 누적됩니다.","for i in range(2, 5):\n    print(i)"],"quantity":["입력과 정수 연산","input()은 문자열을 반환합니다. 수량 계산 전 int()로 변환하고, 곱셈 결과를 print()로 출력합니다.","price = int(\"12\")\nprint(price * 2)"],"label":["문자열 정규화","strip()은 양끝 공백을 없애고 upper()는 영문자를 대문자로 바꿉니다. 두 메서드는 새 문자열을 반환합니다.","code = \"  ab-7 \"\nprint(code.strip().upper())"],"threshold":["조건 분기","if 조건이 참이면 첫 블록이 실행됩니다. 기준값과 정확히 같은 입력을 넣어 경계 조건을 점검하세요.","weight = 3\nif weight >= 3:\n    print(\"대형\")"],"even":["나머지와 필터링","나머지 연산자 %로 배수를 판별합니다. 반복문 안에서 조건을 통과한 값만 합계에 더합니다.","for x in [3, 4, 6]:\n    if x % 3 == 0:\n        print(x)"],"function":["함수와 반환값","def로 계산에 이름을 붙입니다. return이 돌려준 값은 호출한 곳에서 다른 계산에 사용할 수 있습니다.","def twice(value):\n    return value * 2"],"list":["리스트 탐색","공백으로 구분한 입력은 split()으로 나눈 뒤 정수로 변환합니다. 숫자 목록에서는 max()로 가장 큰 값을 찾을 수 있습니다.","values = [2, 11, 5]\nprint(max(values))"],"dict":["키와 값","딕셔너리는 키마다 값을 보관합니다. get(key, 0)은 처음 등장한 키의 초기값을 지정할 때 유용합니다.","count = {}\ncount[\"A\"] = count.get(\"A\", 0) + 1"],"error":["예외 처리","정수로 읽을 수 없는 문자열을 int()에 전달하면 ValueError가 발생합니다. 처리할 예외를 except에 지정합니다.","try:\n    n = int(\"A\")\nexcept ValueError:\n    print(\"숫자가 필요합니다\")"],"file":["파일 읽기와 쓰기","with open(...) 블록이 끝나면 파일이 닫힙니다. 저장 후 다시 읽을 때는 읽기 모드로 새로 엽니다.","with open(\"memo.txt\", \"w\") as f:\n    f.write(\"hello\")"],"class":["객체의 상태","인스턴스의 속성은 self에 저장합니다. 메서드 안에서 속성을 읽거나 변경할 수 있습니다.","class Box:\n    def __init__(self, size):\n        self.size = size"],"regex":["패턴 검색","re.search()는 문자열에서 패턴과 일치하는 첫 구간을 찾습니다. 결과가 있을 때 group()으로 일치한 문자열을 꺼냅니다.","import re\nm = re.search(r\"[0-9]+\", \"A42\")\nif m:\n    print(m.group())"]};
function go(to){if(location.hash==='#/'+to)applyRoute();else location.hash='/'+to}
function showNotes(){
 const [title,body,example]=noteContent[lesson.id];$('noteHeading').textContent=title;$('noteBody').textContent=body;$('noteExample').textContent=example;
}
function focusPanel(target){
 if(target==='ask')toggle(false);
 const el=$(target==='ask'?'question':target==='notes'?'lesson':'code');
 if(target==='notes')document.querySelector('.inline-note').open=true;
 el.focus({preventScroll:true});
 if(matchMedia('(max-width:759px)').matches)el.scrollIntoView({block:'nearest'});
}
async function applyRoute(){
 if(!studioReady)return;
 let wanted=location.hash.slice(2);
 const teacher=memberProfile.member_kind==='professor'&&!adminMode;
 const initial='practice';

 if(!['notes','practice','ask','exams','grades','dashboard',...(teacher?['course','analysis','manage-exams']:[])].includes(wanted)){wanted=initial;history.replaceState(null,'','#/'+wanted)}
 const work=['notes','practice','ask'].includes(wanted),wasWork=['notes','practice','ask'].includes(currentView);
 const chartArea=document.querySelector('.insight-board');if(chartArea.parentElement!==$('dashboard'))$('dashboard').insertBefore(chartArea,$('records'));
 currentView=wanted;if(!work||!wasWork)closeLearning();
 const learning=['grades','dashboard'].includes(wanted);
 $('extra').hidden=learning||work;$('practice').hidden=!work;
 const labels={notes:'강의노트',practice:'실습',analysis:'수업 현황 분석',course:'수업 설정',exams:'시험',grades:'성적',dashboard:'대시보드','manage-exams':'시험·평가 설정'};
 $('place').textContent=work?'파이썬 실습실':labels[wanted];
 for(const b of document.querySelectorAll('[data-route]')){if(b.dataset.route===wanted||(wanted==='manage-exams'&&b.dataset.route==='exams'))b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
 if(learning){$('dashboard').querySelector('h2').textContent=wanted==='grades'?'내 성적':'내 대시보드';$('dashboard').querySelector('.insight-board').hidden=wanted==='grades';await showLearning();return}
 if(work){if(!wasWork)toggle(false);if(wasWork||wanted!=='practice')focusPanel(wanted);return}
 $('extraTitle').textContent=labels[wanted];$('extraContent').className='';
 await coursePage($('extraContent'),{db,course:memberProfile.course,lessons,view:wanted});
 if(wanted==='analysis'&&currentView==='analysis'&&memberProfile.course){const {data,error}=await db.rpc('course_insight',{c:memberProfile.course});if(currentView!=='analysis')return;if(error){const p=document.createElement('p');p.textContent=error.message;$('extraContent').append(p);return}chartArea.hidden=false;$('extraContent').append(chartArea);renderInsights(db,lessons,data.attempts,data.mastery)}
 
}
for(const b of document.querySelectorAll('[data-route]'))b.onclick=()=>{go(b.dataset.route==='exams'&&memberProfile.member_kind==='professor'&&!adminMode?'manage-exams':b.dataset.route)};
window.addEventListener('hashchange',applyRoute);
$('homeDash').onclick=()=>go('dashboard');$('close').onclick=()=>go('practice');
await select(localStorage.getItem('gap:last:guest'));changeMode();
try{const {createClient}=await import('https://esm.sh/@supabase/supabase-js@2.49.4');db=createClient(config.url,config.key);const {data}=await db.auth.getSession();const identity=data.session?.user;authReady=true;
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
