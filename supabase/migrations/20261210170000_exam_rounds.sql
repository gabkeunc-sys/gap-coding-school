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
revoke all on public.exam_rounds from public,anon,authenticated;
grant select on public.exam_rounds to authenticated;
create policy round_read on public.exam_rounds for select to authenticated using(school_private.can_manage(course));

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
revoke all on function public.round_create(text,int),public.round_save(uuid,int,jsonb,int,int,int,text),public.round_publish(uuid,int,timestamptz,timestamptz,timestamptz) from public,anon;
grant execute on function public.round_create(text,int),public.round_save(uuid,int,jsonb,int,int,int,text),public.round_publish(uuid,int,timestamptz,timestamptz,timestamptz) to authenticated;
revoke execute on function public.publish_school_exam(text,text,jsonb,timestamptz,timestamptz,timestamptz) from authenticated;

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
