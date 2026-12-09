create table public.school_logins (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.school_members(user_id) on delete cascade,
  signed_in_at timestamptz not null
);
create index school_logins_recent on public.school_logins(signed_in_at desc, id desc);
alter table public.school_logins enable row level security;
revoke all on public.school_logins from public, anon, authenticated;
grant select on public.school_logins to authenticated;
create policy admin_reads_logins on public.school_logins for select to authenticated
  using (exists (select 1 from public.school_admins where user_id=(select auth.uid())));

create function school_private.record_school_login() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.school_logins(member_id,signed_in_at)
    select user_id,coalesce(new.created_at,now()) from public.school_members where user_id=new.user_id;
  return new;
end;
$$;
revoke all on function school_private.record_school_login() from public,anon,authenticated;

create trigger gap_record_session after insert on auth.sessions
  for each row execute function school_private.record_school_login();

insert into public.school_logins(member_id,signed_in_at)
  select s.user_id,s.created_at from auth.sessions s
  join public.school_members m on m.user_id=s.user_id where s.created_at is not null;
