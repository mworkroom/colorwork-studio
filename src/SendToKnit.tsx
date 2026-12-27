import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Dialog } from './MotifImport';
import { currentRow, directions, knitCount, startRow, type Direction, type KnitChart, type KnitItem, type KnitMeta } from './knit';
import { KnitConflict, type KnitApi } from './knitApi';

export const KnitContext = createContext<KnitApi | null>(null);

export function Thumbnail({meta}:{meta:KnitMeta}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    meta.preview.forEach((row,y) => row.forEach((color,x) => {
      ctx.fillStyle = color;
      ctx.fillRect(x,y,1,1);
    }));
  },[meta]);
  return <span className="knit-thumb">
    <canvas ref={ref} width={meta.preview[0].length} height={meta.preview.length}
      style={{aspectRatio:Math.max(.33,meta.width/meta.height)}} aria-hidden="true"/>
  </span>;
}

export function SendToKnit({make}:{make?:(() => KnitChart) | null}) {
  const api = useContext(KnitContext);
  const [chart,setChart] = useState<KnitChart>();
  return <>
    <button className="secondary-button knit-send" disabled={!make || !api}
      title={!api ? 'Reconnect to send a chart' : undefined}
      onClick={() => {
        try { setChart(make!()); }
        catch (e) { alert(e instanceof Error ? e.message : 'Check the chart before sending.'); }
      }}>Send to Knit</button>
    {chart && api && createPortal(<SendDialog chart={chart} api={api} close={() => setChart(undefined)}/>,document.body)}
  </>;
}

function SendDialog({chart,api,close}:{chart:KnitChart; api:KnitApi; close:()=>void}) {
  const {meta} = chart;
  const [newId] = useState(() => crypto.randomUUID());
  const [copies,setCopies] = useState<KnitItem[]>();
  const [target,setTarget] = useState('');
  const [name,setName] = useState(meta.name);
  const [direction,setDirection] = useState(meta.direction);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const prior = copies?.find(c => c.id === target);
  const initialRow = startRow(meta,prior);
  useEffect(() => {
    let active = true;
    api.library().then(items => {
      if (active) setCopies(items.filter(c => c.meta.sourceKey === meta.sourceKey));
    }).catch(() => { if (active) setError('Could not load Knit copies. Check the connection and reopen this dialog.'); });
    return () => { active = false; };
  },[api,meta.sourceKey]);

  async function send() {
    if (!copies || !name.trim() || busy) return;
    if (prior && !confirm('Replace “'+prior.meta.name+'” in Knit?\nRow '+currentRow(prior)+' → Row '+initialRow+
      '\nThe previous copy will be overwritten.')) return;
    setBusy(true);
    setError('');
    try {
      await api.send({...chart,meta:{...meta,name:name.trim(),direction,initialRow,sentAt:Date.now()}},prior?.id ?? newId,prior);
      close();
      location.hash = 'knit';
    } catch (e) {
      setBusy(false);
      setError(e instanceof KnitConflict ? 'The chart or row changed. Close this dialog and check Knit before sending again.' : 'Could not confirm the transfer. Check Knit before retrying.');
    }
  }
  return <Dialog title="Send to Knit" close={() => { if (!busy) close(); }}>
    <form className="knit-form" onSubmit={e => { e.preventDefault(); void send(); }}>
      <div className="knit-summary"><Thumbnail meta={meta}/><div>
        <strong>{meta.yoke?'Yoke · '+meta.yoke.repeats+' repeats':knitCount(meta.width,meta.double)} × {meta.height} rows</strong>
        {chart.triangle && <p>Triangle scarf · Turn after row {chart.triangle.turn} · {chart.triangle.sections.length} {chart.triangle.sections.length===1?'section':'sections'}</p>}
        <p>Edits here won’t change a copy in Knit until it’s sent again.</p>
      </div></div>
      {!!copies?.length && <label>Destination
        <select disabled={busy} value={target} onChange={e => {
          const item = copies.find(c => c.id === e.target.value);
          setTarget(e.target.value);
          setName(item?.meta.name ?? meta.name);
          const next=item?.meta.direction ?? meta.direction;
          setDirection(chart.triangle && next==='round' ? meta.direction : next);
        }}>
          <option value="">New copy</option>
          {copies.map((item,i) => <option key={item.id} value={item.id}>Replace {i+1}. {item.meta.name} · Row {currentRow(item)} · {new Date(item.meta.sentAt).toLocaleString()}</option>)}
        </select>
      </label>}
      <label>Chart name<input disabled={busy} value={name} onChange={e => setName(e.target.value)} required/></label>
      <label>Knitting direction<select disabled={busy||!!meta.yoke} value={direction} onChange={e => setDirection(e.target.value as Direction)}>
        {Object.entries(directions).filter(([id])=>!chart.triangle || id!=='round').map(([id,label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      {prior && <p>{initialRow === currentRow(prior) ? 'Keep row '+initialRow+'.' :
        'Row '+currentRow(prior)+' is missing. Start at row '+initialRow+'.'}</p>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" disabled={busy} className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={busy || !copies || !name.trim()}>
          {busy ? 'Sending…' : prior ? 'Replace copy' : 'Send copy'}
        </button>
      </footer>
    </form>
  </Dialog>;
}
