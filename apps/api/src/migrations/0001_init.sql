-- Lantern initial schema (PostgreSQL / PGlite compatible)

create table if not exists institutions (
  id uuid primary key,
  name text not null,
  slug text not null unique,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key,
  institution_id uuid not null references institutions(id) on delete cascade,
  email text not null,
  password_hash text not null,
  display_name text not null,
  role text not null check (role in ('admin', 'instructor', 'student')),
  status text not null default 'active',
  created_at timestamptz not null default now()
);
create unique index if not exists users_email_lower_idx on users (lower(email));

create table if not exists sessions (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists courses (
  id uuid primary key,
  institution_id uuid not null references institutions(id) on delete cascade,
  name text not null,
  code text not null default '',
  term text not null default '',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists enrollments (
  course_id uuid not null references courses(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('instructor', 'student')),
  created_at timestamptz not null default now(),
  primary key (course_id, user_id)
);

create table if not exists assignments (
  id uuid primary key,
  course_id uuid not null references courses(id) on delete cascade,
  title text not null,
  instructions text not null default '',
  due_at timestamptz,
  settings jsonb not null default '{}'::jsonb,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists submissions (
  id uuid primary key,
  assignment_id uuid not null references assignments(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  title text not null,
  original_filename text,
  mime text,
  size_bytes integer not null default 0,
  sha256 text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'complete', 'failed')),
  failure_reason text,
  words_total integer not null default 0,
  language text,
  storage_key text,
  display_text text,
  structure jsonb,
  metadata jsonb,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  deleted_at timestamptz
);
create index if not exists submissions_assignment_idx on submissions (assignment_id);
create index if not exists submissions_student_idx on submissions (student_id);

create table if not exists sources (
  id uuid primary key,
  repository text not null,
  external_id text,
  url text,
  title text not null,
  authors text,
  published_at timestamptz,
  license text,
  attribution text,
  content_hash text not null,
  words_total integer not null default 0,
  content text not null,
  institution_id uuid references institutions(id) on delete set null,
  added_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (repository, content_hash)
);
create index if not exists sources_repository_idx on sources (repository);

create table if not exists fingerprints (
  hash bigint not null,
  source_id uuid not null references sources(id) on delete cascade,
  pos integer not null
);
create index if not exists fingerprints_hash_idx on fingerprints (hash);
create index if not exists fingerprints_source_idx on fingerprints (source_id);

create table if not exists reports (
  id uuid primary key,
  submission_id uuid not null references submissions(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'complete', 'failed')),
  revision integer not null default 1,
  settings jsonb not null default '{}'::jsonb,
  analysis jsonb not null default '{}'::jsonb,
  score_pct integer,
  matched_words integer,
  total_words integer,
  engine_version text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists reports_submission_idx on reports (submission_id, revision);

create table if not exists matches (
  id uuid primary key,
  report_id uuid not null references reports(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  query_start integer not null,
  query_end integer not null,
  token_count integer not null,
  source_start integer,
  source_end integer,
  exactness real not null default 1,
  in_quotes boolean not null default false,
  has_citation boolean not null default false,
  group_label text not null,
  rank_score real not null default 0
);
create index if not exists matches_report_idx on matches (report_id);

create table if not exists ai_reports (
  id uuid primary key,
  submission_id uuid not null references submissions(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'complete', 'failed')),
  eligible boolean not null default false,
  reason text,
  language text,
  model_version text not null,
  overall_pct integer,
  flagged_sentences integer not null default 0,
  total_sentences integer not null default 0,
  abstained boolean not null default false,
  band text not null default 'not_eligible',
  limitations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists ai_reports_submission_idx on ai_reports (submission_id);

create table if not exists ai_sentences (
  ai_report_id uuid not null references ai_reports(id) on delete cascade,
  idx integer not null,
  char_start integer not null,
  char_end integer not null,
  score real not null,
  flagged boolean not null default false,
  primary key (ai_report_id, idx)
);

create table if not exists api_keys (
  id uuid primary key,
  institution_id uuid not null references institutions(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{read,write}',
  created_by uuid references users(id) on delete set null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists webhooks (
  id uuid primary key,
  institution_id uuid not null references institutions(id) on delete cascade,
  url text not null,
  event_types text[] not null,
  secret text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists webhook_deliveries (
  id uuid primary key,
  webhook_id uuid not null references webhooks(id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'delivered', 'failed')),
  attempts integer not null default 0,
  last_attempt_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  response_status integer,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists webhook_deliveries_webhook_idx on webhook_deliveries (webhook_id);

create table if not exists audit_log (
  id bigserial primary key,
  institution_id uuid,
  actor_id uuid,
  action text not null,
  entity text,
  entity_id text,
  detail jsonb not null default '{}'::jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_institution_idx on audit_log (institution_id, created_at desc);

create table if not exists jobs (
  id bigserial primary key,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  priority integer not null default 0,
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists jobs_queue_idx on jobs (status, priority desc, id);

create table if not exists eula_acceptances (
  id uuid primary key,
  user_id uuid not null references users(id) on delete cascade,
  version text not null,
  currency text not null default 'USD',
  accepted_at timestamptz not null default now(),
  unique (user_id, version)
);

create table if not exists corpus_syncs (
  id uuid primary key,
  provider text not null,
  status text not null default 'running' check (status in ('running', 'complete', 'failed')),
  query text,
  added integer not null default 0,
  skipped integer not null default 0,
  errors integer not null default 0,
  detail jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
