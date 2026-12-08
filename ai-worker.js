import {cachedModelFiles} from './model-cache.js';
import {config} from './config.js';
let generate;
self.onmessage=async({data})=>{
 try{
  if(data.prepare){
   const {env,pipeline}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
   env.allowLocalModels=false;
   env.useBrowserCache=true;
   env.backends.onnx.wasm.numThreads=1;
   const cached=await cachedModelFiles();
   const options={device:data.device==='GPU'?'webgpu':'wasm',dtype:'q4',progress_callback:event=>{
    if(event.status==='ready'){postMessage({status:'모델을 메모리에 불러오는 중'});return}
    if(event.status==='done'){postMessage({status:'모델 파일 확인 및 초기화 중'});return}
    if(event.file && ['download','progress'].includes(event.status)){
     const percent=event.total>0?Math.min(100,Math.round(100*event.loaded/event.total)):null;
     postMessage({status:cached.has(event.file)?'저장된 파일 읽는 중':'모델 파일 다운로드 중',file:event.file.split('/').pop(),percent:Number.isFinite(percent)?percent:null});
    }
   }};
   generate=await pipeline('text-generation',config.model,options);
   postMessage({status:'시험 추론 중'});
   await generate('1+1=',{max_new_tokens:1,do_sample:false});
   postMessage({ready:true});return;
  }
  const result=await generate([{role:'system',content:data.task==='dashboard'?'한국어로 학습 차트를 설명한다. 주어진 집계값만 사용한다. 기록이 없으면 미측정이라고 쓰고 첫 실습 제출을 안내한다.': '한국어로 파이썬을 가르칩니다. 실제 코드와 출력을 근거로 간결한 힌트를 주세요.'},{role:'user',content:data.prompt}],{max_new_tokens:160,do_sample:false,return_full_text:false});
  const answer=result[0].generated_text;
  postMessage({answer:typeof answer==='string'?answer:answer.at(-1).content});
 }catch(e){postMessage({error:e.message||String(e)})}
};
