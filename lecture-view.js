export function renderLecture(root,chapter,exerciseById,appendImage,interactive=true){
 const $=id=>root.querySelector('#'+id);
 function node(tag,text){
   const element=document.createElement(tag);element.textContent=text;return element;
 }
 $('chapterTitle').textContent=chapter.title;
 $('chapterIntro').textContent=chapter.overview;
 $('chapterPictures').replaceChildren();
 appendImage($('chapterPictures'),chapter.image);
 const concepts=chapter.examples.map(({concept})=>{
   const section=document.createElement('section');
   section.append(node('h3',concept.title),node('p',concept.text));
   appendImage(section,concept.image);
   return section;
 });
 $('chapterConcepts').replaceChildren(...concepts);
 const blocks=chapter.examples.map((example,index)=>{
   const quiz=exerciseById.get(example.quiz||example.lesson);
   const section=document.createElement('section');section.className='lecture-example';if(quiz) section.id='note-'+quiz.id;
   section.append(node('h2','예제 '+(index+1)+' · '+example.heading),node('p',example.body));
   appendImage(section,example.image);
   section.append(node('pre',example.code));
   const io=document.createElement('dl');io.className='lecture-io';
   for(const [label,value] of [['예제 입력',example.input||'(입력 없음)'],['실행 결과',example.output]]){
     const box=document.createElement('div');box.append(node('dt',label),node('dd',value));io.append(box);
   }
   const exercise=document.createElement('section');exercise.className='lecture-quiz';
   const link=node(interactive?'a':'span','실습에서 풀기 →');
   if(quiz && interactive) link.href='#/practice/'+encodeURIComponent(quiz.id);
   exercise.append(node('h3','퀴즈 '+(index+1)),node('p',quiz?.task || ''),...(quiz?[link]:[]));
   section.append(io,exercise);return section;
 });
 $('chapterExamples').replaceChildren(...blocks);
}
