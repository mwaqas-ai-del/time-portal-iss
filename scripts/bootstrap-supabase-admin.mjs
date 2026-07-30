import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_SERVICE_ROLE_KEY.startsWith('PASTE_')
  ? process.env.SUPABASE_SERVICE_ROLE_KEY
  : null;

const adminEmail = process.env.ADMIN_EMAIL;
const adminPassword = process.env.ADMIN_PASSWORD;
const adminName = process.env.ADMIN_NAME || 'ISS HR Admin';

if (!url || !serviceKey || !adminEmail || !adminPassword) {
  throw new Error('Set VITE_SUPABASE_URL, a real SUPABASE_SERVICE_ROLE_KEY, ADMIN_EMAIL, and ADMIN_PASSWORD in .env before running this script.');
}

const supabase = createClient(url, serviceKey);

const { data: listData, error: listError } = await supabase.auth.admin.listUsers();
if (listError) throw listError;

let user = listData.users.find((item) => item.email?.toLowerCase() === adminEmail.toLowerCase());

if (!user) {
  const { data, error } = await supabase.auth.admin.createUser({
    email: adminEmail,
    password: adminPassword,
    email_confirm: true,
    user_metadata: { display_name: adminName }
  });
  if (error) throw error;
  user = data.user;
} else {
  const { error } = await supabase.auth.admin.updateUserById(user.id, {
    password: adminPassword,
    email_confirm: true,
    user_metadata: { ...user.user_metadata, display_name: adminName }
  });
  if (error) throw error;
}

const { error: profileError } = await supabase.from('hr_user_profiles').upsert({
  id: user.id,
  email: adminEmail,
  display_name: adminName,
  role: 'hr_admin',
  approval_status: 'approved',
  approved_at: new Date().toISOString()
});

if (profileError) throw profileError;

console.log(`Supabase admin ready: ${adminEmail}`);
