import { changeRecord, records, transact } from './storage.ts';
import { readKnit, type KnitChart, type KnitItem, type Position } from './knit.ts';
import { deviceRow, reconcile, stageRow, validDevice, type DeviceItem, type RowConflict } from './knitOffline.ts';

export class KnitConflict extends Error {
  constructor() { super('This chart changed on another device. Reopen it before trying again.'); }
}

type Remote = {
  library:()=>Promise<KnitItem[]>;
  open:(item:KnitItem)=>Promise<KnitChart>;
  move:(item:KnitItem,position:Position)=>Promise<KnitItem>;
};
type State = {
  online:boolean; shell:boolean; syncing:boolean; failed:boolean; storageError:boolean;
  items?:KnitItem[]; cached:Map<string,DeviceItem>; conflicts:Map<string,RowConflict>;
};

async function prepareShell() {
  if (!import.meta.env.PROD || !navigator.serviceWorker) return false;
  const root = new URL(import.meta.env.BASE_URL,location.origin);
  const registration = await navigator.serviceWorker.getRegistration(root.href);
  if (registration?.scope !== root.href || !registration.active) {
    await navigator.serviceWorker.register(new URL('knit-worker.js',root),{scope:root.href,updateViaCache:'none'});
  } else if (navigator.onLine) {
    void registration.update().catch(()=>{ /* The installed shell remains usable. */ });
  }
  const worker = (await navigator.serviceWorker.ready).active;
  if (!worker || worker.scriptURL !== new URL('knit-worker.js',root).href) return false;
  return new Promise<boolean>(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = e => { channel.port1.close(); resolve(e.data === true); };
    worker.postMessage('knit-ready',[channel.port2]);
  });
}

