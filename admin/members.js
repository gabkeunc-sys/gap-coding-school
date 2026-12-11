import {accountApi} from '../external-api.js?v=accountsync1';
import {openRounds} from '../exam-rounds.js?v=toolbar3';
import {openLectures} from './lectures.js?v=preview1';
import {db,isAdmin} from '../access.js';
import {showIdentity} from '../identity.js';
import {renderInsights, resetInsights, allRows, weekStart} from '../insights.js?v=chartFooter1';

const $=id=>document.getElementById(id);
let page=1, focusRow, focusScroll=0, person, action, version=0, chartLoad, currentUser;
const run=fn=>async(...args)=>{try{await fn(...args)}catch(error){$('msg').textContent=error.message}};
async function api(action, fields={}) {
  const {data,error}=await db.functions.invoke('school-admin',{body:{action,...fields}});
  if(error){let message;try{message=(await error.context.json()).error}catch{}throw Error(message||error.message)}
  return data;
}
function button(text, fn){
  const b=document.createElement('button');
  b.type='button'; b.textContent=text; b.onclick=run(fn); return b;
}
function field(label,name,value='',type='text'){
  const wrap=document.createElement('label'), input=document.createElement('input');
  wrap.textContent=label; input.name=name; input.type=type; input.value=value;
  input.required=name!=='course';
  if(type==='password'){input.autocomplete='new-password'; input.minLength=8}
  if(name==='username')input.pattern='[a-zA-Z0-9_]{3,32}';
  wrap.append(input);$('fields').append(wrap);
}
function edit(kind,member){
  person=member; action=kind;$('action').dataset.kind=kind;
  const names={add:'회원 추가',edit:'회원정보 수정',password:'비밀번호 변경',delete:'회원 삭제'};
  $('title').textContent=names[kind]+(member?' · '+member.username:'');
  $('fields').replaceChildren();$('error').textContent='';
  if(kind==='add'){field('아이디','username');field('초기 비밀번호','password','','password')}
  if(kind==='edit'){
    $('fields').append(element('p',member.username+' · '+roleNames[member.role],'edit-identity'));
    field('표시 이름','name',member.display_name);field('과정','course',member.course)}
  if(kind==='password'){field('새 비밀번호','password','','password');field('새 비밀번호 확인','confirm','','password')}
  if(kind==='delete'){
    const notice=document.createElement('p');
    notice.textContent=member.display_name+' 회원의 계정, 실습 코드, 제출·성적 및 시험 응시 기록이 함께 삭제됩니다.';
    $('fields').append(notice);field('삭제할 아이디를 입력하세요','confirm');
  }
  $('save').textContent=kind==='delete'?'회원 삭제':'저장';$('action').showModal();
}
$('form').onsubmit=async event=>{
  event.preventDefault();const values=Object.fromEntries(new FormData(event.target));
  if(action==='password'&&values.password!==values.confirm){$('error').textContent='비밀번호가 일치하지 않습니다.';return}
  if(action==='delete'&&values.confirm!==person.username){$('error').textContent='대상 아이디를 정확히 입력하세요.';return}
  delete values.confirm;$('save').disabled=$('cancel').disabled=true;
  try{
    await api(action,{...values,id:person?.id});
    $('action').close();$('fields').replaceChildren();
    $('msg').textContent=action==='delete'?'회원을 삭제했습니다.':'저장했습니다.';
    if(action==='edit'&&person.id===currentUser.id)await showIdentity(db,currentUser,true);
    await refresh();
  }catch(e){($('action').open?$('error'):$('msg')).textContent=e.message}
  finally{$('save').disabled=$('cancel').disabled=false}
};
$('action').oncancel=e=>{if($('save').disabled)e.preventDefault()};
$('action').onclose=()=>$('fields').replaceChildren();
$('cancel').onclick=()=>$('action').close();
$('new').onclick=()=>edit('add');
const roleNames={admin:'관리자',professor:'교수회원',student:'학생회원'};
function element(tag,text,cls){
  const el=document.createElement(tag);
  el.textContent=text;if(cls)el.className=cls;
  return el;
}
function memberRow(member){
  const row=element('article','','directory-row directory-grid');
  const name=button(member.display_name||member.username,()=>edit('edit',member));
  name.className='name-link';name.setAttribute('aria-label',(member.display_name||member.username)+' 회원정보 수정');
  const identity=element('div','','member-identity');
  identity.append(name,element('small',member.username));
  const role=element('span',roleNames[member.role],'member-role');
  const course=element('span',member.course||'미배정','member-course');
  const stats=button('성적 분석',()=>{focusRow=stats;focusScroll=$('panel').scrollTop;person=member;return analyze()});
  stats.className='stats-link';
  stats.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 3v14h14M7 13V9m4 4V5m4 8v-3"/></svg>');
  const menu=element('details','','member-more'),summary=element('summary','⋯');
  summary.setAttribute('aria-label',member.username+' 더보기');
  const actions=element('div','','more-actions');
  const item=(text,kind)=>button(text,()=>{menu.open=false;summary.focus();edit(kind,member)});
  actions.append(item('비밀번호 변경','password'));
  if(member.role!=='admin')actions.append(item('회원 삭제','delete'));
  menu.append(summary,actions);row.append(identity,role,course,stats,menu);
  return row;
}
function closeMenus(except){
  for(const menu of $('rows').querySelectorAll('details[open]'))if(menu!==except)menu.open=false;
}
document.addEventListener('click',event=>closeMenus(event.target.closest('.member-more')));
$('rows').addEventListener('keydown',event=>{
  const menu=event.target.closest('.member-more');
  if(menu && event.key==='Escape'){menu.open=false;menu.querySelector('summary').focus()}
});
let searchTimer;
function filterList(){
  clearTimeout(searchTimer);page=1;return refresh();
}
$('memberSearch').oninput=()=>{
  clearTimeout(searchTimer);
  searchTimer=setTimeout(()=>{if(!$('directory').hidden)filterList()},180);
};
$('courseFilter').onchange=$('roleFilter').onchange=filterList;
async function refresh(){
  const ticket=++version;
  const search=$('memberSearch').value.trim(),role=$('roleFilter').value,course=$('courseFilter').value;
  const notice=$('memberNotice');
  $('prev').disabled=$('next').disabled=true;notice.textContent='조회 중…';
  try{
    const {data,error}=await db.rpc('member_directory',{search_term:search,role_filter:role,course_filter:course,page_no:page});
    if(ticket!==version)return;
    if(error)throw error;
    page=data.page;
    $('memberCount').textContent=data.total+'명';
    $('courseFilter').replaceChildren(new Option('전체 과정',''),...data.courses.map(c=>new Option(c,c)));
    if(course&&!data.courses.includes(course))$('courseFilter').add(new Option(course,course));
    $('courseFilter').value=course;
    $('rows').replaceChildren(...data.members.map(memberRow));
    notice.replaceChildren();
    if(!data.matches){
      notice.textContent=data.total?'검색 결과가 없습니다. ':'등록된 회원이 없습니다.';
      if(search||role||course)notice.append(button('검색 조건 초기화',()=>{
        for(const id of ['memberSearch','roleFilter','courseFilter'])$(id).value='';
        return filterList();
      }));
    }
    const countLabel=search||role||course?'검색 결과 ':'전체 ';
    $('rangeLabel').textContent=countLabel+data.matches+'명'+(data.matches?' 중 '+((page-1)*25+1)+'–'+Math.min(page*25,data.matches)+'명':'');
    $('prev').disabled=page<=1;$('next').disabled=page*25>=data.matches;
    $('page').textContent=page+' / '+Math.max(1,Math.ceil(data.matches/25));
  }catch(error){
    if(ticket!==version)return;
    $('rows').replaceChildren();$('rangeLabel').textContent=$('page').textContent='';
    notice.textContent='회원 목록을 불러오지 못했습니다. ';notice.append(button('다시 시도',refresh));
  }
}
function loadCharts(){
  chartLoad??=new Promise(resolve=>{
    const chart=document.createElement('script');chart.src='https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.js';
    chart.integrity='sha384-4W8gMhOYqk0FPg9sAMkb3g/P2fXtzbUyDUUgMlA1EEig8z/U/13EYUjErc1H382b';chart.crossOrigin='anonymous';
    chart.onload=chart.onerror=resolve;document.head.append(chart);
  });
  return chartLoad;
}
function list(){
  version++;resetInsights();$('msg').textContent='';$('analysis').hidden=true;$('directory').hidden=false;$('adminPlace').textContent='회원관리';
  focusRow?.focus({preventScroll:true});$('panel').scrollTo(0,focusScroll);
}
async function analyze(){
  const ticket=++version, id=person.id, days=Number($('period').value);
  const start=weekStart()-(days-7)*86400000;
  $('directory').hidden=true;$('analysis').hidden=false;$('adminPlace').textContent='성적 분석';$('person').textContent=(person.display_name||person.username)+' · 성적 분석';
  resetInsights();$('panel').scrollTo(0,0);
  loadCharts();
  const [lessons,attempts,records]=await Promise.all([fetch('../lessons.json').then(r=>r.json()),
    allRows(()=>db.from('python_submissions').select('id,lesson,score,created_at').eq('member_id',id).gte('created_at',new Date(start).toISOString()).order('id')),
    allRows(()=>db.from('current_achievements').select('id,metric,item,value').eq('member_id',id).eq('metric','mastery').order('id')),chartLoad]);
  const api=accountApi(db,currentUser.id);
  try { await api.sync(); } catch (error) { $('msg').textContent=error.message; }
  if(ticket===version)renderInsights(db,lessons,attempts,records,start,{days,scoreTrend:true,api:api.read,syncApi:api.sync});
}
$('period').onchange=run(analyze);$('back').onclick=list;
$('directoryLink').onclick=()=>{if(location.hash==='#/members')run(route)()};
$('prev').onclick=run(()=>{page--;return refresh()});$('next').onclick=run(()=>{page++;return refresh()});
$('defaultDays').value=$('period').value=localStorage.getItem('gap:admin:days')==='30'?'30':'7';
$('settings').onclick=()=>$('preferences').showModal();
$('defaultDays').onchange=()=>localStorage.setItem('gap:admin:days',$('defaultDays').value);
$('logout').onclick=run(async()=>{const {error}=await db.auth.signOut();if(error)throw error;location.replace('../?v=entry4')});
async function init(){
  const {data,error}=await db.auth.getUser();
  if(!data.user){if(error && error.name!=='AuthSessionMissingError')throw error;location.replace('../?v=entry4');return}
  currentUser=data.user;
  if(!await isAdmin(currentUser)){location.replace('../practice.html#/practice');return}
  await showIdentity(db,currentUser,true);
  $('logout').hidden=$('settings').hidden=$('panel').hidden=false;
  window.addEventListener('hashchange',run(route));await route();
  await window.codingBoyReady;
  $('gate').remove();
}
init().catch(e=>{$('gate')?.remove();$('msg').textContent=e.message+' ';$('msg').append(button('다시 시도',()=>location.reload()))});

