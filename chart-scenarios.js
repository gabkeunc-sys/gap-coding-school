// Rules and interpretation documents for the dashboard's measured indicators.
const scenarios = [
 {id:'no-practice', title:'기간 내 실습 제출 없음', applies:d=>d.total===0,
  explain:'이 기간에는 제출을 바탕으로 실습 수준을 판단할 수 없습니다.', next:'실습 한 개를 제출한 뒤 그래프에서 결과를 확인하세요.'},
 {id:'practice-recorded', title:'실습 제출 기록 있음', applies:d=>d.total>0,
  explain:'제출 건수에는 같은 실습을 반복한 기록도 포함됩니다.', next:'문제별 평균과 최근 제출 결과를 함께 살펴보세요.'},
 {id:'practice-spread', title:'실습별 결과 차이', applies:d=>d.tasks.length>=2 && d.tasks.at(-1)[1]-d.tasks[0][1]>=20,
  explain:'그래프에 표시된 실습의 최고 평균과 최저 평균 사이에 20점 이상 차이가 있습니다.', next:'평균이 낮은 실습부터 테스트 입력을 바꿔 다시 실행하세요.'},
 {id:'no-exam', title:'공개된 시험 성적 없음', applies:d=>d.comparison && d.comparison[1]==null,
  explain:'공개된 응시 결과가 없어 학업성취도는 미측정입니다.', next:'시험 결과가 공개되면 회차별 점수를 확인하세요.'},
 {id:'exam-only', title:'시험 결과만 측정됨', applies:d=>d.comparison && d.comparison[0]==null && d.comparison[1]!=null,
  explain:'시험 점수는 확인할 수 있고, 챕터 예시의 이해도를 계산할 제출 기록은 아직 없습니다.', next:'챕터 예시를 제출해 학습이해도 기록을 시작하세요.'},
 {id:'both', title:'실습과 시험 결과가 모두 측정됨', applies:d=>d.comparison && d.comparison.every(v=>v!=null),
  explain:'학습이해도는 제출한 챕터 예시의 현재 점수 평균이고, 학업성취도는 공개된 시험 점수의 평균입니다.', next:'실습은 예시별 제출 기록에서, 시험은 문항별 채점 결과에서 복습할 항목을 고르세요.'},
 {id:'no-evidence', title:'두 지표 모두 미측정', applies:d=>d.comparison && d.comparison.every(v=>v==null),
  explain:'챕터 예시와 시험 모두 계산에 사용할 결과가 없습니다.', next:'챕터 예시를 제출하면 학습이해도가 먼저 표시됩니다.'}
];

export function chartContext(graph){
 const tasks=Object.entries(graph.문제별평균).sort((a,b)=>a[1]-b[1]);
 const total=graph.일별제출.reduce((a,b)=>a+b,0);
 const comparison=graph.전체기간비교;
 const documents=scenarios.filter(s=>s.applies({total,tasks,comparison})).map(({id,title,explain,next})=>({id,title,explain,next}));
 const facts=[graph.기간+' 실습 제출 '+total+'건'];
 if(comparison)facts.push('전체 기간 학습이해도 '+(comparison[0]==null?'미측정':comparison[0]+'%')+' · 학업성취도 '+(comparison[1]==null?'미측정':comparison[1]+'점'));
 if(tasks.length)facts.push('표시된 실습 중 최저 평균 · '+tasks[0][0]+' '+tasks[0][1]+'점');
 return {facts,documents};
}
