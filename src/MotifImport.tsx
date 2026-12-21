import { useEffect, useRef, useState, type ReactNode } from 'react';
import { blankGrid, colorCounts, createMotif, defaultGauge, inspectPixels, MAX_SIDE, readMotif, validGauge, validSize, type Gauge, type Motif } from './motif';
import { MotifPixels } from './MotifCanvas';

type PixelSource = ReturnType<typeof inspectPixels>;

async function readPng(file: File) {
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a)
    throw new Error('Choose a PNG or a motif JSON file.');
  const w = header.getUint32(16), h = header.getUint32(20);
  if (w * h > 16777216 || w > 16384 || h > 16384) throw new Error('PNG exceeds the 16 megapixel or 16,384 px side limit.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    return inspectPixels(w, h, ctx.getImageData(0, 0, w, h).data);
  } finally { bitmap.close(); }
}

function asDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file.slice(0, file.size, 'image/png'));
  });
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={ref} className="motif-dialog" onCancel={e => { e.preventDefault(); close(); }} aria-label={title}>
    <header><h2>{title}</h2><button type="button" aria-label="Close" onClick={close}>×</button></header>
    {children}
  </dialog>;
}

export function GaugeFields({ value, onChange }: { value: Gauge; onChange: (value: Gauge) => void }) {
  return <div className="motif-pair">
    {(['stitches', 'rows'] as const).map(key => <label key={key}>{key === 'stitches' ? 'Stitches' : 'Rows'} / 10 cm
      <input type="number" min="1" max="999" step="any" required value={value[key] || ''}
        onChange={e => onChange({ ...value, [key]: Number(e.target.value) })} />
    </label>)}
  </div>;
}

export function MotifImport({ file, close, accept }: { file: File | null; close: () => void; accept: (m: Motif) => void }) {
  const [name, setName] = useState('');
  const [width, setWidth] = useState(48);
  const [height, setHeight] = useState(64);
  const [gauge, setGauge] = useState(defaultGauge);
  const [pixels, setPixels] = useState<PixelSource>();
  const [scale, setScale] = useState(1);
  const [attach, setAttach] = useState(false);
  const [imported, setImported] = useState<Motif>();
  const [needsGauge, setNeedsGauge] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!file) return;
    let active = true;
    async function load(f: File) {
      if (f.size > 64 * 1024 * 1024) throw new Error('Choose a file smaller than 64 MB.');
      let m: Motif;
      if (/\.json$/i.test(f.name) || f.type === 'application/json') {
        const raw = (await f.text()).replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        m = readMotif(parsed);
        if (active) setNeedsGauge(parsed.format === 'colorwork-motif-test');
      } else {
        if (f.size > 30 * 1024 * 1024) throw new Error('Choose a PNG under 30 MB.');
        const source = await readPng(f);
        if (!active) return;
        setPixels(source);
        setNeedsGauge(true);
        setScale(source.defaultScale);
        m = createMotif(source.restore(source.defaultScale), f.name.replace(/\.png$/i, ''));
      }
      if (active) { setName(m.name); setImported(m); }
    }
    load(file).catch(err => { if (active) setError(err instanceof SyntaxError ? 'Invalid JSON. Check the file and try again.' : err.message); });
    return () => { active = false; };
  }, [file]);

  async function confirm() {
    setBusy(true);
    try {
      const m = imported ? { ...imported, name: name.trim() } : createMotif(blankGrid(width, height), name, gauge);
      if (needsGauge) { m.sourceGauge = { ...gauge }; m.gauge = { ...gauge }; }
      if (attach && file) m.sourceImage = await asDataUrl(file);
      accept(m);
    } catch { setError('Could not read the source image. Try again without attaching it.'); }
    finally { setBusy(false); }
  }

  const counts = imported && colorCounts(imported.rows);
  return <Dialog title={file ? 'Import motif' : 'New motif'} close={close}>
    <form onSubmit={e => { e.preventDefault(); void confirm(); }}>
      {error && <p role="alert" className="error-text">{error}</p>}
      {file && !imported && !error && <p>Checking grid and colors…</p>}
      {imported && counts && <>
        <div className="motif-review">
          <MotifPixels grid={imported} />
          <div><strong>{imported.width} stitches × {imported.height} rows</strong>
            <p>{counts.size - Number(counts.has('.'))} colors · {counts.get('.') || 0} transparent</p>
            {pixels && <p>{pixels.width} × {pixels.height} px · {scale}× exact blocks</p>}
            <small>Top-left origin · rows run top to bottom</small>
          </div>
        </div>
        {pixels && <><label>Grid size
          <select aria-label="Grid size" value={scale} onChange={e => {
            const size = Number(e.target.value);
            setScale(size);
            setImported({ ...imported, ...pixels.restore(size) });
          }}>{pixels.scales.map(s => <option key={s} value={s}>{pixels.width / s} × {pixels.height / s} — {s} px per cell</option>)}</select>
        </label>
        <label className="motif-check"><input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} />Include original PNG in backups</label></>}
      </>}
      {(!file || imported) && <label>Motif name<input value={name} placeholder="Untitled motif" onChange={e => setName(e.target.value)} /></label>}
      {!file && <>
        <div className="motif-pair">
          <label>Width (stitches)<input type="number" min="1" max={MAX_SIDE} required value={width || ''} onChange={e => setWidth(+e.target.value)} /></label>
          <label>Height (rows)<input type="number" min="1" max={MAX_SIDE} required value={height || ''} onChange={e => setHeight(+e.target.value)} /></label>
        </div>
      </>}
      {(!file || needsGauge) && <GaugeFields value={gauge} onChange={setGauge} />}
      <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={busy || !validGauge(gauge) || (file ? !imported || !name.trim() : !validSize(width, height))}>
          {file ? 'Import motif' : 'Create motif'}</button>
      </footer>
    </form>
  </Dialog>;
}