let joinChart;
async function route(){
  const directory=location.hash==='#/members';
  const logs=location.hash==='#/security/logs';
  const security=logs||location.hash==='#/security';
  const notes=location.hash==='#/notes';
  $('lectureAdmin').hidden=!notes;
  const questions=location.hash==='#/questions';
  document.title=(questions?'시험 출제':directory?'회원관리':notes?'강의노트 관리':security?'보안':'회원 현황')+' | GAP CODING';
  $('examAuthor').hidden=!questions;
  const overview=!directory&&!security&&!notes&&!questions;
  if(overview && location.hash!=='#/overview')history.replaceState(null,'','#/overview');
  joinChart?.destroy();joinChart=null;
  for(const [id,active] of Object.entries({overviewLink:overview,notesLink:notes,examLink:questions,directoryLink:directory,securityLink:security,summaryTab:security&&!logs,logsTab:logs})){
    $(id).setAttribute('aria-current',active?'page':'false');
  }
  $('overview').hidden=!overview;$('security').hidden=!security;
  $('securitySummary').hidden=!security||logs;$('loginHistory').hidden=!logs;
  if(directory){list();await refresh();return}
  const ticket=++version;
  resetInsights();$('msg').textContent='';$('directory').hidden=$('analysis').hidden=true;
  $('panel').scrollTo(0,0);
  if(questions){
    $('adminPlace').textContent='시험 출제';
    const {data,error}=await db.rpc('member_directory',{page_no:1});
    if(ticket===version)await openRounds($('examAuthor'),db,{admin:true,courses:data?.courses||[]});
    if(error && ticket===version)$('msg').textContent='배정 과정 조회 실패 · '+error.message;
    return;
  }
  if(notes){$('adminPlace').textContent='강의노트 관리';await openLectures(db);return}
  if(security){
    $('adminPlace').textContent=logs?'보안 · 접속 로그':'보안 · 접속 현황';
    if(logs)startHistory(ticket);else await showSecuritySummary(ticket);
    return;
  }
  $('adminPlace').textContent='회원 현황';$('overviewStatus').textContent='회원 현황을 불러오는 중입니다.';
  $('overviewData').hidden=true;$('panel').scrollTo(0,0);
  try{
    const members=await allRows(()=>db.from('school_members').select('user_id,course,joined_at').order('user_id'));
    if(ticket!==version)return;
    const end=weekStart()+6*86400000;
    const counts=Array(30).fill(0),courses=new Map();let unassigned=0;
    for(const member of members){
      const day=Math.floor((Date.parse(member.joined_at)-end)/86400000)+29;
      if(day>=0&&day<30)counts[day]++;
      const course=member.course?.trim();
      if(course)courses.set(course,(courses.get(course)||0)+1);else unassigned++;
    }
    const sum=xs=>xs.reduce((a,b)=>a+b,0);
    $('totalCount').textContent=members.length+'명';$('weekCount').textContent=sum(counts.slice(-7))+'명';
    $('monthCount').textContent=sum(counts)+'명';$('courseCount').textContent=courses.size+'개';
    const rows=[...courses].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'ko'));
    if(unassigned)rows.push(['과정 미지정',unassigned]);
    $('courseList').replaceChildren();
    for(const [course,count] of rows){
      const term=document.createElement('dt'),value=document.createElement('dd');
      term.textContent=course;value.textContent=count+'명';$('courseList').append(term,value);
    }
    if(!rows.length)$('courseList').textContent='등록된 회원이 없습니다.';
    const labels=counts.map((_,i)=>new Date(end+(i-29)*86400000+9*3600000).toISOString().slice(5,10));
    $('joinNote').textContent='최근 30일 동안 '+sum(counts)+'명이 가입했습니다.';
    $('overviewData').hidden=false;$('overviewStatus').textContent='';
    await loadCharts();
    if(ticket!==version)return;
    if(window.Chart)joinChart=new Chart($('joinPlot'),{type:'bar',data:{labels,datasets:[{label:'신규 가입(명)',data:counts,backgroundColor:'#e69a17',borderRadius:3}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,ticks:{precision:0}},x:{ticks:{maxTicksLimit:7}}}}});
    else $('joinNote').textContent+=' '+labels.map((label,i)=>label+' '+counts[i]+'명').join(' · ');
  }catch(error){
    if(ticket!==version)return;
    $('overviewStatus').textContent=error.message+' ';$('overviewStatus').append(button('다시 시도',route));
  }
}

