insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('exam-images','exam-images',false,5242880,array['image/png','image/jpeg','image/webp']);

create function school_private.may_read_exam_image(path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.school_admins where user_id=auth.uid()) or exists(
  select 1 from public.school_exams e join public.school_members m on m.course=e.course
  where m.user_id=auth.uid() and m.joined_at is not null and (e.opens_at<=now() or m.member_kind='professor')
  and e.questions @> jsonb_build_array(jsonb_build_object('material',jsonb_build_object('type','image','path',path))))
$$;
revoke all on function school_private.may_read_exam_image(text) from public;
grant execute on function school_private.may_read_exam_image(text) to authenticated;
create policy exam_image_read on storage.objects for select to authenticated using
 (bucket_id='exam-images' and (owner_id=auth.uid()::text or school_private.may_read_exam_image(name)));
create policy exam_image_add on storage.objects for insert to authenticated with check
 (bucket_id='exam-images' and split_part(name,'/',1)=auth.uid()::text and name ~ '^[0-9a-f-]{36}/[0-9a-f]{64}\.(png|jpg|webp)$' and
 (exists(select 1 from public.school_admins where user_id=auth.uid()) or
 exists(select 1 from public.school_members where user_id=auth.uid() and joined_at is not null and member_kind='professor' and trim(course)<>'')));
create or replace function public.publish_school_exam(c text,t text,qs jsonb,op timestamptz,cl timestamptz,release_at timestamptz)
returns bigint language plpgsql security definer set search_path='' as $$
declare item jsonb; question jsonb; body jsonb:='[]'; keys jsonb:='[]'; k jsonb; eid bigint; kind text;
begin
 if not school_private.can_manage(c) or coalesce(trim(t),'')='' or jsonb_typeof(qs) is distinct from 'array' or jsonb_array_length(qs) not between 1 and 60 or release_at<op then raise exception '시험 설정을 확인하세요';end if;
 for item in select value from jsonb_array_elements(qs) loop
  kind:=coalesce(item->>'kind','객관식');
  if coalesce(trim(item->>'prompt'),'')='' or not coalesce((item->>'weight')::int between 1 and 100,false) then raise exception '문제와 배점을 입력하세요';end if;
  question:=jsonb_build_object('kind',kind,'prompt',item->>'prompt','weight',(item->>'weight')::int);
  if item->'material'->>'type' in ('code','passage') and jsonb_typeof(item->'material'->'text')='string' and length(item->'material'->>'text')>0 then
   question:=question||jsonb_build_object('material',jsonb_build_object('type',item->'material'->>'type','text',item->'material'->>'text'));
  elsif item->'material'->>'type'='image' then
   if not exists(select 1 from storage.objects o where o.bucket_id='exam-images' and o.name=item->'material'->>'path'
      and (o.owner_id=auth.uid()::text or school_private.may_read_exam_image(o.name))) then raise exception '첨부 이미지에 접근할 수 없습니다';end if;
   question:=question||jsonb_build_object('material',jsonb_build_object('type','image','path',item->'material'->>'path','alt',coalesce(item->'material'->>'alt','')));
  end if;
  if kind='주관식' then
   if jsonb_typeof(item->'answer') is distinct from 'string' or btrim(item->>'answer',E' \t\r\n')='' then raise exception '주관식 정답을 입력하세요';end if;
   k:=to_jsonb(btrim(item->>'answer',E' \t\r\n'));
  elsif kind='객관식' then
   if jsonb_typeof(item->'choices') is distinct from 'array' or jsonb_array_length(item->'choices')<>4 or exists(select 1 from jsonb_array_elements(item->'choices') x where jsonb_typeof(x)<>'string' or trim(x#>>'{}')='') or not coalesce((item->>'key')::int between 0 and 3,false) then raise exception '보기와 정답 번호를 확인하세요';end if;
   question:=question||jsonb_build_object('choices',item->'choices');k:=to_jsonb((item->>'key')::int);
  else raise exception '문제 유형을 확인하세요';end if;
  body:=body||jsonb_build_array(question);keys:=keys||jsonb_build_array(k);
 end loop;
 insert into public.school_exams(course,title,questions,opens_at,closes_at,results_at,author) values(c,t,body,op,cl,release_at,auth.uid()) returning id into eid;
 insert into school_private.exam_keys values(eid,keys);return eid;
end $$;
