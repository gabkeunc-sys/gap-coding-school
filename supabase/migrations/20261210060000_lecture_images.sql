insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('lecture-images','lecture-images',false,5242880,array['image/png','image/jpeg','image/webp']);
create policy lecture_image_read on storage.objects for select to authenticated
using (bucket_id='lecture-images');
create policy lecture_image_upload on storage.objects for insert to authenticated
with check (bucket_id='lecture-images' and exists (
 select 1 from public.school_admins where user_id=(select auth.uid())
));