const loginTime=new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function startHistory(ticket){
  const rows=$('loginRows'), status=$('loginStatus'), more=$('olderLogins');
  rows.replaceChildren();more.hidden=true;
  let cursor=null;
  async function load(){
    more.disabled=true;status.textContent='접속 기록을 불러오는 중입니다.';
    try{
      let query=db.from('school_logins').select('id,signed_in_at,school_members(display_name)')
        .order('signed_in_at',{ascending:false}).order('id',{ascending:false}).limit(21);
      if(cursor)query=query.or('signed_in_at.lt.'+cursor.signed_in_at+',and(signed_in_at.eq.'+cursor.signed_in_at+',id.lt.'+cursor.id+')');
      const {data,error}=await query;
      if(ticket!==version)return;
      if(error)throw error;
      for(const login of data.slice(0,20)){
        const row=rows.insertRow();
        row.insertCell().textContent=login.school_members?.display_name||'이름 미등록';
        row.insertCell().textContent=loginTime.format(new Date(login.signed_in_at));
        cursor=login;
      }
      status.textContent=rows.rows.length?'':'저장된 접속 기록이 없습니다.';
      more.hidden=data.length<=20;more.textContent='이전 기록 더 보기';
    }catch(error){
      if(ticket!==version)return;
      status.textContent='접속 기록을 불러오지 못했습니다.';more.hidden=false;more.textContent='다시 시도';
    }finally{if(ticket===version)more.disabled=false}
  }
  more.onclick=load;load();
}

