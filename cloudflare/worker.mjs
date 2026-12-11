import {SchoolStore} from './database.mjs';
import {restore} from './restore.mjs';
export class School {
 constructor(ctx,env){this.db=new SchoolStore(ctx.storage);this.env=env}
 async fetch(req){
  try{
   if(new URL(req.url).pathname==='/api/restore'&&req.method==='POST'){
    return Response.json(await restore(this.db,this.env,req));
   }
   return new Response(null,{status:404});
  }catch(e){return Response.json({message:'요청을 처리하지 못했습니다.'},{status:e.status||400})}
 }
}
export default {fetch(req,env){
 if(new URL(req.url).pathname.startsWith('/api/'))return env.SCHOOL.get(env.SCHOOL.idFromName('production')).fetch(req);
 return env.ASSETS.fetch(req);
}};
