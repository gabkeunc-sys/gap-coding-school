do $migration$
declare d text:=pg_get_functiondef('public.course_workspace(text)'::regprocedure);begin
d:=replace(d,'''exam'',e.title,''name''','''exam_id'',e.id,''exam'',e.title,''name''');
d:=replace(d,'case when a.submitted_at is null then a.answers end','case when a.submitted_at is null or now()>=e.results_at then a.answers end');
d:=replace(d,'''submitted'',a.submitted_at','''correct'',case when a.submitted_at is not null and now()>=e.results_at and now()>=e.closes_at then (select keys.answers from school_private.exam_keys keys where keys.exam_id=e.id) end,''submitted'',a.submitted_at');
execute d;end $migration$;