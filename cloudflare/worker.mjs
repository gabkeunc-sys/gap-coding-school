import {SchoolStore} from './database.mjs';
import {handle} from './api.mjs';
export class School {
 constructor(ctx,env){this.db=new SchoolStore(ctx.storage);this.env=env}
 async fetch(req){
  try{
   if(new URL(req.url).pathname==='/api/school')return await handle(this.db,this.env,req);
   return new Response(null,{status:404});
  }catch(e){return Response.json({message:e.status?e.message:'요청을 처리하지 못했습니다.',code:e.status===401?'invalid_credentials':e.status===409?'user_already_exists':undefined},{status:e.status||400})}
 }
}
export default {fetch(req,env){
 if(new URL(req.url).pathname.startsWith('/api/'))return env.SCHOOL.get(env.SCHOOL.idFromName('production')).fetch(req);
 return env.ASSETS.fetch(req);
}};
