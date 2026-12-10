create table public.lecture_chapters (
  id text primary key,
  content jsonb not null check (jsonb_typeof(content) = 'object' and content ?& array['title','overview','examples'] and jsonb_array_length(content->'examples') >= 5),
  revision integer not null default 1,
  created_at timestamptz not null default now()
);
alter table public.lecture_chapters enable row level security;
revoke all on public.lecture_chapters from anon, authenticated;
grant select, insert (id,content), update (content,revision) on public.lecture_chapters to authenticated;
create policy read_lectures on public.lecture_chapters for select to authenticated using (true);
create policy add_lectures on public.lecture_chapters for insert to authenticated
with check (exists(select 1 from public.school_admins where user_id=(select auth.uid())));
create policy edit_lectures on public.lecture_chapters for update to authenticated
using (exists(select 1 from public.school_admins where user_id=(select auth.uid())))
with check (exists(select 1 from public.school_admins where user_id=(select auth.uid())));
