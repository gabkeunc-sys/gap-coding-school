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
update public.question_bank b set content=b.content||jsonb_build_object('prompt',v.question)||case when v.code is null then '{}'::jsonb else jsonb_build_object('material',jsonb_build_object('type','code','text',v.code)) end,revision=revision+1
from (values
 ('print(*range(2, 5))의 출력은 무엇인가요?', '다음 파이썬 코드를 실행했을 때 출력되는 값은 무엇인가?', 'print(*range(2, 5))'),
 ('print("3" + "4")의 출력은 무엇인가요?', '다음 파이썬 코드를 실행했을 때 출력되는 값은 무엇인가?', 'print("3" + "4")'),
 ('1부터 5까지 모든 자연수의 합은 얼마인가요?', '1부터 5까지의 자연수를 모두 더한 값을 정수로 쓰시오.', null),
 ('23개를 5개씩 묶으면 완성되는 묶음 수와 남는 수량은 각각 얼마인가요? 두 수를 공백으로 구분해 쓰세요.', '물건 23개를 5개씩 묶을 때, 완성되는 묶음 수와 남는 수량을 차례로 쓰시오. 두 정수는 공백으로 구분하시오.', null)
) as v(original,question,code)
where b.content->>'prompt'=v.original and not (b.content ? 'material');
