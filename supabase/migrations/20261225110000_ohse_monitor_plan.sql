-- SHE Data Center: monitoring rounds from the signed yearly plan, and rounds SHE recorded as not measured.
-- The page compares these rounds with the results already in ohse_documents. Nothing in ohse_documents changes here.
-- Access only through service_role API routes (RLS on, no policies, no anon/authenticated grants).

create table public.ohse_monitor_plan (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  plan_year smallint not null check (plan_year between 2020 and 2100),
  section_id uuid not null references public.ohse_sections(id) on delete cascade,
  item_key text not null check (item_key ~ '^[A-Za-z0-9._-]{1,40}$'),
  title text not null check (length(btrim(title)) between 1 and 120),
  -- weekly / monthly / only the months listed in "months"
  frequency text not null check (frequency in ('weekly', 'monthly', 'months')),
  months smallint[] not null default '{}' check (months <@ array[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
  -- words in the title or file name that send a result to this item; empty = everything else in the section
  match_words text[] not null default '{}',
  source_document_id uuid references public.ohse_documents(id) on delete set null,
  note text check (note is null or length(note) <= 500),
  sort_order integer not null default 0,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, plan_year, item_key),
  check ((frequency = 'months') = (cardinality(months) > 0))
);
create index ohse_monitor_plan_company_idx on public.ohse_monitor_plan (company_id, plan_year, sort_order);
create index ohse_monitor_plan_section_idx on public.ohse_monitor_plan (section_id);
create index ohse_monitor_plan_source_idx on public.ohse_monitor_plan (source_document_id) where source_document_id is not null;

create table public.ohse_monitor_skips (
  id uuid primary key default gen_random_uuid(),
  company_id text not null,
  plan_id uuid not null references public.ohse_monitor_plan(id) on delete cascade,
  period text not null check (period ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  reason text not null check (reason in ('no_production', 'postponed', 'other')),
  note text check (note is null or length(note) <= 300),
  created_by text,
  created_at timestamptz not null default now(),
  unique (plan_id, period)
);
create index ohse_monitor_skips_company_idx on public.ohse_monitor_skips (company_id);

alter table public.ohse_monitor_plan enable row level security;
alter table public.ohse_monitor_skips enable row level security;
revoke all on public.ohse_monitor_plan from anon, authenticated;
revoke all on public.ohse_monitor_skips from anon, authenticated;
grant select, insert, update, delete on public.ohse_monitor_plan to service_role;
grant select, insert, update, delete on public.ohse_monitor_skips to service_role;

comment on table public.ohse_monitor_plan is 'SHE Data Center: planned monitoring rounds per company and year (one row per monitoring item).';
comment on table public.ohse_monitor_skips is 'SHE Data Center: planned rounds recorded as not measured, with the reason. They no longer count as missing.';

-- AMT 2026, from the signed plan AMT_SE-DOC-202603-0002 (items 2.1.7, 2.2.1-2.2.9) and master list AHS-024 of 3 Apr 2026
insert into public.ohse_monitor_plan
  (company_id, plan_year, section_id, item_key, title, frequency, months, match_words, source_document_id, note, sort_order, created_by)
select 'amt', 2026, s.id, v.item_key, v.title, v.frequency, v.months::smallint[], v.words::text[],
  (select d.id from public.ohse_documents d where d.company_id = 'amt' and d.file_path is not null and d.file_name like '%AMT_SE-DOC-202603-0002%' limit 1),
  'แผน AMT_SE-DOC-202603-0002 และ Master list AHS-024 (3 เม.ย. 2569)', v.sort_order, 'migration'
from (values
  ('5.1.1', 'wastewater',      'น้ำเสียและน้ำทิ้ง',                'weekly',  '{}',     '{}',                    10),
  ('5.1.1', 'canteen',         'น้ำทิ้งโรงอาหาร',                 'monthly', '{}',     '{canteen,โรงอาหาร}',     20),
  ('5.1.2', 'surface-water',   'น้ำผิวดิน',                      'months',  '{2,10}', '{}',                    30),
  ('5.1.2', 'retention-pond',  'Retention pond',                'monthly', '{}',     '{retention}',           40),
  ('5.1.3', 'soil',            'ดิน',                           'months',  '{5}',    '{}',                    50),
  ('5.1.4', 'groundwater',     'น้ำใต้ดิน',                      'months',  '{5}',    '{}',                    60),
  ('5.1.5', 'noise',           'เสียงและการสั่นสะเทือน',          'months',  '{10}',   '{}',                    70),
  ('5.1.6', 'stack',           'ปล่องระบาย',                     'months',  '{2,10}', '{}',                    80),
  ('5.1.7', 'ambient-air',     'คุณภาพอากาศรอบโรงงาน',           'months',  '{2}',    '{}',                    90),
  ('5.1.7', 'bluetech-air',    'คุณภาพอากาศ สถานีบลูเทคซิตี้',      'monthly', '{}',     '{.xls}',               100)
) as v(code, item_key, title, frequency, months, words, sort_order)
join public.ohse_sections s on s.company_id = 'amt' and s.code = v.code;
