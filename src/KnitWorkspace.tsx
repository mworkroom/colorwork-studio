import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { Brand, StudioHeader } from './StudioHeader';
import { KnitContext, Thumbnail } from './SendToKnit';
import { currentRow, directions, knitCount, sources, type KnitChart, type KnitItem } from './knit';
import { KnitConflict, type KnitApi } from './knitApi';
import { deviceRow, type DeviceItem, type RowConflict } from './knitOffline';
import { KnitViewer } from './KnitViewer';

export function KnitWorkspace({limited=false}:{limited?:boolean}) {
  const api = useContext(KnitContext);
  return <div className="knit">
    {api ? <Library api={api} limited={limited}/> : <><StudioHeader knit /><main className="knit-empty">
      <h1>Knit needs a connection</h1><p>Reconnect and reload to see saved charts.</p>
      <button className="primary-button" onClick={() => location.reload()}>Reload</button>
    </main></>}
  </div>;
}

function Library({api,limited}:{api:KnitApi;limited:boolean}) {
  const {shelf} = api;
  const {items,cached,online,failed,storageError,shell,conflicts,syncing} = useSyncExternalStore(shelf.subscribe,shelf.snapshot);
  const [opened,setOpened] = useState<{item:DeviceItem;chart:KnitChart}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  useEffect(() => {
    if (!opened) shelf.refresh();
  },[opened,shelf]);

  async function run(action:()=>Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (e) {
      setError(e instanceof KnitConflict ? 'This chart changed. Refresh to check the latest copy.' :
        'Could not finish. Check the connection and device storage, then refresh Knit.');
    } finally { setBusy(false); }
  }
  function open(item:KnitItem) {
    void run(async () => setOpened(await shelf.open(item)));
  }
  function remove(item:KnitItem) {
    if (!confirm('Delete “'+item.meta.name+'” and its row position from Knit on all devices? The original stays in '+sources[item.meta.source]+'.')) return;
    void run(async () => {
      const clean = await api.remove(item);
      if (!clean) setError('Chart deleted. Its saved row could not be removed.');
    });
  }
  if (opened) return <KnitViewer {...opened} shelf={shelf} close={() => setOpened(undefined)}/>;
  const offline = !online || failed;
  const list = items?.map(item=>{
    const local = cached.get(item.id);
    return local?.revision === item.revision ? {...local,position:local.pending ?? local.position} : item;
  });
  const available = (item:KnitItem) => cached.get(item.id)?.revision === item.revision;
  const recent = list?.filter(c => c.position && !conflicts.has(c.id) && (!offline || available(c)))
    .sort((a,b) => b.position!.openedAt-a.position!.openedAt)[0];
  function conflictMessage({device,cloud}:RowConflict) {
    const same = cloud?.revision === device.revision;
    return <section className="knit-warning" key={device.id}>
      <strong>{device.meta.name} · Row {deviceRow(device)} on this device</strong>
      <p>{same ? 'Another device saved row '+currentRow(cloud)+'. Choose which row to keep.' :
        cloud ? 'This chart was replaced. The new copy starts at row '+currentRow(cloud)+'.' :
          'This chart was deleted on another device.'}</p>
      {same && <button className="primary-button" disabled={busy || offline}
        onClick={()=>run(()=>shelf.resolve({device,cloud},true))}>Keep row {deviceRow(device)}</button>}
      <button className="secondary-button" disabled={busy || offline}
        onClick={()=>run(()=>shelf.resolve({device,cloud},false))}>
        {same ? 'Use cloud row '+currentRow(cloud) : 'Discard old device copy'}
      </button>
    </section>;
  }
  return <>{limited || !online ? <header className="app-header knit-only">
    <Brand/>
    {online ? <button className="secondary-button" onClick={()=>location.reload()}>Open Studio</button>
      : <span>Offline · Knit only</span>}
  </header> : <StudioHeader knit />}<main className="knit-library">
    <div className="knit-heading">
      <h1>Knit charts</h1>
      <button className="secondary-button" disabled={busy || syncing} onClick={() => {setError(''); shelf.refresh();}}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 4v6h-6M21 10a9 9 0 1 0 0 5"/>
        </svg>Refresh
      </button>
    </div>
    {storageError && <p role="alert">Device storage unavailable. Check free space and refresh before knitting.</p>}
    {offline && <p className="knit-note" role="status">{failed && online ? 'Sync unavailable.' : 'Offline.'} Saved rows will sync when connected.</p>}
    {Array.from(conflicts.values(),conflictMessage)}
    {error && <p role="alert">{error}</p>}
    {!items && <p role="status">Loading charts…</p>}
    {items?.length === 0 && offline && <p>Open a chart online once to keep it on this device.</p>}
    {items?.length === 0 && !offline && <section className="knit-empty">
      <div className="motif-star" aria-hidden="true"/>
      <h2>Choose a chart to knit</h2>
      <p>Open a design and select <strong>Send to Knit</strong> to keep a separate copy here.</p>
      <div>{(['recolor','motif','composer'] as const).map(key =>
        <a key={key} className="secondary-button" href={key === 'motif' ? '#motifs' : '#'+key}>{sources[key]}</a>)}</div>
    </section>}
    {recent && <button className="knit-recent" disabled={busy} onClick={() => open(recent)}>
      <Thumbnail meta={recent.meta}/><span><strong>Continue knitting</strong>{recent.meta.name}</span>
      <b>Row {currentRow(recent)} →</b>
    </button>}
    <div className="knit-cards">
      {list?.map(item => {
        const {meta} = item;
        return <article key={item.id}>
          <button className="knit-card" disabled={busy || conflicts.has(item.id) || (offline && !available(item))} onClick={() => open(item)}>
            <Thumbnail meta={meta}/>
            <span className="knit-details">
              <span>{sources[meta.source]}<time dateTime={new Date(meta.sentAt).toISOString()}>
                {new Date(meta.sentAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}
              </time></span>
              <strong>{meta.name}</strong>
              <span>{meta.yoke?'Yoke · '+meta.yoke.repeats+' repeats':knitCount(meta.width,meta.double)} × {meta.height} rows</span>
              <span>{directions[meta.direction]}{meta.double ? ' · Double knitting' : ''}</span>
              <span className="knit-availability" data-ready={available(item) && shell}>
                {conflicts.has(item.id) ? 'Review saved rows' : cached.get(item.id)?.pending ? 'Saved locally · Sync pending' :
                  !available(item) ? 'Open to save offline' : shell ? 'Available offline' : 'Offline launch unavailable'}
              </span>
              <b>Row {currentRow(item)}</b>
            </span>
          </button>
          <button className="text-button" disabled={busy || offline || !!cached.get(item.id)?.pending} aria-label={'Delete '+meta.name} onClick={() => remove(item)}>Delete</button>
        </article>;
      })}
    </div>
  </main></>;
}
