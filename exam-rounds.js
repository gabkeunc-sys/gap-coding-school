import {materialEditor,renderItem} from './exam-paper.js?v=img1';
import {choiceNumber} from './exam-number.js?v=img1';

function node(parent,tag,text='',style='') {
  const n=document.createElement(tag);n.textContent=text;n.className=style;parent.append(n);return n;
}
function button(parent,text,act,style='') {
  const b=node(parent,'button',text,style);b.type='button';b.onclick=act;return b;
}
function field(parent,label,value,act,type='text'){
  const l=node(parent,'label',label);
  const n=node(l,type==='textarea'?'textarea':'input');
  if(type!=='textarea')n.type=type;
  n.value=value??'';n.oninput=()=>act(n.value);
  return n;
}
const title=r=>r.round_no+'회차 시험';
const total=items=>items.reduce((sum,q)=>sum+(Number(q.weight)||0),0);
const counts=items=>{const mc=items.filter(q=>q.kind==='객관식').length;return '객관식 '+mc+' · 주관식 '+(items.length-mc)};
function check(q){
  if(!q.prompt?.trim())return '질문 입력';
  if(!Number.isInteger(q.weight)||q.weight<1||q.weight>100)return '배점 입력 (1~100)';
  if(q.kind==='객관식'){
    if(q.choices.length!==4||q.choices.some(v=>!v.trim()))return '보기 입력';
    if(!Number.isInteger(q.key)||q.key<0||q.key>3)return '정답 선택';
  }else if(!q.answer?.trim())return '정답 입력';
  if(q.material?.type==='image'&&!q.material.path)return '이미지 첨부';
  if(q.material && q.material.type!=='image'&&!q.material.text?.trim())return '제시 자료 입력';
  return '';
}

