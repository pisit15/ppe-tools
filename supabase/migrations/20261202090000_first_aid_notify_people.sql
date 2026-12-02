-- First Aid · 2 Dec 2026
-- A LINE message to chosen people each time medicine is taken from a point: what was taken, by whom, and what the
-- point still holds. The people are EA SHE Tools accounts linked to the LINE OA (line_links); an "add friend" alone
-- does not say who someone is, so only linked accounts can be chosen.
--
-- 24 Nov a session applied a migration named first_aid_notify (fa_company_settings.notify_enabled,
-- notify_line_group_id, notify_telegram_chat_id and the table fa_notify_log) but its file and code never reached the
-- repository. The statements below recreate exactly those objects with "if not exists", so a fresh database matches
-- production and nothing changes where they already exist. New here: notify_line_people.

alter table public.fa_company_settings
  add column if not exists notify_enabled boolean not null default false,
  add column if not exists notify_line_group_id text,
  add column if not exists notify_telegram_chat_id bigint,
  -- 'company_users:<id>' / 'tools_users:<id>' / 'admin_accounts:<id>' — the account, not the LINE user id, so a person
  -- who unlinks or is deactivated stops receiving without anyone editing this list.
  add column if not exists notify_line_people text[] not null default '{}';
alter table public.fa_company_settings drop constraint if exists fa_company_settings_notify_people;
alter table public.fa_company_settings add constraint fa_company_settings_notify_people check (cardinality(notify_line_people) <= 20);

create table if not exists public.fa_notify_log (
  id bigint generated always as identity primary key,
  company_id text not null,
  document_id uuid,
  kind text not null check (kind in ('issue','test')),
  channel text not null check (channel in ('line','telegram')),
  target text not null,
  http_status integer,
  error text,
  sent_at timestamptz not null default now()
);
create index if not exists fa_notify_log_company on public.fa_notify_log(company_id, sent_at desc);
alter table public.fa_notify_log enable row level security;
revoke all on public.fa_notify_log from public, anon, authenticated;
grant select, insert, update, delete on public.fa_notify_log to service_role;
grant usage, select on sequence public.fa_notify_log_id_seq to service_role;
