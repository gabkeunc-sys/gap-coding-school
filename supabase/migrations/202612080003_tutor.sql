create table school_private.tutor_usage(member_id uuid references auth.users on delete cascade,day date,turns integer not null,primary key(member_id,day));
create function public.take_tutor_turn() returns boolean language plpgsql security definer set search_path='' as $$declare n int;begin
if auth.uid() is null then return false;end if;
insert into school_private.tutor_usage values(auth.uid(),current_date,1) on conflict(member_id,day) do update set turns=tutor_usage.turns+1 where tutor_usage.turns<30 returning turns into n;
return n is not null;end $$;
revoke all on function public.take_tutor_turn() from public,anon;grant execute on function public.take_tutor_turn() to authenticated;
