import {questionNumber, choiceNumbers} from '../exam-number.js?v=numbering3';
function element(parent, tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  parent.append(node);
  return node;
}
function button(parent, label, action, primary = false) {
  const node = element(parent, 'button', label, primary ? 'primary' : '');
  node.type = 'button';
  node.onclick = action;
  return node;
}
function select(parent, label, options, value) {
  const field = element(parent, 'label', label);
  const node = element(field, 'select');
  for (const option of options) node.add(new Option(option, option));
  node.value = value;
  return node;
}
function field(parent, label, value, update, multiline = false) {
  const wrapper = element(parent, 'label', label);
  const node = element(wrapper, multiline ? 'textarea' : 'input');
  node.value = value ?? '';
  node.oninput = () => update(node.value);
  return node;
}
export function openBank(root, db) {
  if (root.dataset.started) return;
  root.dataset.started = 'true';
  let rows = [], query = '', kind = '전체 유형', status = '전체 상태';
  const composer = document.getElementById('bankComposer');
  async function list() {
    composer.hidden = false;
    root.replaceChildren();
    const head = element(root, 'div', '', 'bank-head');
    element(head, 'h1', '문제 출제');
    button(head, '＋ 문제 등록', () => edit(null), true);
    const filters = element(root, 'div', '', 'bank-filters');
    const search = field(filters, '문제 검색', query, value => { query = value; draw(); });
    search.placeholder = '제목 또는 챕터';
    const type = select(filters, '유형', ['전체 유형','객관식','주관식'], kind);
    const state = select(filters, '상태', ['전체 상태','작성 중','등록'], status);
    type.onchange = () => { kind = type.value; draw(); };
    state.onchange = () => { status = state.value; draw(); };
    const results = element(root,'div','문제를 불러오는 중…','bank-list');
    function draw() {
      results.replaceChildren();
      const items = rows.filter(({content:q,status:s}) => (kind==='전체 유형'||q.kind===kind) && (status==='전체 상태'||status===s) && [q.title,q.chapter].join(' ').includes(query.trim()));
      element(results,'h2','문제 목록 · '+items.length);
      if (!items.length) element(results,'p','표시할 문항이 없습니다.');
      for (const row of items) {
        const b = button(results,'',() => edit(row));
        b.className = 'bank-row';
        element(b,'span',row.content.kind,'bank-type');
        const name = element(b,'span');
        element(name,'strong',row.content.title);
        element(name,'small',row.content.chapter);
        element(b,'span',row.status+' ›');
      }
    }
    const response = await db.from('question_bank').select('*').order('id');
    if (response.error) { results.textContent = '문항 조회 실패 · '+response.error.message; button(results,'다시 조회',list); return; }
    rows = response.data;
    draw();
  }
  function edit(row) {
    composer.hidden = true;
    root.replaceChildren();
    const q = structuredClone(row?.content || {kind:'객관식',chapter:'',title:'',prompt:'',explanation:''});
    q.choices ??= ['','','','']; q.key ??= 0;
    q.answer ??= '';
    let dirty = false, busy = false;
    const head = element(root,'div','','bank-head');
    element(head,'h1',row?'문제 수정':'문제 등록');
    button(head,'목록',() => { if (!busy && (!dirty || confirm('저장하지 않은 내용을 닫을까요?'))) list(); });
    const tabs = element(root,'div','','bank-tabs');
    const grid = element(root,'div','','bank-grid');
    const form = element(grid,'section');
    const preview = element(grid,'section','','bank-preview');
    function tab(show) { grid.dataset.tab = show; }
    button(tabs,'입력 화면',()=>tab('input')); button(tabs,'출력 화면',()=>tab('preview')); tab('input');
    element(form,'h2','입력 화면');
    const change = (key,value) => { q[key]=value; changed(); };
    function changed() { dirty=true; message.textContent=''; renderPreview(); }
    const type = select(form,'유형',['객관식','주관식'],q.kind);
    type.onchange=()=>{q.kind=type.value; renderType(); changed();};
    field(form,'챕터',q.chapter,v=>change('chapter',v));
    field(form,'제목',q.title,v=>change('title',v));
    field(form,'문제',q.prompt,v=>change('prompt',v),true);
    const details = element(form,'div');
    field(form,'정답 해설',q.explanation,v=>change('explanation',v),true);
    const actions = element(root,'div','','bank-actions');
    const message = element(actions,'span');
    message.setAttribute('role','status');
    button(actions,'임시 저장',()=>save('작성 중'));
    button(actions,'등록 저장',()=>save('등록'),true);
    function renderType() {
      details.replaceChildren();
      if (q.kind==='객관식') {
        q.choices.forEach((v,i)=>field(details,choiceNumbers[i],v,s=>{q.choices[i]=s;changed();}));
        const key=select(details,'정답 번호',['1','2','3','4'],String(q.key+1));
        key.onchange=()=>change('key',Number(key.value)-1);
      } else {
        field(details,'정답',q.answer,v=>change('answer',v));
      }
    }
    function renderPreview() {
      preview.replaceChildren();
      element(preview,'h2','출력 화면');
      element(preview,'small',[q.chapter,q.kind].filter(Boolean).join(' · '));
      questionNumber(element(preview,'h3',q.title||'문제 제목'),1);
      element(preview,'p',q.prompt);
      if(q.kind==='객관식') {
        q.choices.forEach((v,i)=>{const label=element(preview,'label','','bank-option');const radio=element(label,'input'); radio.type='radio'; radio.name='preview-choice';label.append(choiceNumbers[i]+' '+v);});
      } else {
        const answer = field(preview,'답안','',()=>{});
        answer.placeholder='답을 입력하세요';
      }
    }
    function lock(value) {
      busy=value;
      for(const control of root.querySelectorAll('input,textarea,select,button')) control.disabled=value;
    }
    async function save(state){
      if(busy)return;
      try{
        if(!q.title.trim())throw Error('제목을 입력하세요.');
        if(state==='등록'){
          if(!q.chapter.trim()||!q.prompt.trim()||!q.explanation.trim())throw Error('챕터, 문제, 정답 해설을 입력하세요.');
          if(q.kind==='객관식'&&q.choices.some(v=>!v.trim()))throw Error('보기 네 개를 입력하세요.');
          if(q.kind==='주관식'&&!q.answer.trim())throw Error('정답을 입력하세요.');
        }
        lock(true);
        const content={...q};
        for(const k of (q.kind==='객관식'?['answer']:['choices','key'])) delete content[k];
        const bank=db.from('question_bank');
        const write=row?bank.update({content,status:state,revision:row.revision+1}).eq('id',row.id).eq('revision',row.revision):bank.insert({content,status:state});
        const {data,error}=await write.select('id').maybeSingle();
        if(error)throw Error(error.message);
        if(!data)throw Error('다른 변경 사항이 있습니다. 목록에서 다시 여세요.');
        dirty=false;await list();
      }catch(e){message.textContent=e.message;}finally{lock(false);}
    }
    renderType();renderPreview();
  }
  list();
}
