-- STUDYVERSE PostgreSQL Schema for Supabase
-- Run this SQL in your Supabase SQL Editor.
-- No authentication/login tables required: records are scoped by anonymous_session_id.

create extension if not exists "pgcrypto";

-- Helper function to read the caller's anonymous session ID header safely
create or replace function public.request_anonymous_session_id()
returns text
language sql
stable
as $$
  select nullif(
    coalesce(
      current_setting('request.headers', true)::json->>'x-anonymous-session-id',
      ''
    ),
    ''
  );
$$;

-- 1. study_sessions
create table if not exists public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  anonymous_session_id text not null check (char_length(anonymous_session_id) between 8 and 128),
  title text not null check (char_length(title) between 1 and 200),
  original_content text not null,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'hi', 'mr')),
  summary_data jsonb,
  mindmap_data jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_study_sessions_anon
  on public.study_sessions (anonymous_session_id, updated_at desc);

-- 2. saved_concepts (LineLens & Difficult Concepts)
create table if not exists public.saved_concepts (
  id uuid primary key default gen_random_uuid(),
  anonymous_session_id text not null check (char_length(anonymous_session_id) between 8 and 128),
  study_session_id uuid references public.study_sessions(id) on delete set null,
  original_sentence text not null,
  explanation jsonb not null,
  topic text not null default 'General',
  language text not null default 'en' check (language in ('en', 'hi', 'mr')),
  is_understood boolean not null default false,
  is_difficult boolean not null default false,
  selection_count integer not null default 1 check (selection_count >= 1),
  created_at timestamptz not null default now()
);

create index if not exists idx_saved_concepts_anon
  on public.saved_concepts (anonymous_session_id, created_at desc);

create index if not exists idx_saved_concepts_session
  on public.saved_concepts (study_session_id);

-- 3. quiz_attempts
create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  anonymous_session_id text not null check (char_length(anonymous_session_id) between 8 and 128),
  study_session_id uuid references public.study_sessions(id) on delete set null,
  topic text not null default 'Study Quiz',
  difficulty text not null default 'mixed' check (difficulty in ('easy', 'medium', 'hard', 'mixed')),
  language text not null default 'en' check (language in ('en', 'hi', 'mr')),
  quiz_data jsonb not null,
  user_answers jsonb not null,
  score integer not null check (score >= 0),
  total_questions integer not null check (total_questions > 0),
  percentage numeric(5,2) not null check (percentage >= 0 and percentage <= 100),
  created_at timestamptz not null default now()
);

create index if not exists idx_quiz_attempts_anon
  on public.quiz_attempts (anonymous_session_id, created_at desc);

create index if not exists idx_quiz_attempts_session
  on public.quiz_attempts (study_session_id);

-- 4. documents (metadata for uploaded PDFs)
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  anonymous_session_id text not null check (char_length(anonymous_session_id) between 8 and 128),
  study_session_id uuid references public.study_sessions(id) on delete set null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  file_type text not null default 'application/pdf',
  created_at timestamptz not null default now()
);

create index if not exists idx_documents_anon
  on public.documents (anonymous_session_id, created_at desc);

-- Automatically maintain updated_at on study_sessions
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_study_sessions_updated_at on public.study_sessions;
create trigger trg_study_sessions_updated_at
  before update on public.study_sessions
  for each row execute function public.set_updated_at();

-- Enable Row Level Security (RLS) on every table
alter table public.study_sessions enable row level security;
alter table public.saved_concepts enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.documents enable row level security;

-- Scoped policies restricting direct client/anon access strictly to matching session header.
-- Note: Server-side requests using SUPABASE_SERVICE_ROLE_KEY still filter explicitly by anonymous_session_id.
drop policy if exists study_sessions_select_own on public.study_sessions;
create policy study_sessions_select_own on public.study_sessions
  for select using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists study_sessions_insert_own on public.study_sessions;
create policy study_sessions_insert_own on public.study_sessions
  for insert with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists study_sessions_update_own on public.study_sessions;
create policy study_sessions_update_own on public.study_sessions
  for update using (anonymous_session_id = public.request_anonymous_session_id())
  with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists study_sessions_delete_own on public.study_sessions;
create policy study_sessions_delete_own on public.study_sessions
  for delete using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists saved_concepts_select_own on public.saved_concepts;
create policy saved_concepts_select_own on public.saved_concepts
  for select using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists saved_concepts_insert_own on public.saved_concepts;
create policy saved_concepts_insert_own on public.saved_concepts
  for insert with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists saved_concepts_update_own on public.saved_concepts;
