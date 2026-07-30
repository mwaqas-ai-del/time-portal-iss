# Supabase Schema Guide

Use `database/schema.sql` as the source of truth. It supports any department, any agent, hourly API ingestion, raw punch audit history, daily attendance rollups, and HR approval.

## Core Tables

- `departments`: One row per department. Use `external_key` when an upstream HR system has its own department code.
- `agents`: One row per person. Use `external_agent_id` when the manager endpoint provides stable agent IDs.
- `punch_events`: Raw check-in/check-out events. Keep these as the immutable audit trail.
- `attendance_records`: One daily row per agent, used by the dashboard and HR manual corrections.
- `attendance_sources`: A registry of sources such as `manager-hourly-api`, `csv-import`, or `legacy-sqlite`.
- `sync_runs`: One row per hourly sync attempt, with counts and status.
- `hr_user_profiles`: App authorization profile layered on top of Supabase Auth.

## Hourly Endpoint Ingestion Pattern

When the manager endpoints are ready, the hourly job should:

1. Create a `sync_runs` row with `status = 'running'`.
2. Upsert departments by `external_key` or `slug`.
3. Upsert agents by `external_agent_id` when available, otherwise by `(full_name, department_id)`.
4. Insert raw `punch_events` with either `external_event_id` or a deterministic `event_hash`.
5. Roll up each affected `(agent_id, work_date)` into `attendance_records`.
6. Finish the `sync_runs` row with `success`, `partial`, or `failed`.

Recommended deterministic `event_hash`:

```text
source_name + external_agent_id + occurred_at + punch_state
```

This prevents duplicate punches when the same hourly endpoint window is retried.

## Dashboard Query

The app reads from `attendance_dashboard`, a view joining:

- attendance record
- agent
- department

This keeps frontend filtering simple while preserving normalized tables.

## Important Key Setup

Frontend `.env` must use the real Supabase `anon public` key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_ANON_PUBLIC_KEY
```

Never place a `service_role` key in `VITE_SUPABASE_ANON_KEY`. Use service role only for private local scripts or backend jobs:

```env
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
```
