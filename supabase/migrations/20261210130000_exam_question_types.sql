alter table public.question_bank drop constraint question_bank_content_check;
update public.question_bank
set content=(content-'cases'-'reference'-'starter') || jsonb_build_object(
 'kind','주관식','answer',coalesce(content#>>'{cases,0,output}',''),
 'prompt',case when title_text='1부터 n까지 더하기' then '1부터 5까지 모든 자연수의 합은 얼마인가요?'
               when title_text='묶음 수와 남은 수량' then '23개를 5개씩 묶으면 완성되는 묶음 수와 남는 수량은 각각 얼마인가요? 두 수를 공백으로 구분해 쓰세요.'
               else concat(content->>'prompt', E'\n입력값 ',content#>>'{cases,0,input}', '에 대한 출력을 쓰세요.') end),
 revision=revision+1
from (select id as source_id,content->>'title' as title_text from public.question_bank) old
where id=source_id and content->>'kind'='파이썬';
alter table public.question_bank add constraint question_bank_content_check check
 (jsonb_typeof(content)='object' and content ? 'title' and content ? 'kind' and content->>'kind' in ('객관식','주관식'));

create or replace function public.publish_school_exam(c text,t text,qs jsonb,op timestamptz,cl timestamptz,release_at timestamptz)
returns bigint language plpgsql security definer set search_path='' as $$
declare item jsonb; question jsonb; body jsonb:='[]'; keys jsonb:='[]'; k jsonb; eid bigint; kind text;
begin
 if not school_private.can_manage(c) or coalesce(trim(t),'')='' or jsonb_typeof(qs) is distinct from 'array' or jsonb_array_length(qs) not between 1 and 60 or release_at<op then raise exception '시험 설정을 확인하세요';end if;
 for item in select value from jsonb_array_elements(qs) loop
  kind:=coalesce(item->>'kind','객관식');
  if coalesce(trim(item->>'prompt'),'')='' or not coalesce((item->>'weight')::int between 1 and 100,false) then raise exception '문제와 배점을 입력하세요';end if;
  question:=jsonb_build_object('kind',kind,'prompt',item->>'prompt','weight',(item->>'weight')::int);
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

create or replace function public.answer_school_exam(eid bigint, choices jsonb, finish boolean)
returns void language plpgsql security definer set search_path='' as $$
declare e public.school_exams; k jsonb; total int:=0; earned int:=0; i int; w int; a jsonb;
begin
 select * into strict e from public.school_exams where id=eid;
 if not exists(select 1 from public.school_members where user_id=auth.uid() and course=e.course and joined_at is not null) or now()<e.opens_at or now()>=e.closes_at then raise exception '응시 기간 또는 과정 배정을 확인하세요';end if;
 if jsonb_typeof(choices) is distinct from 'array' or jsonb_array_length(choices)<>jsonb_array_length(e.questions) then raise exception '문항 수를 확인하세요';end if;
 select answers into strict k from school_private.exam_keys where exam_id=eid;
 for i in 0..jsonb_array_length(choices)-1 loop
  w:=(e.questions->i->>'weight')::int;total:=total+w;a:=choices->i;
  if a='null' or (jsonb_typeof(a)='string' and btrim(choices->>i,E' \t\r\n')='') then
   if finish then raise exception '모든 문항에 답하세요';end if;
  elsif e.questions->i->>'kind'='주관식' then
   if jsonb_typeof(a)<>'string' then raise exception '주관식 답안을 입력하세요';end if;
   if btrim(choices->>i,E' \t\r\n')=k->>i then earned:=earned+w;end if;
  else
   if jsonb_typeof(a)<>'number' or choices->>i not in ('0','1','2','3') then raise exception '보기를 선택하세요';end if;
   if a=k->i then earned:=earned+w;end if;
  end if;
 end loop;
 insert into public.school_exam_attempts values(eid,auth.uid(),choices,case when finish then round(100.0*earned/total) end,case when finish then now() end)
 on conflict(exam_id,member_id) do update set answers=excluded.answers,score=excluded.score,submitted_at=excluded.submitted_at where school_exam_attempts.submitted_at is null;
 if not found then raise exception '이미 제출한 시험입니다';end if;
end $$;
