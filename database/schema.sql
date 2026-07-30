-- HR Time Tracking Portal schema for Supabase/Postgres.
-- Run this in Supabase SQL Editor before starting the app or migration script.

create extension if not exists pgcrypto;

create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  external_key text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  employee_code text,
  external_agent_id text unique,
  department_id uuid not null references public.departments(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (full_name, department_id)
);

create table if not exists public.attendance_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  source_type text not null default 'api' check (source_type in ('api', 'csv', 'legacy_sqlite', 'manual')),
  base_url text,
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  source_id uuid references public.attendance_sources(id),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'success', 'partial', 'failed')),
  requested_from date,
  requested_to date,
  departments_requested text[],
  agents_requested text[],
  records_received integer not null default 0,
  records_inserted integer not null default 0,
  records_updated integer not null default 0,
  error_message text,
  metadata jsonb not null default '{}'::jsonb
);

create table if not exists public.hr_user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null,
  company text,
  purpose text,
  role text not null default 'hr_viewer' check (role in ('hr_admin', 'hr_viewer')),
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.punch_events (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  source_id uuid references public.attendance_sources(id),
  sync_run_id uuid references public.sync_runs(id),
  external_event_id text,
  event_hash text unique,
  occurred_at timestamptz not null,
  punch_state text not null check (punch_state in ('check_in', 'check_out')),
  source text not null default 'device',
  raw_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references public.agents(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  source_id uuid references public.attendance_sources(id),
  sync_run_id uuid references public.sync_runs(id),
  work_date date not null,
  check_in timestamptz,
  check_out timestamptz,
  total_minutes integer not null default 0 check (total_minutes >= 0),
  overtime_minutes integer not null default 0 check (overtime_minutes >= 0),
  adjustment_minutes integer not null default 0,
  day_type text not null default 'weekday' check (day_type in ('weekday', 'weekend')),
  status text not null default 'complete' check (status in ('complete', 'missing_check_in', 'missing_check_out', 'off_day')),
  source text not null default 'import',
  notes text,
  is_edited boolean not null default false,
  edited_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent_id, work_date)
);

alter table public.departments add column if not exists external_key text unique;
alter table public.agents add column if not exists external_agent_id text unique;
alter table public.punch_events add column if not exists source_id uuid references public.attendance_sources(id);
alter table public.punch_events add column if not exists sync_run_id uuid references public.sync_runs(id);
alter table public.punch_events add column if not exists external_event_id text;
alter table public.punch_events add column if not exists event_hash text unique;
alter table public.attendance_records add column if not exists source_id uuid references public.attendance_sources(id);
alter table public.attendance_records add column if not exists sync_run_id uuid references public.sync_runs(id);

create index if not exists idx_attendance_records_work_date on public.attendance_records(work_date);
create index if not exists idx_attendance_records_department on public.attendance_records(department_id);
create index if not exists idx_attendance_records_status on public.attendance_records(status);
create index if not exists idx_punch_events_agent_time on public.punch_events(agent_id, occurred_at);
create index if not exists idx_agents_external_agent_id on public.agents(external_agent_id);
create index if not exists idx_sync_runs_started_at on public.sync_runs(started_at desc);
create index if not exists idx_punch_events_sync_run on public.punch_events(sync_run_id);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.is_approved_hr_admin()
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.hr_user_profiles
    where id = auth.uid()
      and role = 'hr_admin'
      and approval_status = 'approved'
  );
$$;

drop trigger if exists trg_agents_updated_at on public.agents;
create trigger trg_agents_updated_at
before update on public.agents
for each row execute function public.touch_updated_at();

drop trigger if exists trg_hr_user_profiles_updated_at on public.hr_user_profiles;
create trigger trg_hr_user_profiles_updated_at
before update on public.hr_user_profiles
for each row execute function public.touch_updated_at();

