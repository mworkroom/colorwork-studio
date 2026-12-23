import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { KnitContext, Thumbnail } from './SendToKnit';
import { currentRow, directions, knitCount, sources, type KnitChart, type KnitItem } from './knit';
import { KnitConflict, type KnitApi } from './knitApi';
import { KnitViewer } from './KnitViewer';

export function KnitWorkspace() {
  const api = useContext(KnitContext);
  return <div className="knit">
    {api ? <Library api={api}/> : <><StudioHeader knit /><main className="knit-empty">
      <h1>Knit needs a connection</h1><p>Reconnect and reload to see saved charts.</p>
      <button className="primary-button" onClick={() => location.reload()}>Reload</button>
    </main></>}
  </div>;
}

function Library({api}:{api:KnitApi}) {
  const [items,setItems] = useState<KnitItem[]>();
  const [opened,setOpened] = useState<{item:KnitItem;chart:KnitChart}>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const pending = useRef(false);
  const run = useCallback(async (action:()=>Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (e) {
      setError(e instanceof KnitConflict ? 'This chart changed on another device. Refresh to see the latest copy.' :
        'Could not finish. Check the connection and refresh Knit.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  },[]);
  const refresh = useCallback(() => run(async () => setItems(await api.library())),[api,run]);
  useEffect(() => {
    if (opened) return;
    void refresh();
    const resume = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange',resume);
    return () => document.removeEventListener('visibilitychange',resume);
  },[opened,refresh]);

  function open(item:KnitItem) {
    void run(async () => {
      const chart = await api.open(item);
      const updated = await api.move(item,{row:currentRow(item),openedAt:Date.now(),chartRevision:item.revision});
      setOpened({item:updated,chart});
    });
  }
  function remove(item:KnitItem) {
    if (!confirm('Delete “'+item.meta.name+'” and its row position from Knit on all devices? The original stays in '+sources[item.meta.source]+'.')) return;
    void run(async () => {
      const clean = await api.remove(item);
      setItems(prev => prev?.filter(c => c.id !== item.id));
      if (!clean) setError('Chart deleted. Its saved row could not be removed.');
    });
  }
  if (opened) return <KnitViewer {...opened} api={api} close={() => setOpened(undefined)}/>;
  const recent = items?.filter(c => c.position).sort((a,b) => b.position!.openedAt-a.position!.openedAt)[0];
  return <><StudioHeader knit /><main className="knit-library">
    <div className="knit-heading">
      <h1>Knit charts</h1>
      <button className="secondary-button" disabled={busy} onClick={refresh}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M21 4v6h-6M21 10a9 9 0 1 0 0 5"/>
        </svg>Refresh
      </button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!items && busy && <p role="status">Loading charts…</p>}
    {items?.length === 0 && <section className="knit-empty">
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
      {items?.map(item => {
        const {meta} = item;
        return <article key={item.id}>
          <button className="knit-card" disabled={busy} onClick={() => open(item)}>
            <Thumbnail meta={meta}/>
            <span className="knit-details">
              <span>{sources[meta.source]}<time dateTime={new Date(meta.sentAt).toISOString()}>
                {new Date(meta.sentAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}
              </time></span>
              <strong>{meta.name}</strong>
              <span>{knitCount(meta.width,meta.double)} × {meta.height} rows</span>
              <span>{directions[meta.direction]}{meta.double ? ' · Double knitting' : ''}</span>
              <b>Row {currentRow(item)}</b>
            </span>
          </button>
          <button className="text-button" disabled={busy} aria-label={'Delete '+meta.name} onClick={() => remove(item)}>Delete</button>
        </article>;
      })}
    </div>
  </main></>;
}
