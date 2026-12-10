import {renderLecture} from '../lecture-view.js';
import {imageField} from './image-field.js?v=preview1';
import {loadChapters} from '../lecture-chapters.js';

let ready;
export function openLectures(db) {
  if (!ready) ready = setup(db).catch(error => {
    document.getElementById('lectureStatus').textContent = '강의노트 조회 실패 · ' + error.message;
    ready = null;
  });
  return ready;
}

async function setup(db) {
  const el = id => document.getElementById(id);
  const picker = el('lectureSelect'), form = el('lectureForm'), examples = el('lectureExamples');
  const status = el('lectureStatus');
  status.textContent = '강의노트를 불러오는 중…';
  const [chapters, quizzes] = await Promise.all([
    loadChapters(db), fetch('../lessons.json?v=quiz1').then(r => r.json())
  ]);
  let chapter, dirty = false;
  const changed = () => {dirty = true;updatePreview()};
  let chapterImage;
  function readExamples() {
    return [...examples.children].map(box => {
      const value = key => box.querySelector('[name='+key+']').value;
      const [concept,example]=box.querySelectorAll('.lecture-image-field');
      return {image:example.previewImage(),heading:value('heading'),concept:{image:concept.previewImage(),title:value('conceptTitle'),text:value('conceptText')},
        body:value('body'),code:value('code'),input:value('input'),output:value('output'),quiz:value('quiz')};
    });
  }
  const quizMap = new Map(quizzes.map(quiz=>[quiz.id,quiz]));
  let frame;
  function updatePreview(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      renderLecture(el('lecture'),{title:form.elements.title.value,overview:form.elements.overview.value,
        image:chapterImage.previewImage(),examples:readExamples()},quizMap,(container,picture)=>{
          if (!picture?.src) return;
          const img=document.createElement('img');
          img.src=picture.src;img.alt=picture.alt || '강의노트 첨부 이미지';img.className='lecture-picture';
          container.append(img);
        },false);
    });
  }
  form.addEventListener('load', e=>{if(e.target.tagName==='IMG')updatePreview()},true);
  function addField(box, key, title, value, rows) {
    const label = document.createElement('label');
    label.textContent = title;
    const field = document.createElement(key === 'quiz' ? 'select' : rows ? 'textarea' : 'input');
    field.name = key;
    if (rows) field.rows = rows;
    if (key === 'quiz') {
      field.add(new Option('실습 선택', ''));
      for (const quiz of quizzes) field.add(new Option(quiz.title, quiz.id));
    }
    field.value = value ?? '';
    field.required = !['input','output'].includes(key);
    label.append(field);
    box.append(label);
    return field;
  }
  function addExample(item = {}) {
    const box = document.createElement('details'), summary = document.createElement('summary');
    const number = examples.children.length + 1;
    box.append(summary);
    const heading = addField(box,'heading','예제 제목',item.heading);
    const caption = () => {summary.textContent = '예제 ' + number + (heading.value ? ' · ' + heading.value : '')};
    caption();
    heading.oninput = caption;
    addField(box,'conceptTitle','개념 제목',item.concept?.title);
    addField(box,'conceptText','개념 설명',item.concept?.text,4);
    box.append(imageField(db,item.concept?.image,changed));
    addField(box,'body','예제 해설',item.body,3);
    box.append(imageField(db,item.image,changed));
    addField(box,'code','파이썬 코드',item.code,5);
    addField(box,'input','예제 입력',item.input,2);
    addField(box,'output','예제 출력',item.output,2);
    addField(box,'quiz','연결할 실습 퀴즈',item.quiz || item.lesson);
    examples.append(box);
    return box;
  }
  function edit(next) {
    chapter = next;
    picker.replaceChildren(...chapters.map(ch => new Option(ch.title,ch.id)));
    if (!chapters.includes(next)) picker.add(new Option('새 챕터',next.id));
    picker.value = next.id;
    form.elements.title.value = next.title;
    form.elements.overview.value = next.overview;
    form.querySelectorAll('.lecture-image-field').forEach(field=>field.dispose());
    chapterImage?.remove();
    chapterImage = imageField(db,next.image,changed);
    examples.before(chapterImage);
    examples.replaceChildren();
    next.examples.forEach(addExample);
    form.hidden = false;
    dirty = false;updatePreview();
    status.textContent = '';
  }
  const canSwitch = () => !dirty || window.confirm('저장하지 않은 변경 사항을 닫을까요?');
  picker.onchange = () => {
    const next = chapters.find(ch => ch.id === picker.value);
    if (next && canSwitch()) edit(next); else picker.value = chapter.id;
  };
  el('newChapter').onclick = () => {
    if (!canSwitch()) return;
    edit({id:crypto.randomUUID(),title:'',overview:'',revision:0,examples:Array.from({length:5},()=>({}))});
    examples.firstElementChild.open = true;
    form.elements.title.focus();
  };
  el('addExample').onclick = () => {dirty = true;const box = addExample();updatePreview();box.open = true;box.querySelector('input').focus()};
  form.oninput = changed;
  form.onchange = changed;
  form.addEventListener('invalid', event => {
    const box = event.target.closest('details');
    if (box) box.open = true;
  }, true);
  form.onsubmit = async event => {
    event.preventDefault();
    const items = readExamples();
    if (new Set(items.map(item=>item.quiz)).size !== items.length) {
      status.textContent = '같은 챕터의 각 예제에는 서로 다른 실습 퀴즈를 연결하세요.';return;
    }
    const content = {title:form.elements.title.value.trim(),overview:form.elements.overview.value.trim(),examples:items};
    const panel = el('lectureAdmin');
    panel.inert = true;
    status.textContent = '저장 중…';
    try {
      content.image = await chapterImage.persist();
      for (const [index,box] of [...examples.children].entries()) {
        const [conceptImage,exampleImage] = box.querySelectorAll('.lecture-image-field');
        items[index].concept.image = await conceptImage.persist();
        items[index].image = await exampleImage.persist();
      }
      const table = db.from('lecture_chapters');
      const query = chapter.revision
        ? table.update({content,revision:chapter.revision+1}).eq('id',chapter.id).eq('revision',chapter.revision)
        : table.insert({id:chapter.id,content});
      const {data,error} = await query.select('revision').maybeSingle();
      if (error || !data) throw Error(error?.code === '23505' || !error ? '다른 변경 사항이 저장되었습니다. 새로고침 후 다시 편집하세요.' : error.message);
      Object.assign(chapter,content,{revision:data.revision});
      if (!chapters.includes(chapter)) chapters.push(chapter);
      edit(chapter);
      status.textContent = '저장했습니다. 수업 화면을 다시 열면 반영됩니다.';
    } catch (error) {status.textContent = '저장 실패 · '+error.message}
    finally {panel.inert = false}
  };
  edit(chapters[0]);
}