drop trigger if exists trg_attendance_records_updated_at on public.attendance_records;
create trigger trg_attendance_records_updated_at
before update on public.attendance_records
for each row execute function public.touch_updated_at();

create or replace view public.attendance_dashboard as
select
  ar.id,
  ar.work_date,
  ar.check_in,
  ar.check_out,
  ar.total_minutes,
  ar.overtime_minutes,
  ar.adjustment_minutes,
  ar.day_type,
  ar.status,
  ar.source,
  ar.notes,
  ar.is_edited,
  ar.edited_by,
  ar.source_id,
  ar.sync_run_id,
  a.full_name as agent_name,
  a.employee_code,
  a.external_agent_id,
  d.name as department_name,
  d.slug as department_slug
from public.attendance_records ar
join public.agents a on a.id = ar.agent_id
join public.departments d on d.id = ar.department_id;

insert into public.departments (name, slug)
values
  ('AI Department', 'ai'),
  ('Marketing', 'marketing')
on conflict (slug) do update set name = excluded.name;

-- Demo/internal prototype policies.
-- For production, add Supabase Auth and replace these with authenticated HR-only policies.
alter table public.departments enable row level security;
alter table public.agents enable row level security;
alter table public.attendance_sources enable row level security;
alter table public.sync_runs enable row level security;
alter table public.hr_user_profiles enable row level security;
alter table public.punch_events enable row level security;
alter table public.attendance_records enable row level security;

drop policy if exists "users can read own profile" on public.hr_user_profiles;
create policy "users can read own profile" on public.hr_user_profiles
for select to authenticated
using (id = auth.uid() or public.is_approved_hr_admin());

drop policy if exists "users can create own pending profile" on public.hr_user_profiles;
create policy "users can create own pending profile" on public.hr_user_profiles
for insert to authenticated
with check (id = auth.uid() and approval_status = 'pending');

drop policy if exists "approved admins can update profiles" on public.hr_user_profiles;
create policy "approved admins can update profiles" on public.hr_user_profiles
for update to authenticated
using (public.is_approved_hr_admin())
with check (true);

drop policy if exists "anon can manage departments demo" on public.departments;
create policy "anon can manage departments demo" on public.departments for all to anon using (true) with check (true);

drop policy if exists "anon can manage agents demo" on public.agents;
create policy "anon can manage agents demo" on public.agents for all to anon using (true) with check (true);

drop policy if exists "anon can manage sources demo" on public.attendance_sources;
create policy "anon can manage sources demo" on public.attendance_sources for all to anon using (true) with check (true);

drop policy if exists "anon can manage sync runs demo" on public.sync_runs;
create policy "anon can manage sync runs demo" on public.sync_runs for all to anon using (true) with check (true);

drop policy if exists "anon can manage attendance demo" on public.attendance_records;
create policy "anon can manage attendance demo" on public.attendance_records for all to anon using (true) with check (true);

drop policy if exists "anon can manage punch events demo" on public.punch_events;
create policy "anon can manage punch events demo" on public.punch_events for all to anon using (true) with check (true);

grant usage on schema public to anon;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.departments to anon;
grant select, insert, update, delete on public.agents to anon;
grant select, insert, update, delete on public.attendance_sources to anon;
grant select, insert, update, delete on public.sync_runs to anon;
grant select, insert, update, delete on public.punch_events to anon;
grant select, insert, update, delete on public.attendance_records to anon;
grant select on public.attendance_dashboard to anon;
grant select, insert, update on public.hr_user_profiles to authenticated;
grant select, insert, update, delete on public.departments to authenticated;
grant select, insert, update, delete on public.agents to authenticated;
grant select, insert, update, delete on public.attendance_sources to authenticated;
grant select, insert, update, delete on public.sync_runs to authenticated;
grant select, insert, update, delete on public.punch_events to authenticated;
grant select, insert, update, delete on public.attendance_records to authenticated;
grant select on public.attendance_dashboard to authenticated;
