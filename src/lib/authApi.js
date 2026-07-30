import { supabase, isSupabaseConfigured } from './supabaseClient';

const DEMO_AUTH_KEY = 'hr-time-portal-demo-auth-v1';
const DEMO_USERS_KEY = 'hr-time-portal-demo-users-v1';

const defaultDemoUsers = [];

function loadDemoUsers() {
  const cached = localStorage.getItem(DEMO_USERS_KEY);
  if (cached) {
    const users = JSON.parse(cached);
    const withCurrentAdmins = [...users];
    for (const admin of defaultDemoUsers) {
      const existingIndex = withCurrentAdmins.findIndex((user) => user.id === admin.id || user.email.toLowerCase() === admin.email.toLowerCase());
      if (existingIndex >= 0) {
        withCurrentAdmins[existingIndex] = { ...withCurrentAdmins[existingIndex], ...admin };
      } else {
        withCurrentAdmins.push(admin);
      }
    }
    localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(withCurrentAdmins));
    return withCurrentAdmins;
  }
  localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(defaultDemoUsers));
  return defaultDemoUsers;
}

function saveDemoUsers(users) {
  localStorage.setItem(DEMO_USERS_KEY, JSON.stringify(users));
}

function publicProfile(user) {
  if (!user) return null;
  const { password, ...profile } = user;
  return profile;
}

export async function getCurrentAuth() {
  if (!isSupabaseConfigured) {
    const session = JSON.parse(localStorage.getItem(DEMO_AUTH_KEY) || 'null');
    return { user: session, profile: session };
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  const user = data.session?.user || null;
  return { user, profile: user ? await getCurrentProfile(user.id) : null };
}

export function listenForAuthChanges(callback) {
  if (!isSupabaseConfigured) return () => {};
  const { data } = supabase.auth.onAuthStateChange(async (_event, session) => {
    const user = session?.user || null;
    callback({ user, profile: user ? await getCurrentProfile(user.id) : null });
  });
  return () => data.subscription.unsubscribe();
}

export async function getCurrentProfile(userId) {
  const { data, error } = await supabase
    .from('hr_user_profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function signIn(email, password) {
  if (!isSupabaseConfigured) {
    const user = loadDemoUsers().find((item) => item.email.toLowerCase() === email.toLowerCase() && item.password === password);
    if (!user) throw new Error('Invalid email or password.');
    const profile = publicProfile(user);
    localStorage.setItem(DEMO_AUTH_KEY, JSON.stringify(profile));
    return { user: profile, profile };
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { user: data.user, profile: data.user ? await getCurrentProfile(data.user.id) : null };
}

export async function registerUser({ email, password, displayName, company = '', purpose = '' }) {
  if (!isSupabaseConfigured) {
    const users = loadDemoUsers();
    if (users.some((item) => item.email.toLowerCase() === email.toLowerCase())) {
      throw new Error('This email is already registered.');
    }
    const user = {
      id: crypto.randomUUID(),
      email,
      password,
      display_name: displayName,
      company,
      purpose,
      role: 'hr_viewer',
      approval_status: 'pending'
    };
    saveDemoUsers([...users, user]);
    localStorage.setItem(DEMO_AUTH_KEY, JSON.stringify(publicProfile(user)));
    return { user: publicProfile(user), profile: publicProfile(user) };
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { display_name: displayName, company, purpose } }
  });
  if (error) throw error;

  if (data.user) {
    const { error: profileError } = await supabase.from('hr_user_profiles').upsert({
      id: data.user.id,
      email,
      display_name: displayName,
      company,
      purpose,
      role: 'hr_viewer',
      approval_status: 'pending'
    });
    if (profileError) {
      return {
        user: data.user,
        profile: {
          id: data.user.id,
          email,
          display_name: displayName,
          company,
          purpose,
          role: 'hr_viewer',
          approval_status: 'pending'
        }
      };
    }
  }

  return { user: data.user, profile: data.user ? await getCurrentProfile(data.user.id) : null };
}

export async function sendPasswordReset(email) {
  if (!isSupabaseConfigured) return true;
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) throw error;
  return true;
}

export async function signOut() {
  if (!isSupabaseConfigured) {
    localStorage.removeItem(DEMO_AUTH_KEY);
    return;
  }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function listPendingApprovals() {
  if (!isSupabaseConfigured) {
    return loadDemoUsers()
      .filter((user) => user.approval_status === 'pending')
      .map(publicProfile);
  }

  const { data, error } = await supabase
    .from('hr_user_profiles')
    .select('*')
    .eq('approval_status', 'pending')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function approveUser(userId, approvedBy) {
  if (!isSupabaseConfigured) {
    const users = loadDemoUsers();
    const next = users.map((user) => user.id === userId
      ? { ...user, approval_status: 'approved', approved_by: approvedBy || 'demo-admin', approved_at: new Date().toISOString() }
      : user);
    saveDemoUsers(next);
    return publicProfile(next.find((user) => user.id === userId));
  }

  const { data, error } = await supabase
    .from('hr_user_profiles')
    .update({
      approval_status: 'approved',
      approved_by: approvedBy,
      approved_at: new Date().toISOString()
    })
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function rejectUser(userId) {
  if (!isSupabaseConfigured) {
    const users = loadDemoUsers();
    const next = users.map((user) => user.id === userId
      ? { ...user, approval_status: 'rejected' }
      : user);
    saveDemoUsers(next);
    return publicProfile(next.find((user) => user.id === userId));
  }

  const { data, error } = await supabase
    .from('hr_user_profiles')
    .update({ approval_status: 'rejected' })
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return data;
}
