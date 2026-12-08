const SUPABASE_URL = process.env.REACT_APP_SUPABASE_URL;
const SUPABASE_KEY = process.env.REACT_APP_SUPABASE_PUBLISHABLE_KEY;

export const sb =
  SUPABASE_URL && SUPABASE_KEY && window.supabase
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

export const isAdminRole = role => role === 'owner' || role === 'admin';

export const isAdminUser = user => {
  if (!user) return false;
  const role = user.app_metadata?.role || user.user_metadata?.role;
  return isAdminRole(role) || user.user_metadata?.is_admin === true || user.app_metadata?.is_admin === true;
};
