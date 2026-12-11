create table school_private.api_settings (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  secret_id uuid unique references vault.secrets(id)
);
revoke all on school_private.api_settings from public, anon, authenticated;

create function school_private.remove_api_secret() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from vault.secrets where id=old.secret_id;
  return old;
end $$;
revoke all on function school_private.remove_api_secret() from public, anon, authenticated;
create trigger remove_api_secret after delete on school_private.api_settings
for each row execute function school_private.remove_api_secret();

create function public.account_api_settings(operation text default 'read', settings jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  account uuid := auth.uid();
  secret uuid;
  first_record boolean;
  saved jsonb;
begin
  if account is null then raise exception '로그인이 필요합니다'; end if;
  if operation not in ('read','save','import','delete') or operation is null then raise exception '지원하지 않는 작업입니다'; end if;
  if operation in ('save','import') and (
    jsonb_typeof(settings) is distinct from 'object' or
    coalesce(settings->>'format','') not in ('chat','messages','gemini') or
    coalesce(settings->>'endpoint','') !~ '^https://[^[:space:]]+$' or
    length(btrim(coalesce(settings->>'model','')))=0 or
    length(btrim(coalesce(settings->>'key','')))=0 or length(settings::text)>16384
  ) then raise exception 'API 설정을 확인하세요'; end if;
  if operation <> 'read' then
    insert into school_private.api_settings(owner_id) values(account) on conflict do nothing;
    first_record := found;
    select secret_id into secret from school_private.api_settings where owner_id=account for update;
    if operation='delete' then
      update school_private.api_settings set secret_id=null where owner_id=account;
      delete from vault.secrets where id=secret;
    elsif operation='save' or first_record then
      if secret is null then
        secret := vault.create_secret(settings::text);
        update school_private.api_settings set secret_id=secret where owner_id=account;
      else
        perform vault.update_secret(secret,settings::text);
      end if;
    end if;
  end if;
  select v.decrypted_secret::jsonb into saved from school_private.api_settings a
    join vault.decrypted_secrets v on v.id=a.secret_id where a.owner_id=account;
  return saved;
end $$;
revoke all on function public.account_api_settings(text,jsonb) from public,anon;
grant execute on function public.account_api_settings(text,jsonb) to authenticated;