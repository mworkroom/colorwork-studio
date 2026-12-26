import { changeRecord, COLORWAYS, COMPOSER, database, DB_NAME, MOTIFS, projectKind, records, rememberProject, saved, transact, yarnDatabase } from './storage.ts';
import { canonical, keyOf, localCopy, normalize, readTrash, type Base, type Entry, type Key, type RecordData, type Trash } from './cloudFormat.ts';
import { packProject, readProject } from './projectFormat.ts';

const stores = (owner:string) => [MOTIFS,DB_NAME,COMPOSER,COLORWAYS,yarnDatabase(owner)];
export const db = (key: Key,owner:string) => key.kind === 'recolor' ? DB_NAME : key.kind === 'composer' ? COMPOSER :
  key.kind === 'colorways' ? COLORWAYS : key.kind === 'yarn' ? yarnDatabase(owner) : MOTIFS;
const current = 'colorwork-studio-current-id';
const copies = ['colorwork-studio-current-v2','colorwork-studio-current'];
const baseKey = (owner: string, key: Key) => ['cloud',owner,key.id];
export type Local = Key & {raw: unknown; value?: RecordData | null; base?: Base; trash?: Trash};

function identify(name: string, id: string): Key {
  return {id,kind:name !== MOTIFS ? projectKind(name) :
    id.includes(':') ? 'recovery' : 'motif'};
}

export async function indexLocal(owner: string) {
  const keys = new Map<string,Key>();
  await Promise.all(stores(owner).map(async name => {
    const all = await transact('readonly',s => s.getAllKeys(),name);
    for (const k of all) {
      const id = typeof k === 'string' ? k : Array.isArray(k) && k[0] === 'removed' ? k[1]
        : Array.isArray(k) && k[0] === 'cloud' && k[1] === owner ? k[2] : null;
      if (typeof id !== 'string') continue;
      const key = identify(name,id);
      keys.set(keyOf(key),key);
    }
  }));
  return keys;
}

export async function readLocal(owner: string, key: Key): Promise<Local> {
  const name = db(key,owner);
  const [raw,removed,base] = await Promise.all([
    transact('readonly',s => s.get(key.id),name),
    transact('readonly',s => s.get(['removed',key.id]),name),
    transact<Base | undefined>('readonly',s => s.get(baseKey(owner,key)),name),
  ]);
  const trash = raw === undefined && removed && removed !== true ? readTrash(key,removed) : undefined;
  return {...key, raw,base,trash, value: raw !== undefined ? normalize(key,raw) : removed ? null : undefined};
}

// The legacy "current" alias and the most recent emergency browser copy can
// predate the project list. Preserve the originals and index the working data.
export async function prepareRecolor(owner: string) {
  const legacy = await transact('readonly',s => s.get('current'));
  const old = readProject(legacy);
  if (old && old.id !== 'current') {
    await changeRecord(DB_NAME,old.id,(s,raw) => {
      const existing = readProject(raw);
      if (raw === undefined || (existing && existing.updatedAt < old.updatedAt)) {
        if (raw) s.put({original:raw},['legacy',old.id]);
        s.put(legacy,old.id);
      }
    });
    await changeRecord(DB_NAME,'current',(s,raw) => {
      if (JSON.stringify(raw) !== JSON.stringify(legacy)) throw new Error('Legacy record changed.');
      s.put({original:raw},['legacy','current']);
      s.delete('current');
    });
    if (!localStorage.getItem(current)) localStorage.setItem(current,old.id);
  }
  const id = localStorage.getItem(current);
  if (!id) return;
  for (const name of copies) {
    let copy;
    try { copy = readProject(JSON.parse(localStorage.getItem(name) ?? 'null')); } catch { continue; }
    if (copy?.id !== id) continue;
    const local = await readLocal(owner,{kind:'recolor',id});
    if (local.value === null || local.base) break;
    const packed = packProject(copy);
    await changeRecord(DB_NAME,id,(s,raw) => {
      if (raw === undefined || (readProject(raw)?.updatedAt ?? Infinity) < packed.updatedAt) {
        if (raw) s.put({original:raw},['legacy',id]);
        s.put(packed,id);
      }
    });
    break;
  }
}

