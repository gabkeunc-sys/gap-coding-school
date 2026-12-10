import {assistantText} from './tutor-context.js?v=concepts1';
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
  if(data.task==='rag'){
   const instruction='파이썬 학습을 돕는 튜터입니다. 현재코드에서 실제 표현 한 줄을 인용하고 그 줄이 이 입력을 어떻게 처리하는지 한국어로 설명하세요. 실행기록에 있는 실제 결과와 문제에서 요구하는 출력을 구분하세요. 실행 기록이 없으면 실행했다고 말하지 마세요. 지정강의노트는 개념의 근거입니다. 그 예제를 현재코드로 착각하거나 문서를 그대로 반복하지 마세요. 힌트 요청이면 다음에 시도할 한 단계만 제시하세요.';
   const messages=[{role:'system',content:instruction},{role:'user',content:data.prompt}];
   const result=await generate(messages,{do_sample:false,max_new_tokens:220,return_full_text:false});
   const answer=assistantText(result[0]?.generated_text);
   if(!answer)throw Error('코드 분석 답변이 비어 있습니다.');
   postMessage({answer});return;
  }
  if(data.task==='dashboard'){
   const tokenizer=generate.tokenizer;
   const ids=['A','B','C'].map(letter=>tokenizer.encode(letter,{add_special_tokens:false}).at(-1));
   const {LogitsProcessorList}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js');
   const processors=new LogitsProcessorList();
   let chosen=-1;
   processors.push((_input,logits)=>{
    const scores=ids.map(id=>Number(logits.data[id]));
    if(!scores.every(Number.isFinite))throw Error('추천 점수를 계산하지 못했습니다.');
    chosen=scores.indexOf(Math.max(...scores));
    logits.data.fill(-Infinity);logits.data[ids[chosen]]=0;return logits;
   });
   await generate([{role:'system',content:'Choose the best next learning action. Answer A, B or C.'},{role:'user',content:data.prompt}],{max_new_tokens:1,do_sample:false,logits_processor:processors});
   if(chosen<0)throw Error('추천 결과가 없습니다.');
   postMessage({choice:chosen});return;
  }
  throw Error('지원하지 않는 요청입니다.');
 }catch(e){postMessage({error:e.message||String(e)})}
};
