import {choiceNumbers} from './exam-number.js?v=paper1';

function add(parent,tag,text='',className='') {
  const node=document.createElement(tag);
  node.className=className;
  node.textContent=text;
  parent.append(node);
  return node;
}

export function materialEditor(parent,seed,onChange) {
  const label=add(parent,'label','제시 자료');
  const type=add(label,'select');
  for(const [value,text] of [['','없음'],['code','코드'],['passage','지문']]) type.add(new Option(text,value));
  type.value=seed?.type||'';
  const wrapper=add(parent,'label');
  const caption=add(wrapper,'span');
  const body=add(wrapper,'textarea');
  body.rows=5;
  body.value=seed?.text||'';
  function sync(notify) {
    wrapper.hidden=!type.value;
    caption.textContent=type.value==='code'?'코드':'지문';
    body.spellcheck=type.value!=='code';
    body.className=type.value==='code'?'paper-code-input':'';
    if(notify) onChange(type.value?{type:type.value,text:body.value}:null);
  }
  type.onchange=body.oninput=()=>sync(true);
  sync(false);
}

export function renderItem(parent,q,number,{value=null,change=()=>{},readonly=false}={}) {
  const item=add(parent,'div','','paper-item');
  const heading=add(item,'h3','','paper-heading');
  const badge=add(heading,'span',String(number),'paper-number');
  badge.setAttribute('aria-label','문항 '+number);
  const prompt=add(heading,'span',q.prompt||'질문','paper-prompt');
  if(q.weight) add(heading,'small','['+q.weight+'점]');
  if(q.material?.text) add(item,q.material.type==='code'?'pre':'p',q.material.text,q.material.type==='code'?'paper-code':'paper-passage');
  const answers=add(item,'div','','paper-answers');
  if(q.kind==='주관식'){
    const label=add(answers,'label','','paper-short');
    add(label,'span','답');
    const input=add(label,'input');input.readOnly=readonly;input.value=value??'';input.oninput=()=>change(input.value);
    return;
  }
  answers.setAttribute('role','radiogroup');
  answers.setAttribute('aria-label',prompt.textContent);
  const name='paper-choice-'+crypto.randomUUID();
  (q.choices||[]).forEach((choice,index)=>{
    const label=add(answers,'label','','paper-option');
    const radio=add(label,'input');radio.type='radio';radio.name=name;radio.disabled=readonly;radio.checked=index===value;
    radio.onchange=()=>change(index);
    add(label,'span',choiceNumbers[index],'paper-letter');
    add(label,'span',choice,'paper-option-text');
  });
}
