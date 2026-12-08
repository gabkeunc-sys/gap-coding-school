begin;
drop function if exists public.join_school(text);
drop function if exists school_private.set_owner();
create or replace function school_private.add_member() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.school_members(user_id,display_name,joined_at)
 values(new.id,coalesce(new.raw_user_meta_data->>'full_name',split_part(new.email,'@',1)),
 case when new.email like '%@accounts.gapcoding.invalid' then now() else null end) on conflict do nothing;
 return new;
end $$;
commit;