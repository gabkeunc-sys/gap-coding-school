import {imageField} from './admin/image-field.js?v=img1';
import {showImage} from './lecture-images.js?v=img1';
import {choiceNumber} from './exam-number.js?v=img1';

function add(parent,tag,text='',className='') {
  const node=document.createElement(tag);
  node.className=className;
  node.textContent=text;
  parent.append(node);
  return node;
}

export function materialEditor(parent,seed,onChange,db) {
  const label=add(parent,'label','제시 자료');
  const type=add(label,'select');
  for(const [value,text] of [['','없음'],['code','코드'],['passage','지문'],['image','이미지']]) type.add(new Option(text,value));
  type.value=seed?.type||'';
  const wrapper=add(parent,'label');
  const caption=add(wrapper,'span');
  const body=add(wrapper,'textarea');
  body.rows=5;
  body.value=seed?.text||'';
  const picker=imageField(db,seed?.type==='image'?seed:null,()=>sync(true),{bucket:'exam-images',caption:'제시 이미지'});
  parent.append(picker);
  function sync(notify) {
    const image=type.value==='image';
    wrapper.hidden=!type.value||image;
    picker.hidden=!image;
    caption.textContent=type.value==='code'?'코드':'지문';
    body.spellcheck=type.value!=='code';
    body.className=type.value==='code'?'paper-code-input':'';
    if(notify && image) onChange({type:'image',...picker.currentPicture()});
    else if(notify) onChange(type.value?{type:type.value,text:body.value}:null);
  }
  type.onchange=body.oninput=()=>sync(true);
  sync(false);
  return async () => {
    if(type.value!=='image') return type.value?{type:type.value,text:body.value}:null;
    const picture=await picker.persist();
    if(!picture) throw Error('제시 자료에 사용할 이미지를 선택하세요.');
    return {type:'image',...picture};
  };
}

export function renderItem(parent,q,number,{value=null,change=()=>{},readonly=false,db}={}) {
  const item=add(parent,'div','','paper-item');
  const heading=add(item,'h3','','paper-heading');
  const badge=add(heading,'span',String(number),'paper-number');
  badge.setAttribute('aria-label','문항 '+number);
  const prompt=add(heading,'span',q.prompt||'질문','paper-prompt');
  if(q.weight) add(heading,'small','['+q.weight+'점]');
  if(q.material?.type==='image'){
    const figure=add(item,'figure','','paper-image');
    if(q.material.src?.startsWith('blob:')){
      const img=add(figure,'img');img.alt=q.material.alt||'제시 이미지';img.src=q.material.src;
    }else if(q.material.path)showImage(db,figure,q.material,'exam-images','제시 이미지');
  }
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
    label.append(choiceNumber(index));
    add(label,'span',choice,'paper-option-text');
  });
}
