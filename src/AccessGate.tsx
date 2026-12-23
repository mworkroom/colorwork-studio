import { useEffect, useState, type ReactNode } from 'react';
import { hasAccess, offlineOwner, rememberAccess, restoreWorkspace, signIn, signOut, supabase } from './auth';
import { Brand } from './StudioHeader';
import './access.css';

type Access = 'checking' | 'signed-out' | 'denied' | 'unavailable' | 'allowed' | 'cached';

function useAccess() {
  const [access, setAccess] = useState<Access>('checking');
  const [owner,setOwner] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!supabase) return;
    let currentId = offlineOwner();
    let pending: AbortController | undefined;
    let timer: number | undefined;
    function cancel() {
      window.clearTimeout(timer);
      pending?.abort();
      pending = undefined;
    }
    function fallback(id:string) {
      if (offlineOwner() === id) {
        setOwner(id);
        setAccess('cached');
      } else setAccess('unavailable');
    }
    function check(id:string) {
      cancel();
      // Keep the mounted editors intact during a refresh for the same account.
      if (id !== currentId) setAccess('checking');
      currentId = id;
      if (!navigator.onLine) return fallback(id);
      const request = new AbortController();
      pending = request;
      // Run outside the auth callback so the SDK can finish releasing its session lock.
      timer = window.setTimeout(async () => {
        const timeout = window.setTimeout(() => {
          if (pending === request) fallback(id);
          request.abort();
        }, 15000);
        try {
          const allowed = await hasAccess(id, request.signal);
          if (request.signal.aborted) return;
          rememberAccess(allowed ? id : undefined);
          if (allowed) { setOwner(id); restoreWorkspace(); }
          setAccess(allowed ? 'allowed' : 'denied');
        } catch {
          if (!request.signal.aborted) fallback(id);
        } finally {
          window.clearTimeout(timeout);
        }
      }, 0);
    }
    // The SDK may still be trying to refresh a token while the device is offline.
    const cached = offlineOwner();
    if (cached && !navigator.onLine) check(cached);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user.id;
      if (id) return check(id);
      cancel();
      const saved = event === 'INITIAL_SESSION' && offlineOwner();
      if (saved) {
        currentId = saved;
        fallback(saved);
      } else {
        rememberAccess();
        currentId = undefined;
        setAccess('signed-out');
      }
    });
    function reconnect() {
      if (currentId) check(currentId);
    }
    function disconnect() {
      if (currentId && offlineOwner() === currentId) {
        cancel();
        fallback(currentId);
      }
    }
    window.addEventListener('online',reconnect);
    window.addEventListener('offline',disconnect);
    return () => {
      cancel();
      data.subscription.unsubscribe();
      window.removeEventListener('online',reconnect);
      window.removeEventListener('offline',disconnect);
    };
  }, [attempt]);
  useEffect(() => {
    if (access !== 'cached') return;
    const timer = window.setInterval(() => {
      if (navigator.onLine && !document.hidden) setAttempt(n => n+1);
    },30000);
    return () => window.clearInterval(timer);
  },[access]);
  return { access, owner, retry: () => { setAccess('checking'); setAttempt(n => n + 1); } };
}

// A repeating two-colour stitch chart with contrast stitches along the borders.
function KnitBand() {
  const rows = [
    '1010101010101010',
    '0000000000000000',
    '2000000010000000',
    '0200000111000002',
    '0020100010001010',
    '0001010111010100',
    '0011101101101110',
    '0001010111010100',
    '0020100010001010',
    '0200000111000002',
    '2000000010000000',
    '0000000000000000',
    '1010101010101010',
  ];
  return <svg className="knit-band" aria-hidden="true" viewBox="0 0 480 104">
    <defs>
      <pattern id="knit" width="160" height="104" patternUnits="userSpaceOnUse">
        {rows.map((line, y) => <g key={y} transform={`translate(0 ${8 * y})`}>
          {Array.from(line, (stitch, x) => <path key={x} transform={`translate(${10 * x} 0)`}
            fill={['#f4efe4', '#275455', '#be5b37'][+stitch]} d="M.5 0Q4.7 1 4.7 7.6Q.5 6 .5 0M9.5 0Q5.3 1 5.3 7.6Q9.5 6 9.5 0"/>)}
        </g>)}
      </pattern>
    </defs>
    <rect width="480" height="104" fill="url(#knit)" />
  </svg>;
}

export function AccessGate({ children }: { children: (owner: string, verified:boolean) => ReactNode }) {
  const { access, owner, retry } = useAccess();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (access === 'allowed' || access === 'cached') return children(owner,access === 'allowed');

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch { setError('Could not connect. Check your connection and try again.'); }
    finally { setBusy(false); }
  }

  return <main className="access-page">
    <section className="access-panel" aria-label="Colorwork Studio">
      <KnitBand />
      <div className="access-content">
        <Brand />
        {!supabase ? <p role="alert">Sign-in is not configured for this build.</p>
          : access === 'checking' ? <p role="status">Checking access…</p>
          : access === 'signed-out' ? <>
            <p>Sign in to open your private workspace.</p>
            <button className="primary-button full" disabled={busy} onClick={() => void run(signIn)}>
              Continue with Google
            </button>
          </> : access === 'denied' ? <>
            <p role="alert">This Google account does not have access to Colorwork Studio.</p>
            <button className="primary-button full" disabled={busy} onClick={() => void run(signOut)}>Sign out</button>
          </> : <>
            <p role="alert">Could not verify access. Check your connection and try again.</p>
            <button className="primary-button full" onClick={retry}>Try again</button>
            <button className="underlined-button" disabled={busy} onClick={() => void run(signOut)}>Sign out</button>
          </>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  </main>;
}
