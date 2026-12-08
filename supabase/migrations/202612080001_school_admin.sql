begin;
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
revoke all on public.school_admins,public.school_members,public.achievement_events from anon,authenticated;
grant select on public.school_admins,public.school_members,public.achievement_events to authenticated;
create policy own_admin on public.school_admins for select to authenticated using(user_id=(select auth.uid()));
create policy read_member on public.school_members for select to authenticated using(user_id=(select auth.uid()) or exists(select 1 from public.school_admins));
create policy read_achievements on public.achievement_events for select to authenticated using(member_id=(select auth.uid()) or exists(select 1 from public.school_admins));
create view public.current_achievements with(security_invoker=true) as select distinct on(member_id,metric,item) * from public.achievement_events order by member_id,metric,item,id desc;
revoke all on public.current_achievements from public,anon,authenticated;
grant select on public.current_achievements to authenticated,service_role;
grant all on public.school_admins,public.school_members,public.achievement_events to service_role;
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
commit;
