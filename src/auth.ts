import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const returnKey = 'colorwork-studio:workspace-after-login';

// Other Pages apps use the same origin and Supabase project. Never share their session.
export const supabase = url && key?.startsWith('sb_publishable_') ? createClient(url, key, {
  auth: {
    storageKey: 'colorwork-studio:auth:v1',
    flowType: 'pkce',
    detectSessionInUrl: true,
    autoRefreshToken: true,
    persistSession: true,
  },
}) : null;

export async function signIn() {
  if (!supabase) throw new Error('Missing sign-in configuration.');
  if (location.hash) sessionStorage.setItem(returnKey, location.hash);
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: new URL(import.meta.env.BASE_URL, location.origin).href,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
}

export function restoreWorkspace() {
  const hash = sessionStorage.getItem(returnKey);
  sessionStorage.removeItem(returnKey);
  if (hash === '#recolor' || hash === '#composer' || hash === '#motifs' || hash === '#knit') {
    history.replaceState(null, '', location.pathname + hash);
  }
}

export async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function hasAccess(userId: string, signal: AbortSignal) {
  if (!supabase) return false;
  // The server's SELECT policy only returns the enrolled user's own row.
  const { data, error } = await supabase.from('colorwork_access')
    .select('user_id').eq('user_id', userId).abortSignal(signal).maybeSingle();
  if (error) throw error;
  return data?.user_id === userId;
}
