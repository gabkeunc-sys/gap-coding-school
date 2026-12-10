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
 $('insight-mode').textContent=phone?'모바일 · 외부 API 연결 대기':'로컬 Qwen · 이 브라우저에서 생성합니다.';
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
 if(radar)options.scales={r:{min:0,max:100,ticks:{stepSize:25},pointLabels:{font:{size:10}}}};
 else if(!ring)options.scales={y:{beginAtZero:true,...(type==='bar'?{max:100}:{}),ticks:{precision:0}}};
 charts.set(id,new window.Chart(target,{type,data:{labels,datasets:[{data:values,label:unit,borderColor:ring?'#fff':'#a45b0b',backgroundColor:ring?colors:radar?'rgba(242,170,41,.22)':'#f6b83c',pointRadius:4,borderWidth:2,spanGaps:false}]},options}));
}
export function renderInsights(db,lessons,attempts,records,start=weekStart(),options={}){
 resetInsights();
 if(options.comparison && $('metric-comparison')){
  const labels=['학습이해도','학업성취'],values=options.comparison,units=['%','점'];
  $('metric-comparison').hidden=false;
  $('comparison-values').textContent=labels.map((label,i)=>label+' '+(values[i]==null?'미측정':values[i]+units[i])).join(' · ');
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
 $('explainStatus').textContent=phone?'외부 API 연결 후 모바일 해설을 사용할 수 있습니다.':'해설을 생성할 수 있습니다.';$('explainCharts').disabled=phone;
 $('explainCharts').onclick=()=>explain();
 if(phone&&options.scoreTrend)$('explainStatus').textContent='모바일에서는 성적 차트를 조회할 수 있습니다. AI 해설은 데스크톱에서 실행합니다.';
}
async function generateLocal(prompt,device,ticket){
 return new Promise((resolve,reject)=>{
  const w=new Worker(new URL('./ai-worker.js?v=insight4',import.meta.url),{type:'module'});worker=w;
  const finish=(fn,value)=>{w.terminate();if(worker===w)worker=null;fn(value)};
  w.onerror=()=>finish(reject,new Error('모델 실행에 실패했습니다.'));
  w.onmessage=({data})=>{if(ticket!==revision)return;
   if(data.error)return finish(reject,new Error('모델을 불러오거나 해설을 생성하지 못했습니다.'));
   if(data.status)$('explainStatus').textContent='로컬 '+device+' · '+data.status+(data.percent==null?'':' '+data.percent+'%');
   if(data.ready){$('explainStatus').textContent='로컬 '+device+' · 차트 해설 생성 중';w.postMessage({prompt,task:'dashboard'})}
   if(Number.isInteger(data.choice))finish(resolve,data.choice);
  };
  w.postMessage({prepare:true,device});
 });
}
async function explain(){
 if(phone)return;
 const ticket=revision,button=$('explainCharts');button.disabled=true;$('explainText').textContent='';
 const counts=aggregates.일별제출,total=counts.reduce((a,b)=>a+b,0);
 const ranked=Object.entries(aggregates.문제별평균).sort((a,b)=>a[1]-b[1]);
 const concepts=Object.entries(aggregates.개념별숙달도).sort((a,b)=>a[1]-b[1]);
 const focus=ranked[0]?.[0];
 const facts=[aggregates.기간+' 기간 제출 '+total+'건 중 100점 제출은 '+aggregates.점수구간별건수[3]+'건입니다.'];
 if(focus)facts.push('차트에 표시된 문제 중 「'+focus+'」의 평균은 '+ranked[0][1]+'점입니다.');
 if(ranked.length>1)facts.push('「'+ranked.at(-1)[0]+'」의 평균은 '+ranked.at(-1)[1]+'점입니다.');
 if(concepts.length)facts.push('측정된 개념 중 「'+concepts[0][0]+'」의 평균 숙달도는 '+concepts[0][1]+'%입니다.');
 else facts.push('개념 숙달도는 아직 측정되지 않았습니다.');
 const choices=total?[
  focus?'「'+focus+'」의 예시 입력을 손으로 계산하고, 코드의 중간값과 비교해 보세요.':'최근 제출의 입력과 출력을 비교해 보세요.',
  concepts.length?'「'+concepts[0][0]+'」 개념을 사용한 코드를 한 줄씩 설명한 다음 같은 문제를 다시 풀어 보세요.':'문제에 사용한 개념을 한 문장으로 정리해 보세요.',
  '최근 문제를 힌트 없이 다시 풀고 새 제출 점수를 이전 결과와 비교해 보세요.'
 ]:['첫 문제를 실행하고 결과를 제출해 학습 기록을 시작하세요.','입출력 예시로 풀이를 점검한 뒤 첫 답안을 제출해 보세요.','익숙한 문제부터 한 번 제출해 이후 연습과 비교할 기준을 만들어 보세요.'];
 const prompt=facts.join(' ')+'\n다음 학습 행동 중 우선할 하나를 고르세요.\n'+choices.map((v,i)=>'ABC'[i]+'. '+v).join('\n');
 try{
  let answer;
  {
   $('explainStatus').textContent='로컬 모델 준비 중';
   let gpu=false;try{gpu=!!(await navigator.gpu?.requestAdapter())}catch{}
   if(ticket!==revision)return;
   let choice;try{choice=await generateLocal(prompt,gpu?'GPU':'CPU',ticket)}catch(e){if(!gpu||ticket!==revision)throw e;choice=await generateLocal(prompt,'CPU',ticket)}
   answer=facts.join(' ')+'\n\nQwen 추천 · '+choices[choice];
  }
  if(ticket!==revision)return;
  if(!answer?.trim())throw Error('빈 응답입니다. 다시 생성하세요.');
  $('explainText').textContent=answer;$('explainStatus').textContent=phone?'외부 API · 생성 완료':'로컬 Qwen · 생성 완료';
 }catch(e){if(ticket===revision)$('explainStatus').textContent=e.message}
 finally{if(ticket===revision)button.disabled=false}
}
