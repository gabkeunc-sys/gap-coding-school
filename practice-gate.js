const gate = document.getElementById('gate');
try {
  const {db,isAdmin} = await import('./access.js');
  const {data,error} = await db.auth.getSession();
  if (error) throw error;
  if (!data.session) location.replace('./?screen=login');
  else if (await isAdmin(data.session.user)) location.replace('./admin/?v=boy2#/overview');
  else {
    const chart = document.createElement('script');
    chart.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.9/dist/chart.umd.js';
    chart.integrity = 'sha384-4W8gMhOYqk0FPg9sAMkb3g/P2fXtzbUyDUUgMlA1EEig8z/U/13EYUjErc1H382b';
    chart.crossOrigin = 'anonymous';
    await new Promise(done => {chart.onload=chart.onerror=done; document.head.append(chart)});
    await import('./app.js?v=inlineNotes1');
    await window.codingBoyReady;
    delete document.body.dataset.gate;
    gate.remove();
  }
} catch {
  gate.classList.remove('coding-loader');
  gate.removeAttribute('aria-label');
  gate.textContent = '접속 권한을 확인하지 못했습니다. ';
  const retry=document.createElement('button');
  retry.textContent='다시 시도'; retry.onclick=()=>location.reload(); gate.append(retry);
}
