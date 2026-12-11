CREATE ROLE gap_authenticated NOLOGIN;
CREATE ROLE gap_anon NOLOGIN;
CREATE ROLE gap_service_role NOLOGIN;
GRANT gap_authenticated TO CURRENT_USER;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('gap.user_id',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, storage TO gap_authenticated;
CREATE TABLE auth.users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL,
 encrypted_password text NOT NULL, raw_user_meta_data jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz DEFAULT now(), last_sign_in_at timestamptz,
 banned_until timestamptz, deleted_at timestamptz
);
CREATE TABLE auth.identities (id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE, provider text, identity_data jsonb);
CREATE TABLE auth.sessions (id text PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE, created_at timestamptz DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets, name text, owner_id text, metadata jsonb, body bytea NOT NULL, UNIQUE(bucket_id,name));
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON storage.objects TO gap_authenticated;


create table public.school_admins(user_id uuid primary key references auth.users on delete cascade);
create table public.school_members(user_id uuid primary key references auth.users on delete cascade, display_name text not null default '', course text not null default '');
create table public.achievement_events(
 id bigint generated always as identity primary key,
 member_id uuid not null references auth.users on delete cascade,
 metric text not null check(metric in ('score','progress','mastery','review','recommendation')),
 item text not null check(length(trim(item)) between 1 and 200),
 value jsonb not null,
 reason text not null check(length(trim(reason)) between 1 and 1000),
 actor_id uuid references auth.users on delete set null,
 recorded_at timestamptz not null default now(),
 check(case when metric in ('score','progress','mastery') then jsonb_typeof(value)='number' and (value::text)::numeric between 0 and 100 else jsonb_typeof(value)='string' end));
create index achievement_lookup on public.achievement_events(member_id,metric,item,id desc);
alter table public.school_admins enable row level security;
alter table public.school_members enable row level security;
alter table public.achievement_events enable row level security;
revoke all on public.school_admins,public.school_members,public.achievement_events from gap_anon,gap_authenticated;
grant select on public.school_admins,public.school_members,public.achievement_events to gap_authenticated;
create policy own_admin on public.school_admins for select to gap_authenticated using(user_id=(select auth.uid()));
create policy read_member on public.school_members for select to gap_authenticated using(user_id=(select auth.uid()) or exists(select 1 from public.school_admins));
create policy read_achievements on public.achievement_events for select to gap_authenticated using(member_id=(select auth.uid()) or exists(select 1 from public.school_admins));
create view public.current_achievements with(security_invoker=true) as select distinct on(member_id,metric,item) * from public.achievement_events order by member_id,metric,item,id desc;
revoke all on public.current_achievements from public,gap_anon,gap_authenticated;
grant select on public.current_achievements to gap_authenticated,gap_service_role;
grant all on public.school_admins,public.school_members,public.achievement_events to gap_service_role;
create schema if not exists school_private;
create function school_private.add_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.school_members(user_id,display_name) values(new.id,coalesce(new.raw_user_meta_data->>'full_name','')) on conflict do nothing;
 return new;
end $$;
create trigger school_member_created after insert on auth.users for each row execute function school_private.add_member();
create function school_private.set_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.provider='google' and lower(new.identity_data->>'email')='gabkeunc@gmail.com' and new.identity_data->>'email_verified'='true' then
 insert into public.school_admins values(new.user_id) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger school_owner_verified after insert or update on auth.identities for each row execute function school_private.set_owner();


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
revoke all on public.python_submissions,public.python_lessons,public.python_drafts from gap_anon,gap_authenticated;
grant select,insert,update on public.python_drafts to gap_authenticated;
grant select on public.python_submissions,public.python_lessons to gap_authenticated;
create policy lessons_read on public.python_lessons for select to gap_authenticated using(true);
create policy own_drafts on public.python_drafts for all to gap_authenticated using(member_id=auth.uid()) with check(member_id=auth.uid());
create policy own_submissions on public.python_submissions for select to gap_authenticated using(member_id=auth.uid() or exists(select 1 from public.school_admins));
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
revoke all on function public.submit_python(uuid,text,text,jsonb,boolean) from public,gap_anon;
grant execute on function public.submit_python(uuid,text,text,jsonb,boolean) to gap_authenticated;