async function showSecuritySummary(ticket){
  const status=$('securityStatus');
  $('securityData').hidden=true;status.textContent='접속 현황을 불러오는 중입니다.';
  try{
    const day=86400000, start=weekStart(), now=Date.now();
    const events=await allRows(()=>db.from('school_logins').select('member_id,signed_in_at')
      .gte('signed_in_at',new Date(start).toISOString()).lte('signed_in_at',new Date(now).toISOString()).order('id'));
    if(ticket!==version)return;
    const counts=Array(7).fill(0), users=new Set(), today=new Set();
    for(const event of events){
      const index=Math.floor((Date.parse(event.signed_in_at)-start)/day);
      if(index<0||index>6)continue;
      counts[index]++;users.add(event.member_id);
      if(index===6)today.add(event.member_id);
    }
    $('loginsToday').textContent=counts[6]+'회';$('usersToday').textContent=today.size+'명';
    $('loginsWeek').textContent=counts.reduce((sum,n)=>sum+n,0)+'회';$('usersWeek').textContent=users.size+'명';
    const labels=counts.map((_,i)=>new Date(start+i*day+9*3600000).toISOString().slice(5,10));
    $('securityValues').replaceChildren(...labels.map((date,i)=>{
      const item=document.createElement('li');item.textContent=date+' · '+counts[i]+'회';return item;
    }));
    $('securityData').hidden=false;status.textContent='';
    await loadCharts();if(ticket!==version)return;
    if(window.Chart)joinChart=new Chart($('securityPlot'),{type:'bar',data:{labels,datasets:[{label:'로그인 횟수',data:counts,backgroundColor:'#e69a17',borderRadius:4}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,ticks:{precision:0}}}}});
    else status.textContent='일별 집계는 수치 보기에서 확인할 수 있습니다.';
  }catch(error){
    if(ticket!==version)return;
    status.textContent='접속 현황을 불러오지 못했습니다. ';status.append(button('다시 시도',route));
  }
}