// Commit the remote baseline and any replacement together. Never replace an edit
// made while the download was in flight, even when Web Locks are unavailable.
export async function checkpoint(owner: string, local: Local, next: Base,
  replacement?: RecordData | null, preserve = false, trash?: Trash) {
  const copy = preserve && local.value ? localCopy(local.value) : undefined;
  await changeRecord(db(local,owner),local.id,(store,raw) => {
    const prior = store.get(baseKey(owner,local));
    const removed = store.get(['removed',local.id]);
    removed.onsuccess = () => {
      const changed = JSON.stringify(raw) !== JSON.stringify(local.raw) ||
        (raw === undefined && (!!removed.result !== (local.value === null) ||
          (!!removed.result && removed.result !== true) !== !!local.trash ||
          (local.trash && canonical(readTrash(local,removed.result)) !== canonical(local.trash))));
      if (JSON.stringify(prior.result) !== JSON.stringify(local.base) ||
          (changed && replacement !== undefined)) {
        store.transaction.abort();
        return;
      }
      if (copy) store.add(copy.value,copy.id);
      if (replacement !== undefined) {
        if (local.kind === 'recolor' && (raw as {version?:number})?.version === 1)
          store.put({original:raw},['legacy',local.id]);
        if (replacement) store.put(replacement,local.id);
        else store.delete(local.id);
      }
      store.put(next,baseKey(owner,local));
      if (changed) return;
      if (replacement === null) store.put(trash ?? true,['removed',local.id]);
      else if (replacement || local.value !== null) store.delete(['removed',local.id]);
    };
  });
  if (replacement !== undefined && local.kind === 'recolor') {
    for (const name of copies) {
      try {
        if (JSON.parse(localStorage.getItem(name) ?? 'null')?.id === local.id) localStorage.removeItem(name);
      } catch { /* The IndexedDB document is authoritative. */ }
    }
    if (!replacement && localStorage.getItem(current) === local.id) localStorage.removeItem(current);
    if (replacement && !localStorage.getItem(current)) localStorage.setItem(current,local.id);
  }
  return copy;
}

export async function inventory(owner:string) {
  const entries: Entry[] = [];
  await Promise.all(stores(owner).map(async name => {
    const [all, removed] = await Promise.all([
      transact('readonly',s => s.getAll(records()),name),
      name === MOTIFS ? [] : transact('readonly',s => s.getAll(IDBKeyRange.bound(['removed'],['removed',[]])),name),
    ]);
    for (const raw of all) {
      const key = identify(name,name === MOTIFS ? raw.key ?? raw.id : raw.id);
      entries.push({...key,value:normalize(key,raw)});
    }
    for (const item of removed) {
      if (item === true || all.some(r => r.id === item.project?.id)) continue;
      const key = identify(name,item.project.id);
      entries.push({...key,value:null,trash:readTrash(key,item)});
    }
  }));
  return entries;
}

export { backupArchive } from './backupFormat.ts';

function locked<T>(owner: string, task: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request('colorwork-sync:'+owner, task) : task();
}

export async function recoverProject(owner: string, entry: Entry) {
  const {id,trash} = entry;
  if (!trash) throw new Error('Missing deleted project.');
  await locked(owner,() => changeRecord(db(entry,owner),id,(store,raw) => {
    if (raw !== undefined) throw new Error('This project already exists.');
    const marker = store.get(['removed',id]);
    marker.onsuccess = () => {
      if (!marker.result || marker.result === true || canonical(readTrash(entry,marker.result)) !== canonical(trash)) {
        store.transaction.abort();
        return;
      }
      store.add(trash.project,id);
      store.delete(['removed',id]);
    };
  }));
  rememberProject(db(entry,owner),id,trash.project);
  saved({kind:entry.kind,id});
}

// IndexedDB transactions are scoped to one database. Commit motifs and their
// recovery rows together, then each project store. A retry skips prior imports.
export async function mergeBackup(owner: string, before: Entry[], additions: Entry[]) {
  const committed: Key[] = [];
  try {
    await locked(owner,async () => {
      const baseline = new Map(before.map(entry => [keyOf(entry),entry]));
      const now = await inventory(owner);
      if (now.length !== before.length || now.some(entry => canonical(baseline.get(keyOf(entry))) !== canonical(entry)))
        throw new Error('Data changed during review.');
      for (const name of stores(owner)) {
        const group = additions.filter(entry => db(entry,owner) === name);
        if (!group.length) continue;
        const connection = await database(name);
        await new Promise<void>((resolve,reject) => {
          const tx = connection.transaction('projects','readwrite');
          const store = tx.objectStore('projects');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error ?? new Error('Saved work changed.'));
          for (const {id,value,trash} of group) {
            const live = store.getKey(id);
            const marker = store.get(['removed',id]);
            marker.onsuccess = () => {
              if (live.result !== undefined || (marker.result && marker.result !== true)) {
                tx.abort();
                return;
              }
              if (trash) store.put(trash,['removed',id]);
              else {
                store.add(value,id);
                store.delete(['removed',id]);
              }
            };
          }
        });
        for (const entry of group) {
          if (name !== MOTIFS && entry.value) rememberProject(name,entry.id,entry.value);
          committed.push({kind:entry.kind,id:entry.id});
        }
      }
    });
  } finally {
    if (committed.length) saved(...committed);
  }
}
