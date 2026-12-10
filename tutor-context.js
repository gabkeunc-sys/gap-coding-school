const words = text => new Set(text.toLowerCase().match(/[a-z_][a-z_0-9]*|[가-힣]{2,}/g) || []);

export function notesFor(chapters, lessons) {
  const quizzes = new Map(lessons.map(lesson => [lesson.id, lesson]));
  return chapters.flatMap(chapter => chapter.examples.map((item, index) => {
    const id = item.quiz || item.lesson || chapter.id + '.' + (index + 1);
    const quiz = quizzes.get(id);
    const example = [item.code, '예제 입력', item.input || '(입력 없음)', '예제 출력', item.output].join('\n');
    const heading = chapter.title + ' · ' + item.heading;
    const body = [item.concept?.title, item.concept?.text, item.body].filter(Boolean).join("\n");
    return {id, chapterId:chapter.id, heading, body, example, hint:quiz?.hint || '',
      text:[heading, chapter.overview, body, example, quiz?.task || ''].join('\n')};
  }));
}

export function rankNotes(notes, query, currentId, similarities = []) {
  const terms = words(query);
  const ranked = notes.map((note, index) => {
    const tokens = words(note.text);
    const matches = [...terms].filter(term => tokens.has(term)).length;
    const lexical = matches / Math.max(1, Math.sqrt(terms.size * tokens.size));
    const score = (similarities[index] || 0) + lexical + (note.id === currentId ? 0.17 : 0);
    return {note, score};
  }).sort((a, b) => b.score - a.score);
  const own = ranked.find(hit => hit.note.id === currentId);
  return (own ? [own, ...ranked.filter(hit => hit !== own)] : ranked).slice(0, 2)
    .filter((hit, index, hits) => index === 0 || hit.score >= Math.max(0.25, hits[0].score * 0.78))
    .map(hit => hit.note);
}

export function runEvidence(lesson, draft, run) {
  if (!run || run.lesson !== lesson.id || run.code !== draft.code || run.stdin !== draft.stdin)
    return '현재 코드와 입력에 대한 실행 기록이 없습니다. 실행 버튼을 눌러 출력을 확인하세요.';
  if (run.submitted) return '제출 시 검사한 결과\n' + run.output.slice(0, 1200);
  const quote = value => JSON.stringify(value.slice(0, 240));
  const sample = lesson.cases.find(([input]) => input === draft.stdin);
  const parts = ['입력 ' + quote(draft.stdin) + '에서 ' + (run.ok ? '현재 코드의 실행 결과는 ' : '실행 오류는 ') + quote(run.output) + '입니다.'];
  if (run.ok && /^\s*(?:import re\s*\n)?\s*(\w+)\s*=\s*input\(\)\s*\n\s*print\(\s*\1\s*\)\s*$/.test(draft.code))
    parts.push('input()으로 읽은 문자열을 print()에 그대로 전달해 입력 문장 전체가 출력됩니다.');
  if (sample && run.ok) parts.push('문제에서 요구하는 출력은 ' + quote(sample[1]) + '입니다. ' + (run.output === sample[1] ? '현재 코드가 이 예제를 통과했습니다.' : '현재 코드는 이 예제를 통과하지 못했습니다.'));
  return parts.join(' ');
}

export function assistantText(generated) {
  if (typeof generated === 'string') return generated.trim();
  const message = Array.isArray(generated) ? generated.at(-1) : null;
  return message?.role === 'assistant' && typeof message.content === 'string' ? message.content.trim() : '';
}

export function usefulAnswer(answer, prompt, question) {
  const clean = text => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!answer || !clean(answer)) return false;
  return !clean(prompt).includes(clean(answer)) && !clean(answer).includes(clean(question))
    && !/(?:^|\n)\s*(?:질문|실행 결과|코드|user|system)\s*[:：]/i.test(answer);
}

export function localExplanation(answer, help) {
  const text = typeof answer === 'string' ? answer.trim() : '';
  const escaped = help.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const echo = new RegExp(`(?:질문\\s*[:：]\\s*)?["“「‘']?`+escaped.replace(/\\[.?]$/, '')+`[.?!。]?["”」’']?`, 'gu');
  const cleaned = text.replace(echo, '').trim();
  if (cleaned && usefulAnswer(cleaned, help.prompt, help.q)) return cleaned;
  return arithmeticExplanation(help) || '강의노트 보충 설명\n'+help.passages[0];
}

export function arithmeticExplanation(help) {
  const lines = help.code.split(/\r?\n/).map(line=>line.split('#')[0].trim()).filter(Boolean);
  const read = lines[0]?.match(/^(\w+)\s*=\s*int\(\s*input\(\s*\)\s*\)$/);
  const plus = lines[1]?.match(/^print\(\s*(\w+)\s*\+\s*(\d+)\s*\)$/);
  if (help.kind==='explain' && lines.length===2 && read && plus && read[1]===plus[1] && /^[+-]?\d{1,30}$/.test(help.stdin.trim()) && plus[2].length<=30) {
    const value=BigInt(help.stdin.trim()), increment=BigInt(plus[2]);
    return `int(input())이 입력을 정수 ${value}로 변환해 ${read[1]}에 저장합니다. ${lines[1]}에서 ${value}에 ${increment}을 더한 ${value+increment}을 출력합니다.`;
  }
  const pair = lines[1]?.match(/^print\(\s*(\w+)\s*\/\/\s*([1-9]\d*)\s*,\s*(\w+)\s*%\s*([1-9]\d*)\s*\)$/);
  if (help.kind==='explain' && lines.length===2 && read && pair && read[1]===pair[1] && read[1]===pair[3] && pair[2]===pair[4] && /^[+-]?\d{1,30}$/.test(help.stdin.trim()) && pair[2].length<=30) {
    const n=BigInt(help.stdin.trim()), d=BigInt(pair[2]);
    const remainder=(n%d+d)%d, quotient=(n-remainder)/d;
    return `${n} // ${d}의 몫은 ${quotient}이고 ${n} % ${d}의 나머지는 ${remainder}입니다. print()가 두 값을 공백으로 구분해 ${quotient} ${remainder}를 출력합니다.`;
  }
  return '';
}
