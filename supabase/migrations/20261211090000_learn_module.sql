-- E-Learning (/learn): online courses (video / reading / file lessons + a quiz) for three kinds of learner
-- that all end in one registry, lrn_learners:
--   account  = a personal Tools login (the SHE team: จป.วิชาชีพ, environmental officers)
--   employee = a frontline employee who enters with employee code + PIN through a company link (built later)
--   external = a contractor / visitor who enters through the same link (built later)
-- Owner decisions, 11 Dec 2026: module at /learn; Tools admins make central courses (company_id = 'all'),
-- each company's SHE team makes courses for its own company; answers are graded on the server only.
-- Every table is service_role only: RLS on, no policies, nothing granted to anon / authenticated.

create table public.lrn_courses (
  id uuid primary key default gen_random_uuid(),
  -- owner company; 'all' = central course made by a Tools admin and offered to every company
  company_id text not null check (company_id ~ '^[a-z0-9_-]{1,40}$'),
  title text not null check (length(btrim(title)) between 1 and 160),
  description text not null default '' check (length(description) <= 4000),
  cover_path text check (length(cover_path) <= 300),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  -- 0 = never published; every publish adds one, and results keep the version they were earned on
  version integer not null default 0 check (version >= 0),
  audience text[] not null default '{account}'
    check (cardinality(audience) between 1 and 3 and audience <@ array['account','employee','external']::text[]),
  pass_percent integer not null default 80 check (pass_percent between 1 and 100),
  max_attempts integer check (max_attempts between 1 and 20),      -- null = unlimited
  draw_count integer check (draw_count between 1 and 200),         -- null = every active question
  shuffle_options boolean not null default true,
  reveal text not null default 'wrong' check (reveal in ('none','wrong','full')),
  valid_months integer check (valid_months between 1 and 120),     -- null = the result never expires
  sequential boolean not null default true,
  master_course_id uuid references public.training_course_master(id) on delete set null,
  created_by text not null,
  updated_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index lrn_courses_company on public.lrn_courses(company_id, status, updated_at desc);

create table public.lrn_lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.lrn_courses(id) on delete cascade,
  position integer not null check (position >= 0),
  type text not null check (type in ('video','reading','file','quiz')),
  title text not null check (length(btrim(title)) between 1 and 160),
  required boolean not null default true,
  video_provider text check (video_provider in ('youtube','storage')),
  video_ref text check (length(video_ref) <= 300),                 -- YouTube id, or object path in learn-files
  duration_sec integer check (duration_sec between 1 and 86400),
  body text not null default '' check (length(body) <= 60000),
  file_path text check (length(file_path) <= 300),
  file_name text not null default '' check (length(file_name) <= 200),
  min_seconds integer not null default 0 check (min_seconds between 0 and 3600),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lrn_lessons_course on public.lrn_lessons(course_id, position);
-- One quiz per course: its questions are the course's question bank.
create unique index lrn_lessons_one_quiz on public.lrn_lessons(course_id) where type = 'quiz';

create table public.lrn_questions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.lrn_courses(id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  type text not null default 'single' check (type in ('single','multi')),
  prompt text not null check (length(btrim(prompt)) between 1 and 2000),
  image_path text check (length(image_path) <= 300),
  explanation text not null default '' check (length(explanation) <= 2000),
  points integer not null default 1 check (points between 1 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index lrn_questions_course on public.lrn_questions(course_id, position);

create table public.lrn_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.lrn_questions(id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  label text not null check (length(btrim(label)) between 1 and 500),
  is_correct boolean not null default false
);
create index lrn_options_question on public.lrn_options(question_id, position);

-- Secret per-company entry link (QR) for learners without a login. Used from build step 5.
create table public.lrn_links (
  id uuid primary key default gen_random_uuid(),
  company_id text not null references public.company_settings(company_id),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{24,64}$'),
  label text not null default '' check (length(label) <= 80),
  course_id uuid references public.lrn_courses(id) on delete cascade,   -- null = every course of the company
  is_active boolean not null default true,
  created_by text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by text
);
create index lrn_links_company on public.lrn_links(company_id, created_at desc);

create table public.lrn_learners (
  id uuid primary key default gen_random_uuid(),
  -- 'admin' for Tools admins, so no foreign key to company_settings
  company_id text not null check (company_id ~ '^[a-z0-9_-]{1,40}$'),
  kind text not null check (kind in ('account','employee','external')),
  account_table text check (account_table in ('admin_accounts','company_users','tools_users')),
  account_id text check (length(account_id) <= 64),
  username text check (length(username) <= 120),
  employee_source text check (employee_source in ('company_employees','ppe_employees')),
  employee_id uuid,
  emp_code text check (length(emp_code) <= 40),
  personnel_id uuid references public.she_personnel(id) on delete set null,
  display_name text not null check (length(btrim(display_name)) between 1 and 160),
  department text not null default '' check (length(department) <= 120),
  org_name text not null default '' check (length(org_name) <= 160),
  phone text not null default '' check (length(phone) <= 30),
  pin_hash text,
  pin_set_at timestamptz,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  check (
    (kind = 'account' and account_table is not null and account_id is not null)
    or (kind = 'employee' and employee_source is not null and employee_id is not null)
    or (kind = 'external' and length(btrim(phone)) between 6 and 30)
  )
);
create unique index lrn_learners_account on public.lrn_learners(account_table, account_id) where kind = 'account';
create unique index lrn_learners_employee on public.lrn_learners(company_id, employee_source, employee_id) where kind = 'employee';
create unique index lrn_learners_external on public.lrn_learners(company_id, phone) where kind = 'external';
create index lrn_learners_company on public.lrn_learners(company_id, kind);

-- One learner in one course. A result that has expired is retaken as a new row with cycle + 1.
create table public.lrn_enrollments (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.lrn_learners(id) on delete cascade,
  course_id uuid not null references public.lrn_courses(id) on delete restrict,
  company_id text not null check (company_id ~ '^[a-z0-9_-]{1,40}$'),   -- the learner's company when enrolled
  cycle integer not null default 1 check (cycle >= 1),
  course_version integer not null check (course_version >= 1),
  status text not null default 'in_progress' check (status in ('in_progress','passed','failed')),
  identity_method text not null check (identity_method in ('account','emp_pin','self_declared')),
  best_percent integer check (best_percent between 0 and 100),
  extra_attempts integer not null default 0 check (extra_attempts between 0 and 50),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  expires_at timestamptz,
  pass_code text unique check (pass_code ~ '^[A-Z0-9]{8,16}$'),
  unique (learner_id, course_id, cycle)
);
create index lrn_enrollments_course on public.lrn_enrollments(course_id, status);
create index lrn_enrollments_company on public.lrn_enrollments(company_id, started_at desc);

create table public.lrn_lesson_progress (
  enrollment_id uuid not null references public.lrn_enrollments(id) on delete cascade,
  lesson_id uuid not null references public.lrn_lessons(id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress','completed')),
  -- furthest point of the video the server has accepted; the player cannot seek past it
  max_position_sec integer not null default 0 check (max_position_sec >= 0),
  seconds_spent integer not null default 0 check (seconds_spent >= 0),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (enrollment_id, lesson_id)
);

-- One sitting of the quiz. detail is the graded snapshot (questions, options, what was chosen) written
-- at submit, so a later edit of the question bank never changes a recorded result.
create table public.lrn_attempts (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid not null references public.lrn_enrollments(id) on delete cascade,
  lesson_id uuid references public.lrn_lessons(id) on delete set null,
  attempt_no integer not null check (attempt_no >= 1),
  question_ids uuid[] not null,
  option_order jsonb not null default '{}'::jsonb,
  detail jsonb,
  score integer check (score >= 0),
  max_score integer check (max_score >= 0),
  percent integer check (percent between 0 and 100),
  passed boolean,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  unique (enrollment_id, attempt_no)
);

-- Entry attempts through a link: PIN guesses and per-link rate limiting. Used from build step 5.
create table public.lrn_access_log (
  id bigint generated always as identity primary key,
  link_id uuid references public.lrn_links(id) on delete cascade,
  company_id text not null,
  emp_code text not null default '',
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index lrn_access_log_recent on public.lrn_access_log(company_id, emp_code, created_at desc);

create function public.lrn_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
create trigger lrn_courses_touch before update on public.lrn_courses for each row execute function public.lrn_touch();
create trigger lrn_lessons_touch before update on public.lrn_lessons for each row execute function public.lrn_touch();
create trigger lrn_questions_touch before update on public.lrn_questions for each row execute function public.lrn_touch();
revoke all on function public.lrn_touch() from public, anon, authenticated;
grant execute on function public.lrn_touch() to service_role;

alter table public.lrn_courses enable row level security;
alter table public.lrn_lessons enable row level security;
alter table public.lrn_questions enable row level security;
alter table public.lrn_options enable row level security;
alter table public.lrn_links enable row level security;
alter table public.lrn_learners enable row level security;
alter table public.lrn_enrollments enable row level security;
alter table public.lrn_lesson_progress enable row level security;
alter table public.lrn_attempts enable row level security;
alter table public.lrn_access_log enable row level security;
revoke all on public.lrn_courses, public.lrn_lessons, public.lrn_questions, public.lrn_options, public.lrn_links,
  public.lrn_learners, public.lrn_enrollments, public.lrn_lesson_progress, public.lrn_attempts, public.lrn_access_log
  from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.lrn_courses to service_role;
grant select, insert, update, delete on public.lrn_lessons to service_role;
grant select, insert, update, delete on public.lrn_questions to service_role;
grant select, insert, update, delete on public.lrn_options to service_role;
grant select, insert, update, delete on public.lrn_links to service_role;
grant select, insert, update, delete on public.lrn_learners to service_role;
grant select, insert, update, delete on public.lrn_enrollments to service_role;
grant select, insert, update, delete on public.lrn_lesson_progress to service_role;
grant select, insert, update, delete on public.lrn_attempts to service_role;
grant select, insert, update, delete on public.lrn_access_log to service_role;
grant usage, select on sequence public.lrn_access_log_id_seq to service_role;

-- Private bucket for uploaded videos, PDFs and pictures; every read goes through a signed URL from the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('learn-files', 'learn-files', false, 209715200,
    array['video/mp4','video/webm','application/pdf','image/jpeg','image/png','image/webp'])
  on conflict (id) do nothing;

-- Home card: hidden until the first course is ready (an admin switches it on in the home-card settings).
alter table public.tools_home_cards drop constraint tools_home_cards_id_check;
alter table public.tools_home_cards add constraint tools_home_cards_id_check
  check (id in ('ppe','chemical','permit','inspection','she-workforce','procurement','visitor','inspect','first-aid','ohse','learn'));
insert into public.tools_home_cards (id, name, description, is_visible) values
  ('learn', 'E-Learning', 'หลักสูตรออนไลน์ของ EA SHE — ดูวิดีโอ อ่านเนื้อหา แล้วทำแบบทดสอบ ติดตามผลการเรียนรายบุคคล', false)
on conflict (id) do nothing;

comment on table public.lrn_courses is 'E-Learning courses. company_id ''all'' = central course by a Tools admin; otherwise owned by that company''s SHE team.';
comment on table public.lrn_learners is 'One row per learner of any kind (account / employee / external); every result points here.';
comment on table public.lrn_attempts is 'Quiz sittings. detail = graded snapshot written at submit; correct answers never leave the server before that.';
