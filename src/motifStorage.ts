import { useEffect, useRef, useState } from 'react';
import type { Motif } from './motif';
import { useMotifLibrary } from './useMotifLibrary';
import { records, rememberProject, storeProject, transact } from './storage';
import {
  BackupConflictError, hasWritePermission, onBackupFolderChange, pickBackupDirectory, rememberBackupDirectory,
  rememberedBackupDirectory, requestWritePermission, supportsFolderBackup, writeBackup, type BackupDirectory,
} from './fileBackup';

export function useMotifs(enabled: boolean) {
  const library = useMotifLibrary();
  const backup = useMotifFolder(enabled ? library.items : null);
  return { ...library, backup };
}

type DocumentInfo = { id: string; updatedAt: number };

export function useDocuments<T extends DocumentInfo>(database: string, currentKey: string, read: (data: unknown) => T) {
  const [items, setItems] = useState<T[]>([]);
  const [current, setCurrent] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [failed, setFailed] = useState(false);
  const revision = useRef(0);

  useEffect(() => {
    let live = true;
    transact<unknown[]>('readonly', store => store.getAll(records()), database).then(data => {
      if (!live) return;
      const valid: T[] = [];
      for (const item of data) {
        try {
          const value = read(structuredClone(item));
          rememberProject(database,value.id,item);
          valid.push(value);
        } catch { setStatus('Some saved files could not be read.'); }
      }
      valid.sort((a, b) => b.updatedAt - a.updatedAt);
      setItems(valid);
      const id = localStorage.getItem(currentKey);
      setCurrent(valid.find(m => m.id === id) ?? valid[0] ?? null);
    }).catch(() => { if (live) setStatus('Browser storage unavailable. Download JSON to keep changes.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [database, currentKey, read]);

  function open(m: T) {
    setCurrent(m);
    try { localStorage.setItem(currentKey, m.id); } catch { /* IndexedDB can still save. */ }
  }

  function save(value: T, importing = false) {
    const m = importing ? value : { ...value, updatedAt: Date.now() };
    const ticket = ++revision.current;
    open(m);
    setItems(list => [m, ...list.filter(entry => entry.id !== m.id)]);
    setStatus('Saving…');
    // IndexedDB serializes writes to this store. Submit immediately so a quick
    // reload can't interrupt a change waiting on the previous JS callback.
    void storeProject(database,m.id,m).then(() => {
      if (ticket === revision.current) {
        setStatus('Saved in browser');
        setFailed(false);
      }
    }).catch(() => {
      if (ticket !== revision.current) return;
      setFailed(true);
      setStatus('Save failed. Download JSON to keep changes.');
    });
  }
  async function remove(id: string) {
    await storeProject(database,id);
    const remaining = items.filter(item => item.id !== id);
    setItems(remaining);
    if (current?.id !== id) return;
    revision.current++;
    setStatus('');
    setFailed(false);
    if (remaining.length) open(remaining[0]);
    else {
      setCurrent(null);
      try { localStorage.removeItem(currentKey); } catch { /* No saved items remain. */ }
    }
  }
  return { items, current, open, save, remove, loading, status, failed };
}

export function useMotifFolder(items: Motif[] | null) {
  return useDocumentFolder(items, 'motif');
}

export function useDocumentFolder(current: DocumentInfo | DocumentInfo[] | null, kind: 'motif' | 'scarf') {
  const [folder, setFolder] = useState<BackupDirectory | null>(null);
  const [permission, setPermission] = useState(false);
  const [message, setMessage] = useState('Checking folder…');
  const [retry, setRetry] = useState(0);
  const [blocked, setBlocked] = useState(false);
  const queue = useRef(Promise.resolve());
  const synced = useRef(new WeakMap<BackupDirectory, Map<string, DocumentInfo>>());
  const checked = useRef(new WeakSet<BackupDirectory>());
  const available = supportsFolderBackup();

  useEffect(() => onBackupFolderChange(directory => {
    checked.current.delete(directory);
    setFolder(directory);
    setPermission(true);
    setBlocked(false);
    setRetry(n => n + 1);
  }), []);

  function reportError(error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    setBlocked(true);
    setMessage(error instanceof BackupConflictError
      ? 'The folder copy differs. Both versions are safe. Import the file separately or save a copy under a new ID.'
      : 'Folder backup unavailable. Check permissions or download JSON.');
  }

  useEffect(() => {
    if (!available) { setMessage('Folder access is unavailable in this browser.'); return; }
    let live = true;
    rememberedBackupDirectory().then(async saved => {
      const allowed = saved && await hasWritePermission(saved) === 'granted';
      if (!live) return;
      setFolder(saved);
      setPermission(!!allowed);
      setMessage(!saved ? 'No backup folder selected.' : allowed ? 'Folder connected.' : 'Reconnect the folder to resume backups.');
    }).catch(error => { if (live) reportError(error); });
    return () => { live = false; };
  }, [available]);

  async function connect(change: boolean) {
    try {
      const dir = change || !folder ? await pickBackupDirectory() : folder;
      const allowed = await requestWritePermission(dir) === 'granted';
      if (allowed) await rememberBackupDirectory(dir);
      setFolder(dir);
      setPermission(allowed);
      setMessage(allowed ? 'Folder connected.' : 'Folder permission required.');
      setBlocked(false);
    } catch (error) { reportError(error); }
  }

  useEffect(() => {
    if (!folder || !permission || !current) return;
    let live = true;
    const entries = Array.isArray(current) ? current : [current];
    const cache = synced.current.get(folder) ?? new Map<string, DocumentInfo>();
    synced.current.set(folder, cache);
    const checkAll = !checked.current.has(folder);
    checked.current.add(folder);
    setMessage('Checking backup…');
    setBlocked(false);
    // Finish queued saves even after changing motifs. Never overwrite an unknown file.
    queue.current = queue.current.then(async () => {
      const conflicts: string[] = [];
      for (const item of entries) {
        const file = `${kind}-${item.id}.${kind}.json`;
        const previous = cache.get(file);
        if (!checkAll && item === previous) continue;
        try {
          await writeBackup(folder, file, JSON.stringify(item), previous ? JSON.stringify(previous) : null);
          cache.set(file, item);
        } catch (error) {
          if (kind !== 'motif' || !(error instanceof BackupConflictError)) throw error;
          conflicts.push((item as Motif).name);
        }
      }
      if (!live) return;
      if (conflicts.length) {
        setBlocked(true);
        setMessage(`${conflicts.length} folder conflicts including “${conflicts[0]}”. Both copies kept. Download the library for a separate backup.`);
        return;
      }
      const summary = kind === 'motif' ? `${entries.length} motifs backed up` : 'Folder backup up to date';
      setMessage(`${summary} · ${new Date().toLocaleTimeString()}`);
    }).catch(error => { if (live) reportError(error); });
    return () => { live = false; };
  }, [current, folder, permission, retry, kind]);

  return { available, folder, permission, message, blocked, connect };
}
