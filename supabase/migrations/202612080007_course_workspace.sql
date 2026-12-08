create table public.course_preferences(course text primary key, goal text not null default '', sequence text[] not null default '{}', pass_mark int not null default 80 check(pass_mark between 0 and 100));
create table public.school_exams(id bigint generated always as identity primary key, course text not null, title text not null, questions jsonb not null, opens_at timestamptz not null, closes_at timestamptz not null check(closes_at>opens_at), results_at timestamptz not null, author uuid references auth.users on delete set null);
create table school_private.exam_keys(exam_id bigint primary key references public.school_exams on delete cascade, answers jsonb not null);
create table public.school_exam_attempts(exam_id bigint references public.school_exams on delete cascade, member_id uuid references auth.users on delete cascade, answers jsonb not null, score int check(score between 0 and 100), submitted_at timestamptz, primary key(exam_id,member_id));
alter table public.course_preferences enable row level security;
alter table public.school_exams enable row level security;
alter table public.school_exam_attempts enable row level security;
revoke all on public.course_preferences,public.school_exams,public.school_exam_attempts from public,anon,authenticated;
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
revoke all on function public.course_workspace(text),public.save_course_preferences(text,text,text[],int),public.publish_school_exam(text,text,jsonb,timestamptz,timestamptz,timestamptz),public.answer_school_exam(bigint,jsonb,boolean) from public,anon;
grant execute on function public.course_workspace(text),public.save_course_preferences(text,text,text[],int),public.publish_school_exam(text,text,jsonb,timestamptz,timestamptz,timestamptz),public.answer_school_exam(bigint,jsonb,boolean) to authenticated;