import type { Project } from './model';
import { packProject, readProject } from './projectFormat.ts';
import type { Key } from './cloudFormat.ts';

export const DB_NAME = 'colorwork-studio';
export const MOTIFS = 'colorwork-studio:motifs:v1';
export const COMPOSER = 'colorwork-studio:scarves:v1';
export const COLORWAYS = 'colorwork-studio:colorways:v1';
const yarnPrefix = 'colorwork-studio:yarns:v1:';
export const yarnDatabase = (owner:string) => yarnPrefix+owner;
export const projectKind = (db:string) => db === DB_NAME ? 'recolor' : db === COLORWAYS ? 'colorways' :
  db.startsWith(yarnPrefix) ? 'yarn' : 'composer';
export const records = () => IDBKeyRange.upperBound([], true);
export function saved(...keys: Key[]) {
  window.dispatchEvent(new CustomEvent('colorwork-saved', {detail:keys}));
}
export function writeFailed(key: Key) {
  window.dispatchEvent(new CustomEvent('colorwork-write-error',{detail:key}));
}
export function removeRecord(store: IDBObjectStore, id: string, project?: unknown) {
  // Keep a single snapshot in the existing deletion marker. Motifs have their
  // own recovery records. A failed snapshot write aborts the deletion too.
  store.put(project ? {savedAt:Date.now(),project} : true, ['removed',id]);
  store.delete(id);
}
const STORE = 'projects';
const connections = new Map<string, Promise<IDBDatabase>>();

export function database(name: string): Promise<IDBDatabase> {
  const existing = connections.get(name);
  if (existing) return existing;
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { connections.delete(name); db.close(); };
      db.onclose = () => { connections.delete(name); };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  connections.set(name, opening);
  opening.catch(() => connections.delete(name));
  return opening;
}

export async function transact<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>, name = DB_NAME): Promise<T> {
  const db = await database(name);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
    if (mode === 'readwrite') tx.commit?.();
  });
}

// Read and mutate in the same transaction. A second tab cannot change the
// record between the revision check and the write.
export async function changeRecord(name: string, key: string, change: (store: IDBObjectStore, current: unknown) => void) {
  const db = await database(name);
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.get(key);
    request.onsuccess = () => {
      try { change(store, request.result); }
      catch (error) { tx.abort(); reject(error); }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

// A tab must still be editing the version it opened. Keep the expected record
// in this tab, independent of the shared IndexedDB cloud checkpoints.
const opened = new Map<string, unknown>();
class StaleProject extends Error {}
export function rememberProject(db: string, id: string, data: unknown) {
  opened.set(db + ':' + id, data);
}
export async function storeProject(db: string, id: string, value?: unknown) {
  await changeRecord(db, id, (store, current) => {
    if (JSON.stringify(current) !== JSON.stringify(opened.get(db + ':' + id))) {
      // The emergency copy was written just before this transaction. Never
      // let a stale tab promote that rejected edit on the next page load.
      if (db === DB_NAME && value) {
        try {
          if (localStorage.getItem('colorwork-studio-current-v2') === JSON.stringify(value))
            localStorage.removeItem('colorwork-studio-current-v2');
        } catch { /* Storage may be unavailable. */ }
      }
      window.dispatchEvent(new Event('colorwork-stale'));
      throw new StaleProject('Changed in another tab. Download JSON before reloading.');
    }
    if (db === DB_NAME && current && typeof current === 'object' && 'version' in current && current.version === 1)
      store.put({ original: current }, ['legacy', id]);
    if (value) store.put(value,id);
    else {
      removeRecord(store,id,current);
      if (db === DB_NAME && id !== 'current') {
        const legacy = store.get('current');
        legacy.onsuccess = () => { if (legacy.result?.id === id) store.delete('current'); };
      }
    }
  }).catch(error => {
    if (value && !(error instanceof StaleProject))
      writeFailed({kind:projectKind(db),id});
    throw error;
  });
  rememberProject(db,id,value);
  saved({kind:projectKind(db),id});
}

export async function saveProject(project: Project): Promise<void> {
  const packed = packProject(project);
  await storeProject(DB_NAME,project.id,packed);
}

export async function deleteProject(id: string) {
  await storeProject(DB_NAME,id);
}

export async function loadProject(): Promise<Project | undefined> {
  const id = localStorage.getItem('colorwork-studio-current-id');
  const selected = id ? await transact('readonly', (store) => store.get(id)) : undefined;
  const raw = selected ?? await transact('readonly', (store) => store.get('current'))
    ?? await transact('readonly', store => store.get(records()));
  const project = readProject(raw);
  if (project) rememberProject(DB_NAME,project.id,raw);
  return project;
}

export async function listProjects(): Promise<Project[]> {
  // Project keys are strings. Archived originals use array keys, which sort after strings.
  const all = await transact<unknown[]>('readonly', store => store.getAll(IDBKeyRange.upperBound([], true)));
  return all.map(raw => {
    const item = readProject(raw);
    if (item && !opened.has(DB_NAME + ':' + item.id)) rememberProject(DB_NAME,item.id,raw);
    return item;
  }).filter((item): item is Project => !!item)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((item, index, entries) => entries.findIndex((other) => other.id === item.id) === index);
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function fileSafeName(name: string) {
  return name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/\s+/g, '-') || 'colorwork-project';
}
