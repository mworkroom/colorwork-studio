import type { Project } from './model';
import { packProject, readProject } from './projectFormat.ts';

const DB_NAME = 'colorwork-studio';
const STORE = 'projects';
const connections = new Map<string, Promise<IDBDatabase>>();

function database(name: string): Promise<IDBDatabase> {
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

export async function saveProject(project: Project): Promise<void> {
  const packed = packProject(project);
  await changeRecord(DB_NAME, project.id, (store, current) => {
    // Keep the original v1 record outside the project list on first conversion.
    if (current && typeof current === 'object' && 'version' in current && current.version === 1)
      store.put({ original: current }, ['legacy', project.id]);
    store.put(packed, project.id);
  });
}

export async function deleteProject(id: string) {
  // Early versions also kept a project under the fixed key used by loadProject.
  const legacy = await transact<Project | undefined>('readonly', store => store.get('current'));
  await transact('readwrite', store => {
    if (legacy?.id === id && id !== 'current') store.delete('current');
    store.delete(['legacy', id]);
    return store.delete(id);
  });
}

export async function loadProject(): Promise<Project | undefined> {
  const id = localStorage.getItem('colorwork-studio-current-id');
  const selected = id ? await transact('readonly', (store) => store.get(id)) : undefined;
  return readProject(selected ?? await transact('readonly', (store) => store.get('current')));
}

export async function listProjects(): Promise<Project[]> {
  // Project keys are strings. Archived originals use array keys, which sort after strings.
  const all = await transact<unknown[]>('readonly', store => store.getAll(IDBKeyRange.upperBound([], true)));
  return all.map(readProject).filter((item): item is Project => !!item)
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
