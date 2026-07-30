import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

function readJwtRole(key) {
  try {
    const payload = JSON.parse(atob(String(key).split('.')[1] || ''));
    return payload.role;
  } catch {
    return null;
  }
}

const keyRole = readJwtRole(supabaseAnonKey);

export const supabaseConfigState = {
  hasUrl: Boolean(supabaseUrl && !supabaseUrl.includes('YOUR_PROJECT_REF')),
  hasKey: Boolean(supabaseAnonKey && !supabaseAnonKey.includes('PASTE_')),
  keyRole,
  isUsingServiceRoleInBrowser: keyRole === 'service_role'
};

export const isSupabaseConfigured = Boolean(
  supabaseConfigState.hasUrl &&
    supabaseConfigState.hasKey &&
    keyRole !== 'service_role'
);

// Paste values in .env using the names above. This anon client powers the portal UI.
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;
