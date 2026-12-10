create table public.question_bank (
 id uuid primary key default gen_random_uuid(),
 content jsonb not null check (jsonb_typeof(content)='object' and content ? 'title' and content ? 'kind' and content->>'kind' in ('객관식','파이썬')),
 status text not null check (status in ('작성 중','등록')),
 revision integer not null default 1
);
alter table public.question_bank enable row level security;
revoke all on public.question_bank from public, anon, authenticated;
grant select,insert,update on public.question_bank to authenticated;
create policy bank_admin on public.question_bank to authenticated
 using (exists(select 1 from public.school_admins where user_id=(select auth.uid())))
 with check (exists(select 1 from public.school_admins where user_id=(select auth.uid())));
insert into public.question_bank(content,status) values
($q${"kind": "객관식", "chapter": "반복문", "title": "range의 끝값", "prompt": "print(*range(2, 5))의 출력은 무엇인가요?", "choices": ["2 3 4 5", "2 3 4", "3 4 5", "2 5"], "key": 1, "explanation": "시작값 2는 포함하고 끝값 5 직전에서 멈춥니다."}$q$::jsonb,'등록'),
($q${"kind": "객관식", "chapter": "입력과 수 연산", "title": "문자열과 덧셈", "prompt": "print(\"3\" + \"4\")의 출력은 무엇인가요?", "choices": ["7", "3 4", "34", "12"], "key": 2, "explanation": "두 피연산자가 문자열이므로 이어 붙여 출력합니다."}$q$::jsonb,'등록'),
($q${"kind": "파이썬", "chapter": "반복문", "title": "1부터 n까지 더하기", "prompt": "0 이상의 정수 n을 입력받아 1부터 n까지의 합을 출력하세요. n이 0이면 0을 출력하세요.", "starter": "n = int(input())", "reference": "n = int(input())\nprint(sum(range(1, n + 1)))", "cases": [{"input": "5", "output": "15"}, {"input": "0", "output": "0"}, {"input": "1", "output": "1"}, {"input": "10", "output": "55"}], "explanation": "range(1, n + 1)은 n을 포함합니다. n이 5이면 1부터 5까지 더해 15입니다."}$q$::jsonb,'등록'),
($q${"kind": "파이썬", "chapter": "입력과 수 연산", "title": "묶음 수와 남은 수량", "prompt": "0 이상의 정수를 입력받아 5개씩 묶은 묶음 수와 남은 수량을 공백으로 구분해 출력하세요.", "starter": "n = int(input())", "reference": "n = int(input())\nprint(n // 5, n % 5)", "cases": [{"input": "23", "output": "4 3"}, {"input": "5", "output": "1 0"}, {"input": "0", "output": "0 0"}, {"input": "4", "output": "0 4"}], "explanation": "정수 나눗셈으로 완성된 묶음 수를, 나머지 연산으로 남은 수량을 구합니다."}$q$::jsonb,'등록');
