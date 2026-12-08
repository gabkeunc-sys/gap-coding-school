const gear=document.getElementById('personalSettings'),dialog=document.getElementById('personal'),size=document.getElementById('codeSize');
if(gear&&dialog&&size){const stored=localStorage.getItem('gap:code-size');if(['16','19','22'].includes(stored))size.value=stored;
const apply=()=>document.documentElement.style.setProperty('--editor-px',size.value+'px');
apply();gear.onclick=()=>dialog.showModal();size.onchange=()=>{localStorage.setItem('gap:code-size',size.value);apply()}}