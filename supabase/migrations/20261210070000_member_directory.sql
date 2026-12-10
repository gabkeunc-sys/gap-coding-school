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
revoke all on function public.member_directory(text,text,text,integer) from public,anon;
grant execute on function public.member_directory(text,text,text,integer) to authenticated;
