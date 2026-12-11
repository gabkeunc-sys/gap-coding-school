const formats = {
  chat: 'https://api.openai.com/v1/chat/completions',
  messages: 'https://api.anthropic.com/v1/messages',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
};

const modelChoices = {
  chat: ['gpt-4.1-mini'],
  messages: ['claude-haiku-5-5'],
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.5-flash']
};

function endpointFor(settings) {
  const url = new URL(settings.endpoint.replace('{model}', encodeURIComponent(settings.model)));
  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    throw Error('인증 정보가 없는 HTTPS 요청 주소를 입력하세요.');
  return url.href;
}

export function accountApi(db, userId) {
  const slot = 'gap:external-api:' + userId;
  let saved = null;
  let queue = Promise.resolve();
  function sync(operation = 'read', settings = null) {
    const pending = queue.then(async () => {
      const {data: auth, error: sessionError} = await db.auth.getSession();
      if (sessionError || auth.session?.user.id !== userId) {
        saved = null;
        throw Error('로그인 계정을 확인하세요.');
      }
      if (operation === 'read') {
        const legacy = localStorage.getItem(slot);
        if (legacy) {
          settings = JSON.parse(legacy);
          operation = 'import';
        }
      }
      const {data, error} = await db.rpc('account_api_settings', {operation, settings});
      if (error) throw Error('계정의 API 설정을 동기화하지 못했습니다.');
      saved = data;
      localStorage.removeItem(slot);
      return saved;
    });
    queue = pending.catch(() => {});
    return pending;
  }
  return {read: () => saved, sync};
}

export async function configureApi(db, userId, changed) {
  const field = id => document.getElementById(id);
  const {read, sync} = accountApi(db, userId);
  function setProvider(format, saved) {
    field('apiFormat').value = format;
    field('apiEndpoint').value = saved?.endpoint || formats[format];
    const choices = modelChoices[format];
    field('apiModels').replaceChildren(...choices.map(id => new Option(id, id)));
    field('apiModel').value = saved?.model || choices[0];
  }
  function edit() {
    const saved = read();
    setProvider(saved?.format || 'chat', saved);
    field('apiKey').value = '';
    field('apiKey').placeholder = saved ? '저장됨 · 변경할 때만 입력' : 'API 키';
    field('apiStatus').textContent = '';
  }
  async function refresh() {
    try {
      await sync();
      if (!field('personal').open) edit();
      changed();
    } catch (error) { field('apiStatus').textContent = error.message; }
  }
  edit();
  await refresh();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
  });
  field('personalSettings').addEventListener('click', async () => {
    edit();
    const form = field('apiSettings').querySelector('fieldset');
    form.disabled = true;
    try { await sync(); edit(); changed(); } catch (error) { field('apiStatus').textContent = error.message; }
    finally { form.disabled = false; }
  });
  field('apiFormat').onchange = () => {
    const format = field('apiFormat').value, saved = read();
    setProvider(format, saved?.format === format ? saved : null);
    field('apiKey').value = '';
    field('apiKey').placeholder = saved?.format === format ? '저장됨 · 변경할 때만 입력' : 'API 키';
    field('apiStatus').textContent = '';
  };
  field('apiSettings').onsubmit = async event => {
    event.preventDefault();
    try {
      const saved = read();
      const format = field('apiFormat').value, endpoint = field('apiEndpoint').value.trim();
      const model = field('apiModel').value.trim(), entered = field('apiKey').value.trim();
      const key = entered || (saved?.endpoint === endpoint && saved.format === format ? saved.key : '');
      if (!key || !model) throw Error('모델명과 이 주소에 사용할 API 키를 입력하세요.');
      const settings = {format, endpoint, model, key};
      endpointFor(settings);
      await sync('save', settings);
      edit(); changed(); field('apiStatus').textContent = '계정에 저장했습니다.';
    } catch (error) {field('apiStatus').textContent = error.message}
  };
  field('apiDelete').onclick = async () => {
    try {
      await sync('delete'); edit(); changed(); field('apiStatus').textContent = '계정에서 API 설정을 삭제했습니다.';
    } catch (error) { field('apiStatus').textContent = error.message; }
  };
  field('personal').addEventListener('close', () => {field('apiKey').value = ''});
  return {read, sync};
}

export async function requestAnswer(settings, prompt) {
  const {format, model, key} = settings;
  const headers = {'Content-Type':'application/json'};
  let body;
  if (format === 'gemini') {
    headers['x-goog-api-key'] = key;
    body = {contents:[{role:'user',parts:[{text:prompt}]}]};
  } else {
    body = {model, messages:[{role:'user',content:prompt}]};
    if (format === 'messages') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      body.max_tokens = 1024;
    } else {headers.Authorization = 'Bearer ' + key}
  }
  let response;
  try {
    response = await fetch(endpointFor(settings), {method:'POST', headers, body:JSON.stringify(body),
      credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(60000)});
  } catch {throw Error('API 연결 실패 · 요청 주소와 브라우저 접근 허용(CORS) 설정을 확인하세요.')}
  if (!response.ok) throw Error('외부 API 요청 실패 · HTTP ' + response.status);
  const data = await response.json();
  const answer = format === 'gemini' ? data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text).join('\n')
    : format === 'messages' ? data.content?.filter(p=>p.type==='text').map(p=>p.text).join('\n')
    : data.choices?.[0]?.message?.content;
  if (typeof answer !== 'string' || !answer.trim()) throw Error('API가 텍스트 답변을 반환하지 않았습니다.');
  return answer.trim();
}
