import {config} from './config.js';
export async function cachedModelFiles(){
 try{
  if(!await caches.has('transformers-cache'))return new Set();
  const requests=await (await caches.open('transformers-cache')).keys();
  const prefix='/'+config.model+'/resolve/main/';
  return new Set(requests.map(r=>new URL(r.url).pathname).filter(p=>p.startsWith(prefix)).map(p=>p.slice(prefix.length)));
 }catch{return new Set()}
}