export function knitShelf(owner:string,remote:Remote) {
  const db = 'colorwork-studio:knit:v1:'+owner;
  const listeners = new Set<()=>void>();
  let state:State = {online:false,shell:false,syncing:false,failed:false,storageError:false,
    cached:new Map(),conflicts:new Map()};
  function update(patch:Partial<State>) {
    state = {...state,...patch};
    listeners.forEach(fn => fn());
  }
  function subscribe(fn:()=>void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }

  // Small list entries use string keys. The grid is only read on opening, and
  // written atomically with its entry, never on individual remote key presses.
  async function change(id:string,edit:(old?:DeviceItem)=>DeviceItem|undefined,chart?:KnitChart) {
    let result:DeviceItem | undefined;
    try {
      await changeRecord(db,id,(store,raw) => {
        const old = raw as DeviceItem | undefined;
        result = edit(old && validDevice(old) ? old : undefined);
        if (!result) {
          store.delete(id);
          store.delete(['grid',id]);
        } else {
          if (chart) store.put(chart,['grid',id]);
          store.put(result,id);
        }
      });
    } catch (e) {
      if (!(e instanceof KnitConflict)) update({storageError:true});
      throw e;
    }
    const cached = new Map(state.cached);
    if (result) cached.set(id,result);
    else cached.delete(id);
    update({cached});
    return result;
  }
  async function load() {
    try {
      const rows = await transact<DeviceItem[]>('readonly',s=>s.getAll(records()),db);
      const cached = new Map(rows.filter(validDevice).map(item=>[item.id,item]));
      update({cached,storageError:false});
    } catch { update({storageError:true}); }
  }
  function localItems() {
    return Array.from(state.cached.values()).sort((a,b)=>b.meta.sentAt-a.meta.sentAt);
  }
  let scan = false, work = false, running = false, mounted = false;
  const connected = () => mounted && state.online && navigator.onLine;

  async function refreshList() {
    const before = new Map(state.cached);
    const items = await remote.library();
    if (!connected()) return;
    const heads = new Map(items.map(item=>[item.id,item]));
    const conflicts = new Map<string,RowConflict>();
    for (const [id,previous] of before) {
      const cloud = heads.get(id);
      if (cloud?.revision === previous.revision && cloud.positionRevision === previous.positionRevision) continue;
      await change(id,old=>{
        if (!old || old.revision !== previous.revision) return old;
        const next = reconcile(old,cloud);
        if (next === 'conflict') {
          conflicts.set(id,{device:old,cloud});
          return old;
        }
        if (next && deviceRow(next) !== deviceRow(old)) next.ticket = crypto.randomUUID();
        return next;
      });
    }
    update({items,conflicts,failed:false});
  }
  async function push(device:DeviceItem) {
    const {id} = device;
    const queued = await change(id,old => {
      if (!old?.pending || old.revision !== device.revision) return old;
      return {...old,sending:old.pending};
    });
    if (!queued?.sending || !connected()) return;
    const sent = queued.sending;
    const saved = await remote.move(queued,sent);
    // A newer tap may have landed during the request. Advance the baseline
    // without dropping the newer position or replacing a different grid.
    await change(id,old => {
      if (!old || old.revision !== saved.revision || old.positionRevision !== queued.positionRevision) return old;
      return {...old,position:saved.position,positionRevision:saved.positionRevision,
        pending:old.ticket === queued.ticket ? undefined : old.pending,sending:undefined};
    });
    update({items:state.items?.map(item=>item.id === id ? {...item,position:saved.position,
      positionRevision:saved.positionRevision} : item)});
  }
  async function run(full=false) {
    scan ||= full || state.failed;
    work = true;
    if (running || !mounted) return;
    running = true;
    update({syncing:true});
    try {
      while (work && mounted) {
        work = false;
        if (scan) {
          scan = false;
          await load();
          // Editor-only visits need no Knit download unless a row is waiting.
          if (connected() && (listeners.size || Array.from(state.cached.values()).some(c=>c.pending))) {
            await refreshList();
          }
        }
        if (!connected()) {
          update({items:localItems(),failed:false});
          continue;
        }
        for (const device of state.cached.values()) {
          if (!connected() || !device.pending || state.conflicts.has(device.id)) continue;
          await push(device);
        }
        update({failed:false});
      }
    } catch (error) {
      if (error instanceof KnitConflict && connected()) {
        const prior = state.conflicts;
        try {
          await refreshList();
          // Retry the other charts even if one needs a manual decision.
          if (Array.from(state.conflicts.keys()).some(id=>!prior.has(id))) work = true;
        }
        catch { update({failed:true}); }
      } else {
        update({failed:true,items:state.items ?? localItems()});
      }
    } finally {
      running = false;
      update({syncing:false});
      if (work && mounted) void run();
    }
  }
  function connect(verified:boolean) {
    mounted = true;
    update({online:verified});
    if (!state.shell) void prepareShell().then(shell=>update({shell})).catch(()=>update({shell:false}));
    void run(true);
    const resume = () => { if (!document.hidden) void run(true); };
    const timer = window.setInterval(()=>{
      if (!document.hidden && connected() && (state.failed || Array.from(state.cached.values())
        .some(c=>c.pending && !state.conflicts.has(c.id)))) void run(true);
    },20000);
    document.addEventListener('visibilitychange',resume);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange',resume);
      window.clearInterval(timer);
    };
  }

  async function open(item:KnitItem) {
    const {id,revision} = item;
    const cached = state.cached.get(id);
    if (state.conflicts.has(id)) throw new KnitConflict();
    let chart:KnitChart | undefined;
    if (cached?.revision === revision) {
      try {
        chart = readKnit(await transact('readonly',s=>s.get(['grid',id]),db));
      } catch { /* A missing or damaged grid must be downloaded again. */ }
    }
    const download = !chart;
    if (!chart) {
      if (!connected()) throw new Error('Chart unavailable offline.');
      chart = await remote.open(item);
    }
    const next = await change(id,old=>{
      if (old?.ticket !== cached?.ticket || (old?.pending && old.revision !== revision)) throw new KnitConflict();
      const base = old?.revision === revision ? old : {...item,ticket:''};
      return stageRow(base,deviceRow(base),Date.now(),crypto.randomUUID());
    },download ? chart : undefined);
    void run();
    return {item:next!,chart};
  }
  async function move(item:DeviceItem,row:number) {
    const next = await change(item.id,old=>{
      if (!old || old.ticket !== item.ticket || state.conflicts.has(item.id)) throw new KnitConflict();
      return stageRow(old,row,Date.now(),crypto.randomUUID());
    });
    void run();
    return next!;
  }
  async function resolve({device,cloud}:RowConflict,local:boolean) {
    await change(device.id,old=>{
      if (!old || old.ticket !== device.ticket) throw new KnitConflict();
      if (!cloud || cloud.revision !== device.revision) {
        if (local) throw new KnitConflict();
        return undefined;
      }
      const base = {...cloud,ticket:crypto.randomUUID()};
      return local ? stageRow(base,deviceRow(old),Date.now(),base.ticket) : base;
    });
    const conflicts = new Map(state.conflicts);
    conflicts.delete(device.id);
    update({conflicts});
    void run(true);
  }
  async function forget(id:string) {
    await change(id,()=>undefined);
    update({items:state.items?.filter(c=>c.id!==id)});
  }
  return {subscribe,snapshot:()=>state,connect,refresh:()=>void run(true),open,move,resolve,forget};
}
export type KnitShelf = ReturnType<typeof knitShelf>;