create table school_private.tutor_usage(member_id uuid references auth.users on delete cascade,day date,turns integer not null,primary key(member_id,day));
create function public.take_tutor_turn() returns boolean language plpgsql security definer set search_path='' as $$declare n int;begin
if auth.uid() is null then return false;end if;
insert into school_private.tutor_usage values(auth.uid(),current_date,1) on conflict(member_id,day) do update set turns=tutor_usage.turns+1 where tutor_usage.turns<30 returning turns into n;
return n is not null;end $$;
revoke all on function public.take_tutor_turn() from public,gap_anon;grant execute on function public.take_tutor_turn() to gap_authenticated;


alter table public.school_members add column joined_at timestamptz;
update public.school_members set joined_at=now() where user_id in(select id from auth.users where last_sign_in_at is not null);
drop trigger school_owner_verified on auth.identities;
create function public.join_school(display_name text) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); verified_email text;
begin
select lower(identity_data->>'email') into verified_email from auth.identities where user_id=uid and provider='google' and identity_data->>'email_verified'='true';
if verified_email is null then raise exception 'Google 인증이 필요합니다.';end if;
if nullif(trim(display_name),'') is null or length(trim(display_name))>100 then raise exception '이름을 입력하세요.';end if;
insert into public.school_members as m(user_id,display_name,joined_at) values(uid,trim(display_name),now()) on conflict(user_id) do update set display_name=excluded.display_name,joined_at=excluded.joined_at where m.joined_at is null;
if verified_email='gabkeunc@gmail.com' then insert into public.school_admins values(uid) on conflict do nothing;end if;
end $$;
revoke all on function public.join_school(text) from public,gap_anon;
grant execute on function public.join_school(text) to gap_authenticated;
create function public.is_joined_member() returns boolean language sql stable security invoker set search_path='' as $$select exists(select from public.school_members where user_id=auth.uid() and joined_at is not null)$$;
revoke all on function public.is_joined_member() from public,gap_anon;grant execute on function public.is_joined_member() to gap_authenticated;
create policy joined_drafts on public.python_drafts as restrictive to gap_authenticated using(public.is_joined_member()) with check(public.is_joined_member());
alter function public.submit_python(uuid,text,text,jsonb,boolean) set schema school_private;
alter function public.take_tutor_turn() set schema school_private;
create function public.submit_python(attempt uuid,exercise text,source text,results jsonb,used_hint boolean) returns int language plpgsql security definer set search_path='' as $$begin
if not public.is_joined_member() then raise exception '회원가입이 필요합니다.';end if;
return school_private.submit_python(attempt,exercise,source,results,used_hint);end $$;
create function public.take_tutor_turn() returns boolean language sql security definer set search_path='' as $$select case when public.is_joined_member() then school_private.take_tutor_turn() else false end$$;
revoke all on function school_private.submit_python(uuid,text,text,jsonb,boolean),school_private.take_tutor_turn() from public,gap_anon,gap_authenticated;
revoke all on function public.submit_python(uuid,text,text,jsonb,boolean),public.take_tutor_turn() from public,gap_anon;
grant execute on function public.submit_python(uuid,text,text,jsonb,boolean),public.take_tutor_turn() to gap_authenticated;


drop function if exists public.join_school(text);
drop function if exists school_private.set_owner();
create or replace function school_private.add_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.school_members(user_id,display_name,joined_at)
 values(new.id,coalesce(new.raw_user_meta_data->>'full_name',split_part(new.email,'@',1)),
 case when new.email like '%@accounts.gapcoding.invalid' then now() else null end) on conflict do nothing;
 return new;
end $$;

alter table public.school_members add column member_kind text not null default 'student' check (member_kind in ('student','professor'));
create or replace function school_private.add_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.school_members(user_id, display_name, joined_at, member_kind)
 values(new.id, coalesce(new.raw_user_meta_data->>'full_name',split_part(new.email,'@',1)),
 case when new.email like '%@accounts.gapcoding.invalid' then now() else null end,
 case when new.raw_user_meta_data->>'member_kind'='professor' then 'professor' else 'student' end)
 on conflict do nothing;
 return new;
