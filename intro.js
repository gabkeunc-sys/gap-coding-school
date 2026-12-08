const dialog=document.getElementById('codingIntro'),muteButton=document.getElementById('introSound');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let context,buffer,gain,source,muted=false;
try{muted=localStorage.getItem('gap:intro-muted')==='yes'}catch{}
export function prepareIntro(){
 try{
  context??=new AudioContext();
  context.resume().catch(()=>{});
  buffer??=fetch('./assets/logiboy-intro.mp3').then(r=>{if(!r.ok)throw Error();return r.arrayBuffer()}).then(data=>context.decodeAudioData(data)).catch(()=>{buffer=null;return null});
 }catch{}
}
export async function enterSchool(db,user){
 let active=true,skip;
 const skipped=new Promise(resolve=>{skip=resolve});
 const refreshSound=()=>{muteButton.textContent=muted?'소리 켜기':'음소거';muteButton.setAttribute('aria-pressed',String(muted));if(gain)gain.gain.setTargetAtTime(muted?0:0.42,context.currentTime,0.03)};
 muteButton.onclick=()=>{muted=!muted;try{localStorage.setItem('gap:intro-muted',muted?'yes':'no')}catch{}context?.resume().catch(()=>{});refreshSound()};
 document.getElementById('introSkip').onclick=skip;
 dialog.oncancel=e=>{e.preventDefault();skip()};
 dialog.showModal();refreshSound();
 Promise.resolve(buffer).then(audio=>{
  if(!active||!audio||!context)return;
  gain=context.createGain();gain.gain.value=muted?0:0.42;gain.connect(context.destination);
  source=context.createBufferSource();source.buffer=audio;source.connect(gain);source.start();
 }).catch(()=>{});
 let destination='./practice.html?v=dashboard3';
 const findDestination=async()=>{
  const {data}=await db.from('school_admins').select('user_id').eq('user_id',user.id).maybeSingle();
  if(!active)return;
  if(data)destination='./admin/?v=dashboard3';
  const preload=document.createElement('link');preload.rel='prefetch';preload.href=destination;document.head.append(preload);
 };
 const routing=findDestination().catch(()=>{});
 await Promise.race([Promise.all([routing,wait(3500)]),skipped,wait(6500)]);
 active=false;
 if(gain){gain.gain.setTargetAtTime(0,context.currentTime,0.035);await wait(110)}
 try{source?.stop()}catch{}
 location.replace(destination);
}
