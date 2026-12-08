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