end $$;
create table public.course_preferences(course text primary key, goal text not null default '', sequence text[] not null default '{}', pass_mark int not null default 80 check(pass_mark between 0 and 100));
create table public.school_exams(id bigint generated always as identity primary key, course text not null, title text not null, questions jsonb not null, opens_at timestamptz not null, closes_at timestamptz not null check(closes_at>opens_at), results_at timestamptz not null, author uuid references auth.users on delete set null);
create table school_private.exam_keys(exam_id bigint primary key references public.school_exams on delete cascade, answers jsonb not null);
create table public.school_exam_attempts(exam_id bigint references public.school_exams on delete cascade, member_id uuid references auth.users on delete cascade, answers jsonb not null, score int check(score between 0 and 100), submitted_at timestamptz, primary key(exam_id,member_id));
alter table public.course_preferences enable row level security;
alter table public.school_exams enable row level security;
alter table public.school_exam_attempts enable row level security;
revoke all on public.course_preferences,public.school_exams,public.school_exam_attempts from public,gap_anon,gap_authenticated;
create function school_private.can_manage(c text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.school_admins where user_id=auth.uid()) or exists(select 1 from public.school_members where user_id=auth.uid() and joined_at is not null and member_kind='professor' and course=c and trim(c)<>'') $$;
create function public.course_workspace(c text) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare m public.school_members; manage boolean; begin
 select * into strict m from public.school_members where user_id=auth.uid() and joined_at is not null;
 manage:=school_private.can_manage(c);
 if not manage and c<>m.course then raise exception '과정 접근 권한이 없습니다'; end if;
 return jsonb_build_object('manage',manage,'settings',(select to_jsonb(p) from public.course_preferences p where course=c),'exams',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('attempt',(select jsonb_build_object('submitted',a.submitted_at,'score',case when now()>=e.results_at then a.score end,'answers',case when a.submitted_at is null then a.answers end) from public.school_exam_attempts a where a.exam_id=e.id and a.member_id=auth.uid())) order by e.opens_at desc,e.id desc) from public.school_exams e where e.course=c and (manage or now()>=e.opens_at)),'[]'),'members',case when manage then (select count(*) from public.school_members where course=c and member_kind='student' and joined_at is not null) end,'submissions',case when manage then (select count(*) from public.python_submissions s join public.school_members p on p.user_id=s.member_id where p.course=c and p.member_kind='student') end,'results',case when manage then coalesce((select jsonb_agg(jsonb_build_object('exam',e.title,'name',p.display_name,'score',a.score,'submitted',a.submitted_at) order by a.submitted_at desc) from public.school_exam_attempts a join public.school_exams e on e.id=a.exam_id join public.school_members p on p.user_id=a.member_id where e.course=c and a.submitted_at is not null),'[]') end);
end $$;
create function public.save_course_preferences(c text,g text,seq text[],mark int) returns void language plpgsql security definer set search_path='' as $$begin
 if not school_private.can_manage(c) or trim(c)='' then raise exception '담당 과정 배정이 필요합니다'; end if;
 insert into public.course_preferences values(c,left(g,2000),seq,mark) on conflict(course) do update set goal=excluded.goal,sequence=excluded.sequence,pass_mark=excluded.pass_mark;
end $$;
create function public.publish_school_exam(c text,t text,qs jsonb,op timestamptz,cl timestamptz,release_at timestamptz) returns bigint language plpgsql security definer set search_path='' as $$
declare item jsonb; body jsonb:='[]';keys jsonb:='[]';eid bigint;begin
 if not school_private.can_manage(c) or trim(t)='' or jsonb_typeof(qs)<>'array' or jsonb_array_length(qs) not between 1 and 60 or release_at<op then raise exception '시험 설정을 확인하세요';end if;
 for item in select value from jsonb_array_elements(qs) loop
 if coalesce(trim(item->>'prompt'),'')='' or jsonb_array_length(item->'choices')<>4 or not coalesce((item->>'key')::int between 0 and 3,false) or not coalesce((item->>'weight')::int between 1 and 100,false) then raise exception '문항을 확인하세요';end if;
 body:=body||jsonb_build_array(item-'key'); keys:=keys||jsonb_build_array((item->>'key')::int);
 end loop;
 insert into public.school_exams(course,title,questions,opens_at,closes_at,results_at,author) values(c,t,body,op,cl,release_at,auth.uid()) returning id into eid;
 insert into school_private.exam_keys values(eid,keys);return eid;
