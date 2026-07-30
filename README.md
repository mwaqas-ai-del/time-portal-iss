# HR Time Tracking and Management Portal

Scalable HR attendance portal for multi-agent check-in/check-out monitoring, missed checkout alerts, department filtering, and HR manual corrections.

## What Is Included

- Supabase/Postgres schema in `database/schema.sql`
- React dashboard with month, department, status, search, and date sorting
- AI Department seed data
- Missed checkout blinking alert and highlighted table rows
- Toast notifications for saves and errors
- Edit controls for agent name, department, check-in, check-out, adjustment minutes, and notes
- Manual checkout button for missed checkout records
- Login, registration, forgot-password, and HR approval gate
- Green auth UI with smooth Login/Register/Forgot tab switching
- Dashboard and Approval tabs after HR login
- Import scripts for:
  - `C:/Users/Ai User/Downloads/logger-project/attendance_records.db`
  - `C:/Users/Ai User/Downloads/Dummy Data - Sheet1.csv`

## Configuration

Copy `.env.example` to `.env`.

Paste your Supabase values here:

```env
# Project Settings -> API -> Project URL
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co

# Project Settings -> API -> Project API keys -> anon public
VITE_SUPABASE_ANON_KEY=PASTE_YOUR_ANON_KEY_HERE

# Optional local migration key. Keep this private.
SUPABASE_SERVICE_ROLE_KEY=PASTE_SERVICE_ROLE_KEY_FOR_LOCAL_IMPORT_ONLY
```

The frontend uses `VITE_SUPABASE_ANON_KEY`. The migration script uses `SUPABASE_SERVICE_ROLE_KEY` when present, otherwise it falls back to the anon key and the demo RLS policies in `database/schema.sql`.

## Database Setup

1. Open Supabase SQL Editor.
2. Paste and run the full contents of `database/schema.sql`.
3. Confirm these tables exist:
   - `hr_user_profiles`
   - `departments`
   - `agents`
   - `punch_events`
   - `attendance_records`
4. Confirm the `attendance_dashboard` view exists.

The schema currently includes permissive anon policies for the requested anon-key workflow on attendance tables. Before production use, replace those policies with authenticated HR-only policies.

For the bigger production schema and hourly endpoint ingestion pattern, see `database/SCHEMA_GUIDE.md`.

## HR Login And Approval

The app uses Supabase Auth for email/password. New registrations create or expect a row in `hr_user_profiles` with `approval_status = 'pending'`. Only approved users can enter the dashboard. The Approval tab lets admins approve or reject pending users.

Important: `VITE_SUPABASE_ANON_KEY` must be the Supabase `anon public` key. Do not place a `service_role` key there. Use `SUPABASE_SERVICE_ROLE_KEY` only for local scripts/backend jobs.

To create or update the first approved admin account from `.env`:

```bash
npm run bootstrap:admin
```

This script requires the real Supabase `service_role` key in `SUPABASE_SERVICE_ROLE_KEY`. It cannot run with the anon key and should never be called from browser code.

For the first admin account:

1. Register from the app.
2. Go to Supabase SQL Editor.
3. Run this approval SQL, replacing the email:

```sql
update public.hr_user_profiles
set
  role = 'hr_admin',
  approval_status = 'approved',
  approved_at = now()
where email = 'your-admin-email@example.com';
```

To approve a later HR user:

```sql
update public.hr_user_profiles
set
  approval_status = 'approved',
  approved_at = now()
where email = 'new-user@example.com';
```

If Supabase email confirmation is enabled and the profile row is not created immediately, create it after the user confirms their email:

```sql
insert into public.hr_user_profiles (id, email, display_name, company, purpose, role, approval_status)
select
  id,
  email,
  coalesce(raw_user_meta_data->>'display_name', email),
  raw_user_meta_data->>'company',
  raw_user_meta_data->>'purpose',
  'hr_viewer',
  'pending'
from auth.users
where email = 'new-user@example.com'
on conflict (id) do nothing;
```

## Local Demo

Install dependencies:

```bash
npm install
```

Generate local demo data from your SQLite and CSV files:

```bash
npm run generate:sample
```

Start the portal:

```bash
npm run dev
```

If `.env` is not configured, the app runs in demo mode using `public/sample-attendance.json`.

## Supabase Migration

After running `database/schema.sql` and filling `.env`, import your local records:

```bash
npm run migrate
```

This imports July records from the old SQLite database and rolls up the dummy CSV into daily records. It also inserts raw CSV punches into `punch_events` for audit history.

## Notes On Data Mapping

- Old SQLite daily records are imported as `Legacy Attendance User` in `AI Department` by default.
- To use your real name for the old SQLite import, set:

```env
LEGACY_AGENT_NAME=Your Name Here
```

- CSV rows map as:
  - `First Name` -> agent name
  - `Department` -> department, with `AI` normalized to `AI Department`
  - `Time` -> work date
  - `Punch State` -> punch time
  - `Work Code` -> check-in/check-out state

The CSV you provided does not include an external agent ID column. The database still has an internal `agent_id` foreign key for scalable relationships, but the importer does not invent or display a fake external agent ID.

Some CSV evening punches are labeled as `Check In`. The importer preserves raw punches and infers the final same-day punch as checkout when no explicit checkout exists.

## Missed Checkout Logic

The blinking alert only counts previous-day missed checkouts. If today is `2026-07-29` and someone checked in on `2026-07-29`, the dashboard shows that as `Checked in today` and does not blink. If `2026-07-28` is missing checkout, it becomes an actionable missed-checkout alert.
