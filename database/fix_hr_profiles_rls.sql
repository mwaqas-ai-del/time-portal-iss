-- Fix recursive RLS policies on hr_user_profiles.
-- Run this once in Supabase SQL Editor.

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

grant execute on function public.is_approved_hr_admin() to authenticated;