end $$;
create function public.answer_school_exam(eid bigint, choices jsonb, finish boolean) returns void language plpgsql security definer set search_path='' as $$
declare e public.school_exams; k jsonb; total int:=0; earned int:=0; i int; w int;begin
 select * into strict e from public.school_exams where id=eid;
 if not exists(select 1 from public.school_members where user_id=auth.uid() and course=e.course and joined_at is not null) or now()<e.opens_at or now()>=e.closes_at then raise exception '응시 기간 또는 과정 배정을 확인하세요';end if;
 if jsonb_typeof(choices)<>'array' or jsonb_array_length(choices)<>jsonb_array_length(e.questions) then raise exception '문항 수를 확인하세요';end if;
 select answers into k from school_private.exam_keys where exam_id=eid;
 for i in 0..jsonb_array_length(choices)-1 loop
 if (choices->>i is null and finish) or choices->>i not in ('0','1','2','3') then raise exception '모든 문항에 답하세요';end if;
 w:=(e.questions->i->>'weight')::int;total:=total+w;if choices->i=k->i then earned:=earned+w;end if;
 end loop;
 insert into public.school_exam_attempts values(eid,auth.uid(),choices,case when finish then round(100.0*earned/total) end,case when finish then now() end)
 on conflict(exam_id,member_id) do update set answers=excluded.answers,score=excluded.score,submitted_at=excluded.submitted_at where school_exam_attempts.submitted_at is null;
 if not found then raise exception '이미 제출한 시험입니다';end if;
end $$;
revoke all on function public.course_workspace(text),public.save_course_preferences(text,text,text[],int),public.publish_school_exam(text,text,jsonb,timestamptz,timestamptz,timestamptz),public.answer_school_exam(bigint,jsonb,boolean) from public,gap_anon;
grant execute on function public.course_workspace(text),public.save_course_preferences(text,text,text[],int),public.publish_school_exam(text,text,jsonb,timestamptz,timestamptz,timestamptz),public.answer_school_exam(bigint,jsonb,boolean) to gap_authenticated;
create function public.course_insight(c text) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not school_private.can_manage(c) or trim(c)='' then raise exception '담당 과정 배정이 필요합니다';end if;
 return jsonb_build_object('attempts',coalesce((select jsonb_agg(jsonb_build_object('lesson',s.lesson,'score',s.score,'created_at',s.created_at)) from public.python_submissions s join public.school_members m on m.user_id=s.member_id where m.course=c and m.member_kind='student' and s.created_at>=((date_trunc('day',now() at time zone 'Asia/Seoul')-interval '6 days') at time zone 'Asia/Seoul')),'[]'),'mastery',coalesce((select jsonb_agg(jsonb_build_object('metric','mastery','item',r.item,'value',r.avg)) from (select a.item,avg((a.value::text)::numeric) as avg from public.current_achievements a join public.school_members m on m.user_id=a.member_id where m.course=c and m.member_kind='student' and a.metric='mastery' group by a.item) r),'[]'));
