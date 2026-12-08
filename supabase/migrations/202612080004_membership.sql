begin;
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
revoke all on function public.join_school(text) from public,anon;
grant execute on function public.join_school(text) to authenticated;
create function public.is_joined_member() returns boolean language sql stable security invoker set search_path='' as $$select exists(select from public.school_members where user_id=auth.uid() and joined_at is not null)$$;
revoke all on function public.is_joined_member() from public,anon;grant execute on function public.is_joined_member() to authenticated;
create policy joined_drafts on public.python_drafts as restrictive to authenticated using(public.is_joined_member()) with check(public.is_joined_member());
alter function public.submit_python(uuid,text,text,jsonb,boolean) set schema school_private;
alter function public.take_tutor_turn() set schema school_private;
create function public.submit_python(attempt uuid,exercise text,source text,results jsonb,used_hint boolean) returns int language plpgsql security definer set search_path='' as $$begin
if not public.is_joined_member() then raise exception '회원가입이 필요합니다.';end if;
return school_private.submit_python(attempt,exercise,source,results,used_hint);end $$;
create function public.take_tutor_turn() returns boolean language sql security definer set search_path='' as $$select case when public.is_joined_member() then school_private.take_tutor_turn() else false end$$;
revoke all on function school_private.submit_python(uuid,text,text,jsonb,boolean),school_private.take_tutor_turn() from public,anon,authenticated;
revoke all on function public.submit_python(uuid,text,text,jsonb,boolean),public.take_tutor_turn() from public,anon;
grant execute on function public.submit_python(uuid,text,text,jsonb,boolean),public.take_tutor_turn() to authenticated;
commit;