export async function openRounds(root,db,{course='',courses=[],admin=false}={}){
  root.replaceChildren();
  const page=node(root,'div','','round-page');
  const main=node(page,'div');
  const message=node(page,'p','','round-message');message.setAttribute('role','status');
  const rpc=async(name,args)=>{const {error,data}=await db.rpc(name,args);if(error)throw Error(error.message);return data};
  const safe=fn=>async()=>{try{message.textContent='';await fn()}catch(e){message.textContent=e.message}};
  async function list(){
    main.replaceChildren();node(main,'h1','시험 출제');
    let query=db.from('exam_rounds').select('id,course,round_no,target,points,exam_id,items').order('round_no');
    if(!admin)query=query.eq('course',course);
    const {data:rows,error}=await query;if(error)throw Error(error.message);
    const names=[...new Set([...courses,...rows.map(r=>r.course),course].filter(Boolean))].sort();
    if(!course)course=names[0]||'';
    const bar=node(main,'div','','round-bar');
    if(admin){
      const label=node(bar,'label','과정');const pick=node(label,'select');
      for(const name of names)pick.add(new Option(name,name));
      pick.add(new Option('새 과정 입력',''));pick.value=course;
      const fresh=field(bar,'과정명','',v=>{course=v.trim();draw()});fresh.parentElement.hidden=!!course;
      pick.onchange=()=>{course=pick.value;fresh.parentElement.hidden=!!course;fresh.value='';draw()};
    }else node(bar,'strong',course||'담당 과정 미배정');
    const cards=node(main,'div');
    let published=[],results=[];
    if(rows.some(r=>r.exam_id)){
      for(const c of new Set(rows.filter(r=>r.exam_id).map(r=>r.course))){
        const ws=await rpc('course_workspace',{c});published.push(...ws.exams);results.push(...(ws.results||[]));
      }
    }
    function draw(){
      cards.replaceChildren();const current=rows.filter(r=>r.course===course);
      current.forEach(r=>{
        const card=node(cards,'article','','round-card');const info=node(card,'div');
        node(info,'h2',title(r));const exam=published.find(e=>e.id===r.exam_id);
        const items=exam?.questions||r.items;
        const state=!exam?'작성 중':Date.now()<Date.parse(exam.opens_at)?'응시 예정':Date.now()<Date.parse(exam.closes_at)?'응시 중':'마감';
        node(info,'p',state+' · '+items.length+(exam?'':'/'+r.target)+'문항 · '+counts(items));
        if(exam){
          const scores=results.filter(v=>v.exam_id===exam.id);
          node(info,'small',new Date(exam.opens_at).toLocaleString('ko-KR')+' ~ '+new Date(exam.closes_at).toLocaleString('ko-KR')+' · 제출 '+scores.length+'명');
          button(card,state==='마감'?'결과 조회':'시험지 조회',()=>{main.replaceChildren();node(main,'h1',title(r));button(main,'목록',safe(list));exam.questions.forEach((q,i)=>renderItem(main,q,i+1,{db,readonly:true}));if(state==='마감'){node(main,'h2','제출 결과');if(!scores.length)node(main,'p','제출 기록이 없습니다.');scores.forEach(s=>node(main,'p',s.name+' · '+s.score+'점'))}});
        }else button(card,'편집',safe(()=>load(r.id)),'primary');
      });
      const next=(current.at(-1)?.round_no||0)+1;
      const create=button(cards,'＋ '+next+'회차 시험 생성',safe(async()=>{const id=await rpc('round_create',{c:course,n:next});await load(id)}),'primary');create.disabled=!course;
    }
    draw();
  }
  async function load(id){
    const {data,error}=await db.from('exam_rounds').select('*').eq('id',id).single();if(error)throw Error(error.message);
    if(data.exam_id){await list();return}
    edit(data);
  }
  function edit(r){
    main.replaceChildren();let selected=Math.min(r.active_item,Math.max(0,r.items.length-1));
    let dirty=0,saved=0,queue=Promise.resolve(),timer,view='edit',closed=false;
    const head=node(main,'div','','round-top');const heading=node(head,'div');node(heading,'small',course);node(heading,'h1',title(r));
    const status=node(head,'span','저장됨');status.setAttribute('role','status');
    const actions=node(main,'div','','round-bar');
    const metrics=node(main,'p','','round-metrics');const work=node(main,'div');
    function pendingExit(e){if(saved!==dirty){e.preventDefault();e.returnValue=''}}
    function mark(){
      window.addEventListener('beforeunload',pendingExit);
      dirty++;status.textContent='저장 대기';clearTimeout(timer);
      timer=setTimeout(()=>flush().catch(e=>{status.textContent=e.message}),650);
      summary();
    }
    async function flush(){
      clearTimeout(timer);
      const write=async()=>{
        if(closed||saved===dirty)return;
        const snapshot=dirty;
        const qs=structuredClone(r.items);
        for(let i=0;i<qs.length;i++){
          const original=r.items[i],pending=images.get(original);
          if(pending){const material=await pending;qs[i].material=material;if(images.get(original)===pending){original.material=material;images.delete(original)}}
        }
        status.textContent='저장 중';
        r.revision=await rpc('round_save',{rid:r.id,rev:r.revision,qs,goal:r.target,marks:r.points,idx:selected,c:r.course});
        saved=snapshot;if(saved===dirty)window.removeEventListener('beforeunload',pendingExit);status.textContent=dirty===saved?'저장됨':'저장 대기';
      };
      queue=queue.catch(()=>{}).then(write);await queue;
    }
    const images=new WeakMap();
    function summary(){metrics.textContent=r.items.length+'/'+r.target+'문항 · '+counts(r.items)+' · 배점 '+total(r.items)+'/'+r.points+'점'}
    function action(text,fn,style){return button(actions,text,safe(fn),style)}
    action('회차 목록',async()=>{await flush();closed=true;course=r.course;await list()});
    const editButton=action('편집',()=>{view='edit';paint()});
    action('저장',()=>flush());
    action('시험지 미리보기',async()=>{await flush();view='preview';paint()});
    action('검수',async()=>{await flush();view='review';paint()});
    action('공개',async()=>{await flush();view='publish';paint()},'primary');
    function paint(){
      editButton.disabled=view==='edit';
      work.replaceChildren();summary();
      if(view!=='edit'){
        if(view==='preview'){r.items.forEach((q,i)=>renderItem(work,q,i+1,{db,readonly:true}));return}
        const problems=r.items.map(check);
        const countOK=r.items.length===r.target;
        const pointsOK=total(r.items)===r.points;
        const valid=countOK && pointsOK && !problems.some(Boolean);
        if(view==='review' || !valid){
          view='review';
          node(work,'h2','검수 결과');
          node(work,'p','문항 수 '+r.items.length+' / '+r.target+' · 총배점 '+total(r.items)+' / '+r.points+'점');
          if(!countOK||!pointsOK)node(work,'p','목표 문항 수와 총배점을 확인하세요.');
          problems.forEach((issue,i)=>{if(issue)button(work,(i+1)+'번 · '+issue,()=>{selected=i;view='edit';paint()})});
          if(valid)node(work,'p','전체 '+r.items.length+'문항 통과');
          return;
        }
        node(work,'h2','공개 일정');
        const form=node(work,'form','','round-schedule');
        const dates=['응시 시작','응시 마감','결과 공개'].map(label=>{const n=field(form,label,'',()=>{},'datetime-local');n.required=true;return n});
        const submit=node(form,'button','공개','primary');submit.type='submit';
        form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{const [op,cl,release_at]=dates.map(n=>new Date(n.value).toISOString());if(cl<=op||release_at<op)throw Error('응시 마감과 결과 공개 일시를 확인하세요.');await flush();await rpc('round_publish',{rid:r.id,rev:r.revision,op,cl,release_at});closed=true;await list()}catch(err){message.textContent=err.message;submit.disabled=false}};
        return;
      }
      const settings=node(work,'details');node(settings,'summary','회차 설정');
      if(admin){const c=field(settings,'과정명',r.course,()=>{});c.onchange=()=>{if(c.value.trim()){r.course=c.value.trim();heading.firstChild.textContent=r.course;mark()}else c.value=r.course}}
      for(const [label,key,max] of [['목표 문항 수','target',60],['목표 총점','points',6000]]){
        const n=field(settings,label,r[key],()=>{},'number');n.min=1;n.max=max;n.onchange=()=>{if(n.value&&n.checkValidity()){r[key]=Number(n.value);mark()}else n.value=r[key]};
      }
      const grid=node(work,'div','','round-grid');const nav=node(grid,'aside');node(nav,'h2','문항 순서');
      const buttons=[];
      r.items.forEach((q,i)=>{const b=button(nav,'',()=>{selected=i;mark();paint()});b.className='round-index';b.setAttribute('aria-current',i===selected?'true':'false');buttons.push(b)});
      function indexes(){r.items.forEach((q,i)=>{buttons[i].textContent=(i+1)+'. '+q.kind+' · '+(q.prompt||'질문 입력')})}
      indexes();
      for(const kind of ['객관식','주관식'])button(nav,kind+' 추가',()=>{if(r.items.length>=60){message.textContent='최대 60문항입니다.';return}r.items.push({kind,prompt:'',weight:5,explanation:'',...(kind==='객관식'?{choices:['','','',''],key:null}:{answer:''})});selected=r.items.length-1;mark();paint()});
      const q=r.items[selected];if(!q)return;
      const tabs=node(grid,'div','','round-tabs');grid.dataset.tab='input';
      for(const [key,text] of [['input','입력 화면'],['preview','출력 화면']])button(tabs,text,()=>{grid.dataset.tab=key});
      const form=node(grid,'section','','round-input');node(form,'h2',(selected+1)+'번 · '+q.kind);
      const preview=node(grid,'section','','round-output');node(preview,'h2','출력 화면');const sheet=node(preview,'div');
      function show(){sheet.replaceChildren();renderItem(sheet,q,selected+1,{db})}
      function update(key,v){q[key]=v;mark();indexes();show()}
      field(form,'질문',q.prompt,v=>update('prompt',v),'textarea');
      const read=materialEditor(form,q.material,m=>{
        images.delete(q);
        if(m?.src){const promise=read();images.set(q,promise);promise.catch(e=>{status.textContent=e.message})}
        update('material',m);
      },db);
      if(q.kind==='객관식'){
        q.choices.forEach((v,i)=>{const n=field(form,'',v,x=>{q.choices[i]=x;mark();show()});n.parentElement.prepend(choiceNumber(i))});
        const label=node(form,'label','정답');const pick=node(label,'select');pick.add(new Option('선택',''));q.choices.forEach((_,i)=>pick.add(new Option(String(i+1),String(i))));pick.value=q.key??'';pick.onchange=()=>update('key',pick.value===''?null:Number(pick.value));
      }else field(form,'정답',q.answer,v=>update('answer',v));
      field(form,'배점',q.weight,v=>update('weight',Number(v)),'number');
      field(form,'해설',q.explanation,v=>update('explanation',v),'textarea');
      const controls=node(form,'div','','round-bar');
      for(const [delta,text] of [[-1,'위로 이동'],[1,'아래로 이동']]){
        const next=selected+delta;button(controls,text,()=>{[r.items[selected],r.items[next]]=[r.items[next],q];selected=next;mark();paint()}).disabled=next<0||next>=r.items.length;
      }
      button(controls,'문항 제외',()=>{if(confirm((selected+1)+'번 문항을 이 회차에서 제외할까요?')){r.items.splice(selected,1);selected=Math.max(0,selected-1);mark();paint()}});
      show();
    }
    paint();
  }
  await safe(list)();
}