end $$;
revoke all on function public.course_insight(text) from public,gap_anon;grant execute on function public.course_insight(text) to gap_authenticated;
do $migration$
declare d text:=pg_get_functiondef('public.course_workspace(text)'::regprocedure);begin
d:=replace(d,'''exam'',e.title,''name''','''exam_id'',e.id,''exam'',e.title,''name''');
d:=replace(d,'case when a.submitted_at is null then a.answers end','case when a.submitted_at is null or now()>=e.results_at then a.answers end');
d:=replace(d,'''submitted'',a.submitted_at','''correct'',case when a.submitted_at is not null and now()>=e.results_at and now()>=e.closes_at then (select keys.answers from school_private.exam_keys keys where keys.exam_id=e.id) end,''submitted'',a.submitted_at');
execute d;end $migration$;
create table public.school_logins (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.school_members(user_id) on delete cascade,
  signed_in_at timestamptz not null
);
create index school_logins_recent on public.school_logins(signed_in_at desc, id desc);
alter table public.school_logins enable row level security;
revoke all on public.school_logins from public, gap_anon, gap_authenticated;
grant select on public.school_logins to gap_authenticated;
create policy admin_reads_logins on public.school_logins for select to gap_authenticated
  using (exists (select 1 from public.school_admins where user_id=(select auth.uid())));

create function school_private.record_school_login() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.school_logins(member_id,signed_in_at)
    select user_id,coalesce(new.created_at,now()) from public.school_members where user_id=new.user_id;
  return new;
end;
$$;
revoke all on function school_private.record_school_login() from public,gap_anon,gap_authenticated;

create trigger gap_record_session after insert on auth.sessions
  for each row execute function school_private.record_school_login();

insert into public.school_logins(member_id,signed_in_at)
  select s.user_id,s.created_at from auth.sessions s
  join public.school_members m on m.user_id=s.user_id where s.created_at is not null;

insert into public.python_lessons(id,unit,position,expected) values
('numbers.1','자료형',12,'["4", "0", "20"]'::jsonb),
('numbers.3','자료형',13,'["4 3", "1 0", "0 0"]'::jsonb),
('numbers.4','자료형',14,'["1600", "0", "5600"]'::jsonb),
('numbers.5','자료형',15,'["4.0", "0.5", "-1.0"]'::jsonb),
('strings.1','문자열',16,'["B N", "X X", "1 3"]'::jsonb),
('strings.2','문자열',17,'["ICN", "AB", "123"]'::jsonb),
('strings.4','문자열',18,'["A/B", "서울", "1/2/3"]'::jsonb),
('strings.5','문자열',19,'["SEL_3", "A_B_C", "ABC"]'::jsonb),
('conditions.2','조건문',20,'["음수", "영", "양수"]'::jsonb),
('conditions.3','조건문',21,'["범위 안", "범위 안", "범위 밖"]'::jsonb),
('conditions.4','조건문',22,'["출고", "보류", "보류"]'::jsonb),
('conditions.5','조건문',23,'["진행 중", "진행 중", "기타"]'::jsonb),
('loops.1','반복문',24,'["[0, 1, 2]\n3", "[0]\n0", "[]\n0"]'::jsonb),
('loops.4','반복문',25,'["2\n1", "1", "4\n3\n2\n1"]'::jsonb),
('loops.5','반복문',26,'["5", "0", "9"]'::jsonb),
('lists.1','리스트',27,'["3 공책", "3 볼펜", "3 자"]'::jsonb),
('lists.3','리스트',28,'["Y Z", "A", "1 2"]'::jsonb),
('lists.4','리스트',29,'["[4, 1]", "[]", "[3, 3]"]'::jsonb),
('lists.5','리스트',30,'["[-1, 2, 3]\n[3, -1, 2]", "[2, 2]\n[2, 2]", "[0]\n[0]"]'::jsonb),
('dicts.1','딕셔너리',31,'["800", "1200", "0"]'::jsonb),
('dicts.2','딕셔너리',32,'["7", "3", "0"]'::jsonb),
('dicts.4','딕셔너리',33,'["5", "9", "15"]'::jsonb),
('dicts.5','딕셔너리',34,'["14", "6", "20"]'::jsonb),
('functions.1','함수',35,'["1", "-3", "15"]'::jsonb),
('functions.3','함수',36,'["4000 1000", "3000 0", "10000 7000"]'::jsonb),
('functions.4','함수',37,'["2 1", "1 0", "0 2"]'::jsonb),
('functions.5','함수',38,'["0", "0", "2000"]'::jsonb),
('errors.2','예외 처리',39,'["4", "분모는 0입니다", "2"]'::jsonb),
('errors.3','예외 처리',40,'["4", "변환 실패", "-6"]'::jsonb),
('errors.4','예외 처리',41,'["9\n처리 종료", "변환 실패\n처리 종료", "-1\n처리 종료"]'::jsonb),
('errors.5','예외 처리',42,'["7", "0", "5"]'::jsonb),
('files.2','파일',43,'["[''인천'', ''대구'']", "[''A'', ''B'']", "[''서울'', ''서울'']"]'::jsonb),
('files.3','파일',44,'["시작 종료", "A B", "입고 완료"]'::jsonb),
('files.4','파일',45,'["6", "0", "9"]'::jsonb),
('files.5','파일',46,'["0", "2", "6"]'::jsonb),
('classes.1','클래스',47,'["B", "A-2", "003"]'::jsonb),
('classes.3','클래스',48,'["3 0", "0 0", "10 0"]'::jsonb),
('classes.4','클래스',49,'["10", "0", "16"]'::jsonb),
('classes.5','클래스',50,'["T-002", "T-045", "T-1234"]'::jsonb),
('patterns.2','정규표현식',51,'["[''20'', ''3'']", "[]", "[''007'']"]'::jsonb),
('patterns.3','정규표현식',52,'["True", "False", "False"]'::jsonb),
('patterns.4','정규표현식',53,'["A B", "x y z", "ABC"]'::jsonb),
('patterns.5','정규표현식',54,'["03 09", "형식 오류", "형식 오류"]'::jsonb);

create table public.lecture_chapters (
  id text primary key,
  content jsonb not null check (jsonb_typeof(content) = 'object' and content ?& array['title','overview','examples'] and jsonb_array_length(content->'examples') >= 5),
  revision integer not null default 1,
  created_at timestamptz not null default now()
);
alter table public.lecture_chapters enable row level security;
revoke all on public.lecture_chapters from gap_anon, gap_authenticated;
grant select, insert (id,content), update (content,revision) on public.lecture_chapters to gap_authenticated;
create policy read_lectures on public.lecture_chapters for select to gap_authenticated using (true);
create policy add_lectures on public.lecture_chapters for insert to gap_authenticated
with check (exists(select 1 from public.school_admins where user_id=(select auth.uid())));
create policy edit_lectures on public.lecture_chapters for update to gap_authenticated
using (exists(select 1 from public.school_admins where user_id=(select auth.uid())))
with check (exists(select 1 from public.school_admins where user_id=(select auth.uid())));

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lecture-images','lecture-images',false,5242880,array['image/png','image/jpeg','image/webp']);
create policy lecture_image_read on storage.objects for select to gap_authenticated
using (bucket_id='lecture-images');
create policy lecture_image_upload on storage.objects for insert to gap_authenticated
with check (bucket_id='lecture-images' and exists (
 select 1 from public.school_admins where user_id=(select auth.uid())
));

create function public.member_directory(search_term text default '', role_filter text default '', course_filter text default '', page_no integer default 1)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.school_admins where user_id=auth.uid()) then
   raise exception '관리자 권한이 필요합니다.' using errcode='42501';
 end if;
 return (
 with members as materialized (
   select u.id, split_part(u.email,'@',1) as username, coalesce(m.display_name,'') as display_name,
     coalesce(m.course,'') as course, case when a.user_id is not null then 'admin'
       when m.member_kind='professor' then 'professor' else 'student' end as role
   from auth.users u left join public.school_members m on m.user_id=u.id
   left join public.school_admins a on a.user_id=u.id
 ), filtered as materialized (
   select * from members where (role_filter='' or role=role_filter) and (course_filter='' or course=course_filter)
   and (strpos(lower(username),lower(trim(search_term)))>0 or strpos(lower(display_name),lower(trim(search_term)))>0 or trim(search_term)='')
 ), counts as (
   select count(*) as matches, least(greatest(1,page_no),greatest(1,(count(*)+24)/25)) as page from filtered
 ), listed as (
   select * from filtered order by display_name,username,id limit 25 offset (select (page-1)*25 from counts)
 )
 select jsonb_build_object('total',(select count(*) from members),'matches',matches,'page',page,
   'courses',coalesce((select jsonb_agg(distinct course order by course) from members where course<>''),'[]'::jsonb),
   'members',coalesce((select jsonb_agg(to_jsonb(listed) order by display_name,username,id) from listed),'[]'::jsonb))
 from counts);
