-- Replace the placeholder password, run this in the Supabase SQL editor, then
-- connect through the pooler as user anlio_readonly.<project-ref>.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anlio_readonly') then
    create role anlio_readonly login password 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD';
  else
    alter role anlio_readonly password 'REPLACE_WITH_A_LONG_RANDOM_PASSWORD';
  end if;
end
$$;

grant usage on schema public to anlio_readonly;
grant select on all tables in schema public to anlio_readonly;
alter default privileges in schema public grant select on tables to anlio_readonly;
alter role anlio_readonly set default_transaction_read_only = on;
alter role anlio_readonly set statement_timeout = '10s';
