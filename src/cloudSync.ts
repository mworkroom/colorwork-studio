import { canonical, decode, digest, encode, keyOf, readTrash, reconcile, sameRecovery, titleOf, type Key, type Row } from './cloudFormat.ts';
import { checkpoint, indexLocal, readLocal, type Local } from './cloudLocal.ts';
import type { CloudApi, Head } from './cloudApi';

export type Report = {
  pending: boolean; failed: number; conflicts: string[]; updates: boolean;
  copied: string[]; lastCheck?: number; stale: boolean; progress?: string; localErrors: number;
};
export const initial: Report = {pending:true,failed:0,conflicts:[],updates:false,copied:[],stale:false,localErrors:0};

export function syncEngine(owner: string, api: CloudApi, signal: AbortSignal, notify: (report: Report) => void) {
  const dirty = new Map<string,Key>();
  const known = new Map<string,Head>();
  const conflicts = new Map<string,string>();
  const failed = new Map<string,Key>();
  const localErrors = new Set<string>();
  const images = new Map<string,Promise<void>>();
  async function ensurePng(hash: string, image: string) {
    if (!images.has(hash)) {
      images.set(hash,api.upload(hash,image).then(async () => {
        if (await digest(await api.download(hash)) !== hash) throw new Error('PNG verification failed.');
      }).catch(error => { images.delete(hash); throw error; }));
    }
    await images.get(hash);
  }
  let state = initial;
  let running = false;
  let timer: number | undefined;
  let rescan = false;
  const report = (patch: Partial<Report>) => {
    state = {...state, ...patch};
    if (!signal.aborted) notify(state);
  };

  async function syncOne(key: Key, local: Local, opening: boolean, head?: Head) {
    const label = keyOf(key);
    const base = local.base;
    const encoded = local.value === undefined ? undefined : await encode(local.value,local.trash);
    let remote = base;
    let row: Row | null = null;
    if (head?.revision !== base?.revision) {
      row = await api.read(key);
      remote = row ? {revision:row.revision,hash:await digest(canonical(row.payload))} : undefined;
      if (row) known.set(label,{kind:key.kind,id:key.id,revision:row.revision});
    }
    signal.throwIfAborted();
    const action = reconcile(encoded?.hash,base,remote);
    if (action === 'missing') throw new Error('Missing cloud record.');
    if (action === 'same') {
      if (encoded?.payload.png) images.set(encoded.payload.png,Promise.resolve());
      if (remote && remote.revision !== base?.revision) await checkpoint(owner,local,remote);
      conflicts.delete(label);
      return;
    }
    if (action === 'pull' || action === 'conflict') {
      if (!opening) {
        if (action === 'conflict') conflicts.set(label,local.value ? titleOf(local.value) : key.id);
        else report({updates:true});
        return;
      }
      row ??= await api.read(key);
      if (!row || !remote || remote.revision !== row.revision) throw new Error('Cloud changed during download.');
      const value = await decode(key,row.payload,api.download);
      const trash = row.payload.trash && readTrash(key,row.payload.trash);
      if ((await encode(value,trash)).hash !== remote.hash) throw new Error('Cloud data could not be verified.');
      if (row.payload.png) images.set(row.payload.png,Promise.resolve());
      signal.throwIfAborted();
      const copy = await checkpoint(owner,local,remote,value,action === 'conflict' && !sameRecovery(local.value,value),trash);
      if (copy) {
        report({copied:[...state.copied,copy.value.name]});
        const next = {kind:copy.kind,id:copy.id};
        dirty.set(keyOf(next),next);
      }
      return;
    }
    if (!encoded) return;
    const {payload,image,hash} = encoded;
    if (payload.png && image) await ensurePng(payload.png,image);
    signal.throwIfAborted();
    const result = await api.write(key,base?.revision ?? 0,payload);
    if (!result) {
      // Another device won, or a previous response was lost. Compare content
      // before declaring a conflict so retries never create duplicate rows.
      const latest = await api.read(key);
      if (!latest || await digest(canonical(latest.payload)) !== hash) {
        conflicts.set(label,local.value ? titleOf(local.value) : key.id);
        return;
      }
      row = latest;
    } else row = result;
    if (row.id !== key.id || row.kind !== key.kind || await digest(canonical(row.payload)) !== hash)
      throw new Error('Cloud write could not be verified.');
    const revision = row.revision;
    await checkpoint(owner,local,{revision,hash});
    known.set(label,{kind:key.kind,id:key.id,revision});
    conflicts.delete(label);
  }

  async function batch(opening: boolean, full: boolean) {
    const jobs = new Map(full ? await indexLocal(owner) : failed);
    if (full) {
      const heads = await api.list();
      known.clear();
      heads.forEach((head,id) => { known.set(id,head); jobs.set(id,head); });
    }
    dirty.forEach((key,id) => jobs.set(id,key));
    dirty.clear();
    // Make recovery and live records durable before propagating any deletions.
    const queue = [...jobs.values()];
    let completed = 0;
    const tombstones: Key[] = [];
    async function work(keys: Key[], defer: boolean) {
      let next = 0;
      async function worker() {
        while (next < keys.length) {
          signal.throwIfAborted();
          const key = keys[next++];
          const id = keyOf(key);
          try {
            const local = await readLocal(owner,key);
            if (defer && local.value === null) { failed.delete(id); tombstones.push(key); continue; }
            await syncOne(key,local,opening,known.get(id));
            failed.delete(id);
          } catch {
            failed.set(id,key);
          }
          if (opening) report({progress:++completed + ' / ' + queue.length});
        }
      }
      await Promise.all(Array.from({length:Math.min(4,keys.length)},worker));
    }
    await work(queue,true);
    if (!failed.size && !conflicts.size) await work(tombstones,false);
    else for (const key of tombstones) failed.set(keyOf(key),key);
  }

  function schedule(delay: number) {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void run(false,rescan),delay);
  }
  async function run(opening = false,full = false) {
    if (signal.aborted) return;
    if (running) { rescan ||= full; return; }
    running = true;
    rescan = false;
    window.clearTimeout(timer);
    report({pending:true});
    let error = false;
    try {
      const work = async () => {
        await batch(opening,full);
        if (opening && dirty.size) await batch(false,false);
      };
      if (navigator.locks) await navigator.locks.request('colorwork-sync:'+owner,{signal},work);
      else await work();
    } catch { error = true; }
    running = false;
    if (signal.aborted) return;
    report({pending:dirty.size > 0,failed:failed.size + Number(error),conflicts:[...conflicts.values()],progress:undefined,
      lastCheck: !error && !failed.size ? Date.now() : state.lastCheck});
    if (dirty.size || rescan) schedule(650);
    else if (state.failed) { rescan = true; schedule(20000); }
  }
  function changed(keys: Key[]) {
    for (const key of keys) {
      dirty.set(keyOf(key),key);
      localErrors.delete(keyOf(key));
    }
    report({pending:true,localErrors:localErrors.size});
    if (!running) schedule(650);
  }
  async function check() {
    if (running || dirty.size || signal.aborted || document.hidden) return;
    if (failed.size || state.failed) return run(false,true);
    try {
      const heads = await api.list();
      if (heads.size !== known.size || [...heads].some(([id,h]) => h.revision !== known.get(id)?.revision))
        report({updates:true});
    } catch { report({failed:1}); }
  }
  function start() {
    const onSave = (e: Event) => changed((e as CustomEvent<Key[]>).detail);
    window.addEventListener('colorwork-saved',onSave,{signal});
    window.addEventListener('colorwork-write-error',e => {
      localErrors.add(keyOf((e as CustomEvent<Key>).detail));
      report({localErrors:localErrors.size});
    },{signal});
    window.addEventListener('colorwork-stale',() => report({stale:true}),{signal});
    window.addEventListener('online',() => void run(false,true),{signal});
    document.addEventListener('visibilitychange',() => {
      if (document.hidden && dirty.size) void run();
      else void check();
    },{signal});
    const poll = window.setInterval(check,60000);
    signal.addEventListener('abort',() => { window.clearTimeout(timer); window.clearInterval(poll); });
    return run(true,true);
  }
  return {start,retry:() => run(false,true)};
}