end $$;
revoke all on function public.member_directory(text,text,text,integer) from public,gap_anon;
grant execute on function public.member_directory(text,text,text,integer) to gap_authenticated;

create table public.question_bank (
 id uuid primary key default gen_random_uuid(),
 content jsonb not null check (jsonb_typeof(content)='object' and content ? 'title' and content ? 'kind' and content->>'kind' in ('객관식','파이썬')),
 status text not null check (status in ('작성 중','등록')),
 revision integer not null default 1
);
alter table public.question_bank enable row level security;
revoke all on public.question_bank from public, gap_anon, gap_authenticated;
grant select,insert,update on public.question_bank to gap_authenticated;
create policy bank_admin on public.question_bank to gap_authenticated
 using (exists(select 1 from public.school_admins where user_id=(select auth.uid())))
 with check (exists(select 1 from public.school_admins where user_id=(select auth.uid())));
insert into public.question_bank(content,status) values
($q${"kind": "객관식", "chapter": "반복문", "title": "range의 끝값", "prompt": "print(*range(2, 5))의 출력은 무엇인가요?", "choices": ["2 3 4 5", "2 3 4", "3 4 5", "2 5"], "key": 1, "explanation": "시작값 2는 포함하고 끝값 5 직전에서 멈춥니다."}$q$::jsonb,'등록'),
($q${"kind": "객관식", "chapter": "입력과 수 연산", "title": "문자열과 덧셈", "prompt": "print(\"3\" + \"4\")의 출력은 무엇인가요?", "choices": ["7", "3 4", "34", "12"], "key": 2, "explanation": "두 피연산자가 문자열이므로 이어 붙여 출력합니다."}$q$::jsonb,'등록'),
($q${"kind": "파이썬", "chapter": "반복문", "title": "1부터 n까지 더하기", "prompt": "0 이상의 정수 n을 입력받아 1부터 n까지의 합을 출력하세요. n이 0이면 0을 출력하세요.", "starter": "n = int(input())", "reference": "n = int(input())\nprint(sum(range(1, n + 1)))", "cases": [{"input": "5", "output": "15"}, {"input": "0", "output": "0"}, {"input": "1", "output": "1"}, {"input": "10", "output": "55"}], "explanation": "range(1, n + 1)은 n을 포함합니다. n이 5이면 1부터 5까지 더해 15입니다."}$q$::jsonb,'등록'),
($q${"kind": "파이썬", "chapter": "입력과 수 연산", "title": "묶음 수와 남은 수량", "prompt": "0 이상의 정수를 입력받아 5개씩 묶은 묶음 수와 남은 수량을 공백으로 구분해 출력하세요.", "starter": "n = int(input())", "reference": "n = int(input())\nprint(n // 5, n % 5)", "cases": [{"input": "23", "output": "4 3"}, {"input": "5", "output": "1 0"}, {"input": "0", "output": "0 0"}, {"input": "4", "output": "0 4"}], "explanation": "정수 나눗셈으로 완성된 묶음 수를, 나머지 연산으로 남은 수량을 구합니다."}$q$::jsonb,'등록');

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
grant execute on function school_private.may_read_exam_image(text) to gap_authenticated;
create policy exam_image_read on storage.objects for select to gap_authenticated using
 (bucket_id='exam-images' and (owner_id=auth.uid()::text or school_private.may_read_exam_image(name)));
