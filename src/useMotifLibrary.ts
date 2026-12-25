import { useEffect, useRef, useState } from 'react';
import { readMotif, type Motif } from './motif';
import { readLibrary, recoveryEntry, sameRevision, shouldProtect, type Recovery } from './motifRecovery';
import { changeRecord, MOTIFS as DB, records, removeRecord, saved, transact, writeFailed } from './storage';

const CURRENT = 'colorwork-studio-current-motif';
class ChangedInAnotherTab extends Error {}

function verify(actual: unknown, expected: Motif | undefined) {
  if (actual === undefined && !expected) return;
  if (!expected || !actual || !sameRevision(readMotif(actual), expected)) throw new ChangedInAnotherTab();
}

function remember(id?: string) {
  try {
    if (id) localStorage.setItem(CURRENT, id);
    else localStorage.removeItem(CURRENT);
  } catch { /* The selection is optional. */ }
}

export function useMotifLibrary() {
  const [items, setItems] = useState<Motif[]>([]);
  const [recovery, setRecovery] = useState<Recovery[]>([]);
  const [current, setCurrent] = useState<Motif | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadable, setUnreadable] = useState(0);
  const [unsaved, setUnsaved] = useState(new Map<string,string>());
  const [pending, setPending] = useState(0);
  const [savedAt, setSavedAt] = useState<{ id: string; time: number }>();
  const persisted = useRef(new Map<string,Motif>());
  const firstEdit = useRef(true);
  const latest = useRef(new Map<string,Motif>());

  useEffect(() => {
    let live = true;
    transact<unknown[]>('readonly', store => store.getAll(records()), DB).then(records => {
      if (!live) return;
      const data = readLibrary(records);
      setItems(data.items);
      setRecovery(data.recovery);
      setUnreadable(data.unreadable);
      persisted.current = new Map(data.items.map(m => [m.id, m]));
      let id: string | null = null;
      try { id = localStorage.getItem(CURRENT); } catch { /* Open the most recent motif. */ }
      setCurrent(data.items.find(m => m.id === id) ?? data.items[0] ?? null);
    }).catch(() => { if (live) setUnreadable(-1); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const failed = !!unsaved.size;
  const busy = pending > 0;
  useEffect(() => {
    if (!failed && !busy) return;
    function warn(e: BeforeUnloadEvent) { e.preventDefault(); e.returnValue = true; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [failed, busy]);

  function open(m: Motif | null) {
    firstEdit.current = true;
    setCurrent(m);
    remember(m?.id);
  }
  function keep(entry: Recovery) {
    setRecovery(list => [entry, ...list.filter(r => r.key !== entry.key)]);
  }
  function save(value: Motif, importing = false, canvasLoss?: number) {
    const m = importing ? value : { ...value, updatedAt: Date.now() };
    const editing = current?.id === m.id;
    const protect = editing && shouldProtect(current, m, firstEdit.current, canvasLoss);
    if (editing) {
      firstEdit.current = false;
      setCurrent(m);
    } else open(m);
    setItems(list => [m, ...list.filter(item => item.id !== m.id)]);
    latest.current.set(m.id, m);
    setPending(n => n+1);
    const entry = protect ? recoveryEntry(current, 'previous') : undefined;
    void changeRecord(DB, m.id, (store, actual) => {
      verify(actual, persisted.current.get(m.id));
      if (entry) store.put(entry, entry.key);
      store.put(m, m.id);
    }).then(() => {
      persisted.current.set(m.id, m);
      if (entry) saved({kind:'recovery',id:entry.key});
      saved({kind:'motif',id:m.id});
      if (entry) keep(entry);
      if (latest.current.get(m.id) !== m) return;
      setSavedAt({ id: m.id, time: Date.now() });
      setUnsaved(old => {
        if (!old.has(m.id)) return old;
        const next = new Map(old); next.delete(m.id); return next;
      });
    }).catch(error => {
      if (latest.current.get(m.id) !== m) return;
      writeFailed({kind:'motif',id:m.id});
      if (entry) firstEdit.current = true;
      const message = error instanceof ChangedInAnotherTab ? 'Changed in another tab.' : 'Browser save failed.';
      setUnsaved(old => new Map(old).set(m.id, message));
    }).finally(() => setPending(n => n-1));
  }

  async function remove(id: string) {
    const m = items.find(item => item.id === id);
    if (!m) return;
    const entry = recoveryEntry(m, 'deleted');
    await changeRecord(DB, id, (store, actual) => {
      verify(actual, m);
      store.add(entry, entry.key);
      removeRecord(store,id);
    });
    saved({kind:'recovery',id:entry.key},{kind:'motif',id});
    persisted.current.delete(id);
    latest.current.delete(id);
    keep(entry);
    setItems(list => list.filter(item => item.id !== id));
    if (current?.id === id) open(items.find(item => item.id !== id) ?? null);
  }

  async function restore(additions: Motif[], deleted?: Recovery) {
    if (!additions.length) return;
    // add() aborts the entire batch on a key collision. Never put over live work.
    await changeRecord(DB, deleted?.key ?? additions[0].id, (store, actual) => {
      if (deleted) {
        const trash = actual as Recovery | undefined;
        if (!trash || !sameRevision(trash.motif,deleted.motif)) throw new ChangedInAnotherTab();
        removeRecord(store,deleted.key);
      }
      for (const m of additions) store.add(m, m.id);
    });
    for (const m of additions) persisted.current.set(m.id, m);
    saved(...additions.map(m => ({kind:'motif' as const,id:m.id})));
    if (deleted) saved({kind:'recovery',id:deleted.key});
    setItems(list => [...additions, ...list]);
    if (deleted) setRecovery(list => list.filter(r => r.key !== deleted.key));
    if (!current || additions.length === 1) open(additions[0]);
    setSavedAt({ id: additions[0].id, time: Date.now() });
  }

  const issue = unsaved.values().next().value;
  const warning = failed ? `${issue} ${unsaved.size} unsaved. Download the library before leaving.`
    : unreadable === -1 ? 'Browser storage unavailable. Download the library to keep changes.'
    : unreadable ? `${unreadable} saved records could not be read. They were left untouched.` : '';
  const status = busy ? 'Saving…' : warning || (savedAt && current?.id === savedAt.id
    ? 'Saved in browser · ' + new Date(savedAt.time).toLocaleTimeString() : 'Saved in browser');
  return { items, current, recovery, loading, warning, failed, status, open, save, remove, restore };
}
