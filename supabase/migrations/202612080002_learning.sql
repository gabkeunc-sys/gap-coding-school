begin;
create table public.python_lessons(id text primary key, unit text not null, position smallint not null, expected jsonb not null);
insert into public.python_lessons values ('range','반복문',0,'["15","1","55"]'::jsonb),
('quantity','자료형',1,'["24","7","0"]'::jsonb),
('label','문자열',2,'["SEOUL","AB12","X"]'::jsonb),
('threshold','조건문',3,'["무료","유료","무료"]'::jsonb),
('even','반복문',4,'["12","0","12"]'::jsonb),
('function','함수',5,'["135","45","60"]'::jsonb),
('list','리스트',6,'["12","-2","8"]'::jsonb),
('dict','딕셔너리',7,'["2","0","1"]'::jsonb),
('error','예외 처리',8,'["12","오류","-5"]'::jsonb),
('file','파일',9,'["서울","Python","12"]'::jsonb),
('class','클래스',10,'["7","2","7"]'::jsonb),
('regex','정규표현식',11,'["102","없음","3"]'::jsonb);
create table public.python_drafts(member_id uuid default auth.uid() references auth.users on delete cascade, lesson text references public.python_lessons, code text not null check(length(code)<=64000), stdin text not null, updated_at timestamptz not null default now(),primary key(member_id,lesson));
create table public.python_submissions(id uuid primary key,member_id uuid not null references auth.users on delete cascade,lesson text not null references public.python_lessons,code text not null, outputs jsonb not null, score int not null, assisted boolean not null,created_at timestamptz default now());
alter table public.python_lessons enable row level security;
alter table public.python_drafts enable row level security;
alter table public.python_submissions enable row level security;
revoke all on public.python_submissions,public.python_lessons,public.python_drafts from anon,authenticated;
grant select,insert,update on public.python_drafts to authenticated;
grant select on public.python_submissions,public.python_lessons to authenticated;
create policy lessons_read on public.python_lessons for select to authenticated using(true);
create policy own_drafts on public.python_drafts for all to authenticated using(member_id=auth.uid()) with check(member_id=auth.uid());
create policy own_submissions on public.python_submissions for select to authenticated using(member_id=auth.uid() or exists(select 1 from public.school_admins));
create function public.submit_python(attempt uuid,exercise text,source text,results jsonb,used_hint boolean) returns int language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); task public.python_lessons; previous public.python_submissions; points int; pct int; next_task text;
begin
if uid is null or length(source)>64000 or octet_length(results::text)>64000 then raise exception 'Invalid submission';end if;
perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
select * into previous from public.python_submissions where id=attempt;
if found then if previous.member_id=uid and previous.lesson=exercise and previous.code=source then return previous.score;end if;raise exception 'Duplicate submission';end if;
select * into strict task from public.python_lessons where id=exercise;
if jsonb_typeof(results) <> 'array' or jsonb_array_length(task.expected)<>jsonb_array_length(results) then raise exception 'Invalid test count';end if;
select round(100.0*count(*) filter(where e.value=results->((e.n-1)::int))/count(*)) into points from jsonb_array_elements(task.expected) with ordinality e(value,n);
insert into public.python_submissions values(attempt,uid,exercise,source,results,points,used_hint,now());
insert into public.achievement_events(member_id,metric,item,value,reason) values(uid,'score',exercise,to_jsonb(points),'실습 제출');
select round(100.0*count(distinct lesson)/(select count(*) from public.python_lessons)) into pct from public.python_submissions where member_id=uid and score=100;
select l.id into next_task from public.python_lessons l where not exists(select from public.python_submissions a where a.member_id=uid and a.lesson=l.id and a.score=100)
order by (l.unit=task.unit and (points<100 or used_hint)) desc,l.position limit 1;
insert into public.achievement_events(member_id,metric,item,value,reason) values
(uid,'progress','python',to_jsonb(pct),'완료한 문제 비율'),
(uid,'mastery',task.unit,to_jsonb(case when used_hint then least(points,75) else points end),'최근 개념 실습'),
(uid,'review',exercise,to_jsonb(case when points<100 or used_hint then '복습 권장' else '독립 해결' end::text),'최근 제출'),
(uid,'recommendation','python',to_jsonb(coalesce(next_task,'완료')),'다음 실습');
return points;end $$;
revoke all on function public.submit_python(uuid,text,text,jsonb,boolean) from public,anon;
grant execute on function public.submit_python(uuid,text,text,jsonb,boolean) to authenticated;
commit;
