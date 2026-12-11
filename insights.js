import MarkdownIt from './assets/vendor/markdown-it-15.0.3.js';
const chartMarkdown = new MarkdownIt({html:false, breaks:false}).disable('image');
import {chartContext} from './chart-scenarios.js?v=chart6';
import {requestAnswer} from './external-api.js?v=modelChoice1';
const $=id=>document.getElementById(id);
const dayMs=86400000;
const dateKey=time=>new Date(time+9*3600000).toISOString().slice(0,10);
export const weekStart=()=>Date.parse(dateKey(Date.now())+'T00:00:00+09:00')-6*dayMs;
const phone=navigator.userAgentData?.mobile===true||/iPhone|iPod|Android.*Mobile|Windows Phone|Opera Mini/i.test(navigator.userAgent);
const charts=new Map();
let revision=0,worker=null,aggregates=null;
export function resetInsights(){
 revision++;worker?.terminate();worker=null;aggregates=null;
 for(const chart of charts.values())chart.destroy();
 charts.clear();
 const comparison=$('metric-comparison');
 if(comparison){comparison.hidden=true;$('comparison-values').textContent=''}
 for(const id of ['trend','distribution','mastery','tasks']){
  $('values-'+id).replaceChildren();$('empty-'+id).textContent='';
 }
 $('explainCharts').disabled=true;$('explainText').textContent='';
 $('explainStatus').textContent='학습 기록을 불러오는 중입니다.';
 $('insight-mode').textContent='';
}
export async function allRows(query){
 const rows=[];
 for(let start=0;;start+=500){
  const {data,error}=await query().range(start,start+499);
  if(error)throw error;
  rows.push(...data);if(data.length<500)return rows;
 }
}
function draw(id,type,labels,values,unit,empty){
 const target=$('plot-'+id);
 const list=$('values-'+id);
 labels.forEach((label,i)=>{const li=document.createElement('li');li.textContent=label+' · '+(values[i]==null?'미측정':values[i]+unit);list.append(li)});
 $('empty-'+id).textContent=empty||'';
 if(!window.Chart){$('empty-'+id).textContent+=' 차트 연결을 사용할 수 없습니다. 수치 보기를 열어 주세요.';return}
 const colors=['#c99c81','#eea646','#f6cf44','#339585'];
 const radar=type==='radar', ring=type==='doughnut';
 const options={responsive:true,maintainAspectRatio:false,animation:false,plugins:{legend:{display:ring,position:'bottom'},tooltip:{callbacks:{label:c=>String(labels[c.dataIndex])+': '+values[c.dataIndex]+unit}}}};
 const mobile=()=>matchMedia('(max-width:759px)').matches;
 function shortLabel(label){
  const letters=Array.from(String(label));
  return letters.length>8?[letters.slice(0,8).join(''),letters.slice(8,16).join('')+(letters.length>16?'…':'')]:label;
 }
 if(radar)options.scales={r:{min:0,max:100,ticks:{stepSize:25},pointLabels:{font:()=>({size:mobile()?12:10}),callback:label=>mobile()?shortLabel(label):label}}};
 else if(!ring)options.scales={y:{beginAtZero:true,...(type==='bar'?{max:100}:{}),ticks:{precision:0}}};
 if(id==='tasks')options.scales.x={ticks:{callback:function(value){
  const label=this.getLabelForValue(value);return mobile()?shortLabel(label):label;
 }}};
 charts.set(id,new window.Chart(target,{type,data:{labels,datasets:[{data:values,label:unit,borderColor:ring?'#fff':'#a45b0b',backgroundColor:ring?colors:radar?'rgba(242,170,41,.22)':'#f6b83c',pointRadius:4,borderWidth:2,spanGaps:false}]},options}));
}
export function renderInsights(db,lessons,attempts,records,start=weekStart(),options={}){
 resetInsights();
 if(options.comparison && $('metric-comparison')){
  const labels=['학습이해도','학업성취'],values=options.comparison,units=['%','점'];
  $('metric-comparison').hidden=false;
  $('comparison-values').textContent=labels.map((label,i)=>label+' '+(values[i]==null?'미측정':values[i]+units[i])).join(' · ');
  const metrics=$('phone-comparison');
  if(metrics){
   metrics.replaceChildren();
   labels.forEach((label,i)=>{
    const group=document.createElement('div'),name=document.createElement('dt'),value=document.createElement('dd');
    name.textContent=label;value.textContent=values[i]==null?'미측정':values[i]+units[i];group.append(name,value);metrics.append(group);
   });
  }
  if(window.Chart)charts.set('comparison',new window.Chart($('plot-comparison'),{
   type:'bar',data:{labels,datasets:[{data:values,backgroundColor:['#d79618','#28756b'],maxBarThickness:64}]},
   options:{responsive:true,maintainAspectRatio:false,animation:false,scales:{y:{min:0,max:100}},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>c.parsed.y+units[c.dataIndex]}}}}
  }));
 }
 const days=Array.from({length:options.days||7},(_,i)=>dateKey(start+i*dayMs));
 const counts=days.map(()=>0),sums=days.map(()=>0),bins=[0,0,0,0],byTask=new Map();
 for(const row of attempts){
  const idx=days.indexOf(dateKey(Date.parse(row.created_at)));if(idx<0)continue;
  counts[idx]++;const n=Number(row.score);sums[idx]+=n;bins[n===100?3:n>=80?2:n>=60?1:0]++;
  const value=byTask.get(row.lesson)||{sum:0,n:0};value.sum+=n;value.n++;byTask.set(row.lesson,value);
 }
 const concepts=[...new Set([...lessons.map(l=>l.unit),...records.filter(r=>r.metric==='mastery').map(r=>r.item)])];
 const scores=concepts.map(c=>{const group=records.filter(r=>r.metric==='mastery'&&r.item===c);return group.length?Math.round(group.reduce((s,r)=>s+Number(r.value),0)/group.length):null});
 const tasks=[...byTask.entries()].sort((a,b)=>b[1].n-a[1].n||a[0].localeCompare(b[0])).slice(0,6);
 const titles=tasks.map(([id])=>lessons.find(l=>l.id===id)?.title||id);
 const means=tasks.map(([,v])=>Math.round(v.sum/v.n));
 const empty=tasks.length?'':'조회 기간에 제출 기록이 없습니다.';
 draw('trend','line',days.map(d=>d.slice(5)),options.scoreTrend?counts.map((n,i)=>n?Math.round(sums[i]/n):null):counts,options.scoreTrend?'점':'건',empty);
 draw('distribution','doughnut',['60점 미만','60~79점','80~99점','100점'],bins,'건',empty);
 draw('mastery','radar',concepts,scores,'%',scores.every(v=>v==null)?'아직 측정된 개념이 없습니다.':'');
 draw('tasks','bar',titles,means,'점',empty);
 aggregates={기간:days[0]+' ~ '+days.at(-1),일별제출:counts,점수구간별건수:bins,개념별숙달도:Object.fromEntries(concepts.map((c,i)=>[c,scores[i]]).filter(([,v])=>v!=null)),문제별평균:Object.fromEntries(titles.map((t,i)=>[t,means[i]]))};
 if(options.comparison)aggregates.전체기간비교=options.comparison;
 aggregates.점수구간=['60점 미만','60~79점','80~99점','100점'];
 if(options.scoreTrend)aggregates.일별평균점수=counts.map((n,i)=>n?Math.round(sums[i]/n):null);
 let picker=$('chart-mode');
 if(!picker){
  picker=document.createElement('select');picker.id='chart-mode';picker.setAttribute('aria-label','해설 방식');
  for(const [name,value] of [['로컬 Qwen','local'],['규칙기반','rule'],['외부 API','api']])picker.add(new Option(name,value));
  $('insight-mode').before(picker);
 }
 picker.value=(options.mobileApiOnly?.()||phone)?'api':options.getMode?.()||picker.value||'local';
 picker.disabled=phone;
 const label=()=>picker.value==='api'?'외부 API · '+(options.api?.()?.model||'모델 설정 필요'):picker.value==='local'?'로컬 Qwen · 상황 문서':'규칙기반 · 상황 문서';
 function refresh(){
  $('insight-mode').textContent=label();$('explainText').textContent='';
  $('explainStatus').textContent=picker.value==='api'?'생성 시 차트 집계값을 설정된 API로 전송합니다.':'';
  $('explainCharts').disabled=false;
 }
 picker.onchange=()=>{revision++;worker?.terminate();worker=null;options.setMode?.(picker.value);refresh()};
 refresh();
 $('explainCharts').onclick=()=>explain(picker.value,options.syncApi||options.api,label());
}
async function generateLocal(prompt,device,ticket){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('./ai-worker.js?v=chartmd7',import.meta.url),{type:'module'});worker=w;
  const finish=(fn,value)=>{w.terminate();if(worker===w)worker=null;fn(value)};
  w.onerror=()=>finish(reject,new Error('모델 실행에 실패했습니다.'));
  w.onmessage=({data})=>{if(ticket!==revision)return;
   if(data.error)return finish(reject,new Error(data.error));
   if(data.status)$('explainStatus').textContent='로컬 '+device+' · '+data.status+(data.percent==null?'':' '+data.percent+'%');
   if(data.ready){$('explainStatus').textContent='로컬 '+device+' · 차트 해설 생성 중';w.postMessage({prompt,task:'dashboard'})}
   if(typeof data.answer==='string')finish(resolve,data.answer);
  };
  w.postMessage({prepare:true,device});
 });
}
async function explain(mode,loadSettings,label){
 const ticket=revision,button=$('explainCharts'),out=$('explainText');
 button.disabled=true;out.textContent='';$('insight-mode').textContent=label;
 try{
 const {facts,documents}=chartContext(aggregates);
 const instruction="차트 집계값을 근거로 한국어 Markdown 해설을 작성하세요. '학습 현황', '결과 해석', '다음 실습' 세 소제목(###)을 사용하세요. 학습 현황에서는 조회 기간의 제출 분포와 전체 기간 지표를 구분하고 단위를 붙이세요. 전체기간비교 배열의 첫 값은 학습이해도(%), 둘째 값은 학업성취도(점)입니다. 미측정(null)은 0점으로 해석하지 마세요. 결과 해석에서는 측정된 문제나 개념을 구체적으로 비교하고 각 수치가 학습에서 어떤 의미인지 설명하세요. 단일 관측으로 추세나 원인을 단정하거나 평균 점수로 오답률을 추정하지 마세요. 다음 실습에서는 근거가 있는 복습 대상, 실행할 행동, 개선 여부를 확인할 방법을 순서대로 제시하세요. 자료가 부족한 항목은 확인 가능한 범위만 설명하세요. 답변 전체를 코드 블록으로 감싸지 마세요.";
 const chart='차트 집계값\n'+JSON.stringify(aggregates);
  let answer;
  if(mode==='api'){
   $('explainStatus').textContent='계정 API 설정 확인 중';
   const settings=await loadSettings?.();
   if(ticket!==revision)return;
   if(!settings)throw Error('개인 설정에서 외부 API 모델과 키를 저장하세요.');
   label='외부 API · '+settings.model; $('insight-mode').textContent=label;
   $('explainStatus').textContent=settings.model+' · 생성 중';
   answer=await requestAnswer(settings,instruction+'\n'+chart);
  }else if(mode==='rule'){
   answer=[...facts,...documents.map(d=>d.title+' · '+d.explain+' '+d.next)].join('\n\n');
  }else{
   const prompt=instruction+' 다음 상황 문서에서 근거를 골라 차트 수치와 연결하세요.\n'+chart+'\n상황 문서\n'+JSON.stringify(documents);
   $('explainStatus').textContent='Qwen 준비 중';
   let gpu=false;try{gpu=!!(await navigator.gpu?.requestAdapter())}catch{}
   if(ticket!==revision)return;
   try{answer=await generateLocal(prompt,gpu?'GPU':'CPU',ticket)}catch(error){if(!gpu||ticket!==revision)throw error;answer=await generateLocal(prompt,'CPU',ticket)}
  }
  if(ticket!==revision)return;
  const body=document.createElement('div');
  if(mode==='rule')body.textContent=answer;
  else{
   body.className='chart-markdown';
   body.innerHTML=chartMarkdown.render(answer);
  }
  out.append(body);
  if(mode!=='api'){
   const source=document.createElement('small');source.textContent='적용 상황 · '+documents.map(d=>d.title).join(' / ');out.append(source);
  }
  $('explainStatus').textContent=label+' · 생성 완료';
 }catch(error){if(ticket===revision)$('explainStatus').textContent=error.message}
 finally{if(ticket===revision)button.disabled=false}
}