create policy saved_concepts_update_own on public.saved_concepts
  for update using (anonymous_session_id = public.request_anonymous_session_id())
  with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists saved_concepts_delete_own on public.saved_concepts;
create policy saved_concepts_delete_own on public.saved_concepts
  for delete using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists quiz_attempts_select_own on public.quiz_attempts;
create policy quiz_attempts_select_own on public.quiz_attempts
  for select using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists quiz_attempts_insert_own on public.quiz_attempts;
create policy quiz_attempts_insert_own on public.quiz_attempts
  for insert with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists quiz_attempts_delete_own on public.quiz_attempts;
create policy quiz_attempts_delete_own on public.quiz_attempts
  for delete using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists documents_select_own on public.documents;
create policy documents_select_own on public.documents
  for select using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists documents_insert_own on public.documents;
create policy documents_insert_own on public.documents
  for insert with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists documents_delete_own on public.documents;
create policy documents_delete_own on public.documents
  for delete using (anonymous_session_id = public.request_anonymous_session_id());

-- 5. exam_plans (Multi-plan Exam Sprint persistence)
create table if not exists public.exam_plans (
  id uuid primary key default gen_random_uuid(),
  anonymous_session_id text not null check (char_length(anonymous_session_id) between 8 and 128),
  subject_name text not null default '' check (char_length(subject_name) <= 200),
  exam_date text not null default '' check (char_length(exam_date) <= 32),
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  sources jsonb not null default '{}'::jsonb,
  questions jsonb,
  answers jsonb not null default '{}'::jsonb,
  study_status jsonb not null default '{}'::jsonb,
  daily_plan jsonb,
  paper_pattern jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_exam_plans_anon
  on public.exam_plans (anonymous_session_id, updated_at desc);

drop trigger if exists trg_exam_plans_updated_at on public.exam_plans;
create trigger trg_exam_plans_updated_at
  before update on public.exam_plans
  for each row execute function public.set_updated_at();

alter table public.exam_plans enable row level security;

drop policy if exists exam_plans_select_own on public.exam_plans;
create policy exam_plans_select_own on public.exam_plans
  for select using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists exam_plans_insert_own on public.exam_plans;
create policy exam_plans_insert_own on public.exam_plans
  for insert with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists exam_plans_update_own on public.exam_plans;
create policy exam_plans_update_own on public.exam_plans
  for update using (anonymous_session_id = public.request_anonymous_session_id())
  with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists exam_plans_delete_own on public.exam_plans;
create policy exam_plans_delete_own on public.exam_plans
  for delete using (anonymous_session_id = public.request_anonymous_session_id());

-- 6. workspace_sessions (Living Document 3-pane workspace persistence)
create table if not exists public.workspace_sessions (
  id text primary key check (char_length(id) between 1 and 128),
  anonymous_session_id text not null check (char_length(anonymous_session_id) between 8 and 128),
  title text not null default 'New Study Session' check (char_length(title) between 1 and 200),
  track text not null default 'New session',
  source_type text not null default 'prompt' check (source_type in ('prompt', 'pdf', 'pptx', 'txt', 'docx', 'paste')),
  source_name text,
  prompt text,
  versions jsonb not null default '[]'::jsonb,
  doubts jsonb not null default '[]'::jsonb,
  attempts jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_workspace_sessions_anon
  on public.workspace_sessions (anonymous_session_id, updated_at desc);

drop trigger if exists trg_workspace_sessions_updated_at on public.workspace_sessions;
create trigger trg_workspace_sessions_updated_at
  before update on public.workspace_sessions
  for each row execute function public.set_updated_at();

alter table public.workspace_sessions enable row level security;

drop policy if exists workspace_sessions_select_own on public.workspace_sessions;
create policy workspace_sessions_select_own on public.workspace_sessions
  for select using (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists workspace_sessions_insert_own on public.workspace_sessions;
create policy workspace_sessions_insert_own on public.workspace_sessions
  for insert with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists workspace_sessions_update_own on public.workspace_sessions;
create policy workspace_sessions_update_own on public.workspace_sessions
  for update using (anonymous_session_id = public.request_anonymous_session_id())
  with check (anonymous_session_id = public.request_anonymous_session_id());

drop policy if exists workspace_sessions_delete_own on public.workspace_sessions;
create policy workspace_sessions_delete_own on public.workspace_sessions
  for delete using (anonymous_session_id = public.request_anonymous_session_id());


