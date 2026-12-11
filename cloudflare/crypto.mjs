const enc=new TextEncoder(),dec=new TextDecoder();
export const hex=bytes=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
export const sha=async value=>hex(await crypto.subtle.digest('SHA-256',typeof value==='string'?enc.encode(value):value));
const fromHex=s=>Uint8Array.from(s.match(/../g),c=>parseInt(c,16));
export const token=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
export function from64(s){return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
function to64(bytes){let out='';for(let i=0;i<bytes.length;i+=16384)out+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(out)}
async function key(env,purpose){
 if(!/^[a-f0-9]{64}$/.test(env.SCHOOL_ENCRYPTION_KEY||''))throw Error('Missing runtime secret');
 const master=await crypto.subtle.importKey('raw',fromHex(env.SCHOOL_ENCRYPTION_KEY),'HKDF',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:enc.encode('gap-coding-school'),info:enc.encode(purpose)},master,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function seal(env,obj,aad,purpose='account-key'){
 const iv=crypto.getRandomValues(new Uint8Array(12)),k=await key(env,purpose);
 const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(aad)},k,enc.encode(JSON.stringify(obj)));
 const out=new Uint8Array(12+ct.byteLength);out.set(iv);out.set(new Uint8Array(ct),12);return to64(out);
}
export async function open(env,value,aad,purpose='account-key'){
 const bytes=from64(value),k=await key(env,purpose);
 return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:enc.encode(aad)},k,bytes.slice(12))));
}
export async function hashPassword(password,salt=token()){
 const k=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 const hash=hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',iterations:100000,salt:fromHex(salt)},k,256));
 return ['pbkdf2',salt,hash].join('$');
}