create policy exam_image_add on storage.objects for insert to gap_authenticated with check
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

create table public.exam_rounds (
 id uuid primary key default gen_random_uuid(),
 course text not null check(length(trim(course)) between 1 and 120),
 round_no int not null check(round_no>0),
 target int not null default 20 check(target between 1 and 60),
 points int not null default 100 check(points between 1 and 6000),
 items jsonb not null default '[]' check(jsonb_typeof(items)='array' and jsonb_array_length(items)<=60),
 active_item int not null default 0,
 revision int not null default 1,
 exam_id bigint unique references public.school_exams(id),
 unique(course,round_no)
);
alter table public.exam_rounds enable row level security;
revoke all on public.exam_rounds from public,gap_anon,gap_authenticated;
grant select on public.exam_rounds to gap_authenticated;
create policy round_read on public.exam_rounds for select to gap_authenticated using(school_private.can_manage(course));

insert into public.exam_rounds(course,round_no,exam_id)
select course,row_number() over(partition by course order by id),id from public.school_exams;

lock table public.question_bank in access exclusive mode;
do $$ declare original int; copied int;
begin
 select count(*) into original from public.question_bank;
 if original>0 then
 insert into public.exam_rounds(course,round_no,items)
 select '파이썬 기초',coalesce((select max(round_no)+1 from public.exam_rounds where course='파이썬 기초'),1),
 jsonb_agg((content-'chapter'-'title')||jsonb_build_object('weight',5) order by content->>'chapter',content->>'title',id)
 from public.question_bank returning jsonb_array_length(items) into copied;
 if copied<>original then raise exception '문항 이전 수 불일치';end if;
 end if;
