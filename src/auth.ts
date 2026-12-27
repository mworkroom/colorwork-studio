import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
const returnKey = 'colorwork-studio:workspace-after-login';
const sessionKey = 'colorwork-studio:auth:v1';
const knitOwner = 'colorwork-studio:knit-owner:v1';

// A previous online grant only unlocks this account's local Knit copies.
// An expired access token can still belong to a signed-in, offline device.
export function offlineOwner():string | undefined {
  try {
    const session = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
    const id = localStorage.getItem(knitOwner);
    if (id && session?.user?.id === id && session.refresh_token && session.access_token) return id;
  } catch { /* No readable session. */ }
}

export function rememberAccess(id?:string) {
  try {
    if (id) localStorage.setItem(knitOwner,id);
    else localStorage.removeItem(knitOwner);
  } catch { /* Online access still works without durable storage. */ }
}

// Other Pages apps use the same origin and Supabase project. Never share their session.
export const supabase = url && key?.startsWith('sb_publishable_') ? createClient(url, key, {
  auth: {
    storageKey: sessionKey,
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
  if (hash && ['#recolor','#motifs','#knit','#yarn','#projects','#composer','#colorways','#projects/design','#projects/colorways','#projects/yoke'].includes(hash)) {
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
