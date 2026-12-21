import { changeRecord, COMPOSER, DB_NAME, MOTIFS, records, transact } from './storage.ts';
import { keyOf, localCopy, normalize, type Base, type Entry, type Key, type RecordData } from './cloudFormat.ts';
import { packProject, readProject } from './projectFormat.ts';

const stores = [DB_NAME,MOTIFS,COMPOSER];
const db = (key: Key) => key.kind === 'recolor' ? DB_NAME : key.kind === 'composer' ? COMPOSER : MOTIFS;
const current = 'colorwork-studio-current-id';
const copies = ['colorwork-studio-current-v2','colorwork-studio-current'];
const baseKey = (owner: string, key: Key) => ['cloud',owner,key.id];
export type Local = Key & {raw: unknown; value?: RecordData | null; base?: Base};

function identify(name: string, id: string): Key {
  return {id,kind:name === DB_NAME ? 'recolor' : name === COMPOSER ? 'composer' :
    id.includes(':') ? 'recovery' : 'motif'};
}

export async function indexLocal(owner: string) {
  const keys = new Map<string,Key>();
  await Promise.all(stores.map(async name => {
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
  const name = db(key);
  const [raw,removed,base] = await Promise.all([
    transact('readonly',s => s.get(key.id),name),
    transact('readonly',s => s.get(['removed',key.id]),name),
    transact<Base | undefined>('readonly',s => s.get(baseKey(owner,key)),name),
  ]);
  return {...key, raw,base, value: raw !== undefined ? normalize(key,raw) : removed ? null : undefined};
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
  replacement?: RecordData | null, preserve = false) {
  const copy = preserve && local.value ? localCopy(local.value) : undefined;
  await changeRecord(db(local),local.id,(store,raw) => {
    const prior = store.get(baseKey(owner,local));
    const removed = store.get(['removed',local.id]);
    removed.onsuccess = () => {
      const changed = JSON.stringify(raw) !== JSON.stringify(local.raw) ||
        (raw === undefined && !!removed.result !== (local.value === null));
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
      if (replacement === null || (replacement === undefined && local.value === null))
        store.put(true,['removed',local.id]);
      else store.delete(['removed',local.id]);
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

export async function inventory() {
  const entries: Entry[] = [];
  await Promise.all(stores.map(async name => {
    const all = await transact('readonly',s => s.getAll(records()),name);
    for (const raw of all) {
      const key = identify(name,raw.key ?? raw.id);
      entries.push({...key,value:normalize(key,raw)});
    }
  }));
  return entries;
}

export async function backupArchive(entries: Entry[]) {
  const {zipSync,strToU8} = await import('fflate');
  const files: Record<string,Uint8Array> = {};
  entries.forEach(({kind,value},i) => {
    if (!value) return;
    const item = 'motif' in value ? value.motif : value;
    const ext = kind === 'recolor' ? 'colorwork' : kind === 'composer' ? 'scarf' : 'motif';
    const name = item.name.replace(/[^\p{L}\p{N} _-]/gu,'_').slice(0,65);
    files[kind + '/' + (i+1) + '-' + name + '.' + ext + '.json'] = strToU8(JSON.stringify(item));
  });
  files['manifest.json'] = strToU8(JSON.stringify(entries.map(({kind,id,value}) =>
    value && 'motif' in value ? {kind,id,savedAt:value.savedAt} : {kind,id})));
  return new Blob([zipSync(files,{level:1}) as Uint8Array<ArrayBuffer>], {type:'application/zip'});
}