end $$;
drop table public.question_bank;

create function public.round_create(c text,n int) returns uuid language plpgsql security definer set search_path='' as $$
declare rid uuid;begin
 c:=trim(c);
 if not school_private.can_manage(c) or c='' then raise exception '과정 권한을 확인하세요';end if;
 perform pg_advisory_xact_lock(hashtextextended(c,0));
 select id into rid from public.exam_rounds where course=c and round_no=n;
 if found then return rid;end if;
 if n<>(select coalesce(max(round_no),0)+1 from public.exam_rounds where course=c) then raise exception '회차 목록을 다시 여세요';end if;
 insert into public.exam_rounds(course,round_no) values(c,n) returning id into rid;return rid;
end $$;
create function public.round_save(rid uuid,rev int,qs jsonb,goal int,marks int,idx int,c text) returns int language plpgsql security definer set search_path='' as $$
declare ver int;begin
 update public.exam_rounds set items=qs,target=goal,points=marks,active_item=greatest(0,idx),course=trim(c),revision=revision+1
 where id=rid and revision=rev and exam_id is null and school_private.can_manage(course) and school_private.can_manage(trim(c))
 returning revision into ver;
 if not found then raise exception '다른 변경 또는 공개가 있었습니다. 목록에서 다시 열어 주세요.';end if;
 return ver;
end $$;
create function public.round_publish(rid uuid,rev int,op timestamptz,cl timestamptz,release_at timestamptz) returns bigint language plpgsql security definer set search_path='' as $$
declare r public.exam_rounds; eid bigint;
begin
 select * into strict r from public.exam_rounds where id=rid for update;
 if not school_private.can_manage(r.course) then raise exception '과정 권한을 확인하세요';end if;
 if r.exam_id is not null then return r.exam_id;end if;
 if r.revision<>rev then raise exception '최근 저장 내용을 다시 여세요';end if;
 if jsonb_array_length(r.items)<>r.target or (select sum((q->>'weight')::int) from jsonb_array_elements(r.items) q)<>r.points then raise exception '목표 문항 수와 총배점을 확인하세요';end if;
 if op is null or cl is null or release_at is null or cl<=op or release_at<op then raise exception '일정을 확인하세요';end if;
 eid:=public.publish_school_exam(r.course,r.round_no||'회차 시험',r.items,op,cl,release_at);
 update public.exam_rounds set exam_id=eid,revision=revision+1 where id=rid;return eid;
end $$;
revoke all on function public.round_create(text,int),public.round_save(uuid,int,jsonb,int,int,int,text),public.round_publish(uuid,int,timestamptz,timestamptz,timestamptz) from public,gap_anon;
grant execute on function public.round_create(text,int),public.round_save(uuid,int,jsonb,int,int,int,text),public.round_publish(uuid,int,timestamptz,timestamptz,timestamptz) to gap_authenticated;
revoke execute on function public.publish_school_exam(text,text,jsonb,timestamptz,timestamptz,timestamptz) from gap_authenticated;

create or replace function school_private.may_read_exam_image(path text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.school_admins where user_id=auth.uid()) or exists(
  select 1 from public.exam_rounds r where school_private.can_manage(r.course)
   and r.items @> jsonb_build_array(jsonb_build_object('material',jsonb_build_object('type','image','path',path))))
 or exists(
  select 1 from public.school_exams e join public.school_members m on m.course=e.course
  where m.user_id=auth.uid() and m.joined_at is not null and (e.opens_at<=now() or m.member_kind='professor')
  and e.questions @> jsonb_build_array(jsonb_build_object('material',jsonb_build_object('type','image','path',path))))
$$;

CREATE TABLE school_private.account_keys(owner_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE, ciphertext text);
CREATE TABLE school_private.transfers(id text PRIMARY KEY, created_at timestamptz DEFAULT now(), report jsonb NOT NULL);
CREATE TABLE school_private.login_limits(id text PRIMARY KEY, starts_at timestamptz NOT NULL, attempts integer NOT NULL);
