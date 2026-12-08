import {config} from './config.js';
let generate;
self.onmessage=async({data})=>{
 try{
  if(data.prepare){
   const {env,pipeline}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
   env.allowLocalModels=false;
   env.useBrowserCache=true;
   env.backends.onnx.wasm.numThreads=1;
   const options={device:data.device==='GPU'?'webgpu':'wasm',dtype:'q4',progress_callback:event=>{
    if(event.status==='progress'&&event.total>0)postMessage({status:event.file.split('/').pop()+' · '+Math.round(100*event.loaded/event.total)+'%'});
   }};
   generate=await pipeline('text-generation',config.model,options);
   postMessage({status:'시험 추론 중'});
   await generate('1+1=',{max_new_tokens:1,do_sample:false});
   postMessage({ready:true});return;
  }
  const result=await generate([{role:'system',content:'한국어로 파이썬을 가르칩니다. 실제 코드와 출력을 근거로 간결한 힌트를 주세요.'},{role:'user',content:data.prompt}],{max_new_tokens:160,do_sample:false,return_full_text:false});
  const answer=result[0].generated_text;
  postMessage({answer:typeof answer==='string'?answer:answer.at(-1).content});
 }catch(e){postMessage({error:e.message||String(e)})}
};
