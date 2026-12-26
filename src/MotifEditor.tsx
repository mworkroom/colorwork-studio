import { useEffect, useMemo, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { SendToKnit } from './SendToKnit';
import { fromMotif } from './knit';
import { MotifLibrary } from './MotifLibrary';
import { downloadBlob, fileSafeName } from './storage';
import { CLEAR, CODES, clampArea, colorCounts, copyArea, flipPixels, place, resizeCanvas, transparentEdges, validGauge, type Area, type Gauge, type Motif } from './motif';
import { CanvasSize } from './CanvasSize';
import { useMotifFolder, useMotifs } from './motifStorage';
import { MotifCanvas, tools, type Tool } from './MotifCanvas';
import { FabricPreview } from './FabricPreview';
import type { FabricDirection } from './fabric';
import { Dialog, GaugeFields, MotifImport } from './MotifImport';

const hints: Record<Tool, string> = {
  pencil: 'Drag to draw with the selected color.',
  erase: 'Drag to make cells transparent.',
  fill: 'Click a region to fill touching cells of the same color.',
  select: 'Drag a rectangle, then drag inside it or use the arrow keys. Esc clears the selection.',
  connected: 'Click a color to clear only its connected area. Diagonals stay separate.',
  color: 'Click a cell to clear that color throughout the motif.',
};

export function FolderSection({ folder, available, permission, blocked, message, connect }: ReturnType<typeof useMotifFolder>) {
  return <section className="motif-backup">
    <h2>Automatic JSON backup</h2>
    <p role="status">{folder && <strong>{folder.name} · </strong>}{message}</p>
    {available && <div className="motif-actions">
      {folder && (!permission || blocked) && <button onClick={() => void connect(false)}>{permission ? 'Retry' : 'Reconnect'}</button>}
      <button onClick={() => void connect(true)}>{folder ? 'Change folder' : 'Choose shared backup folder'}</button>
    </div>}
  </section>;
}

function Palette({ motif, code, choose, commit, yarns }: {
  motif: Motif; code: string; choose: (code: string) => void; commit: (m: Motif) => void; yarns?: boolean;
}) {
  const counts = colorCounts(motif.rows);
  const [hex, setHex] = useState<string | null>(null);
  const index = CODES.indexOf(code);
  const color = motif.palette[index];
  function recolor(next: string) {
    setHex(null);
    if (next.toUpperCase() === color.toUpperCase() || !/^#[0-9a-f]{6}$/i.test(next)) return;
    const palette = motif.palette.slice();
    palette[index] = next.toUpperCase();
    commit({ ...motif, palette });
  }
  return <section>
    <div className="motif-heading"><h2>{yarns ? 'Yarns' : 'Palette'}</h2>
      {!yarns && <button className="motif-link" disabled={motif.palette.length >= CODES.length} onClick={() => {
        const suggested = ['#E37538', '#477D94', '#547557', '#E2B64B', '#85507C'];
        const palette = [...motif.palette, suggested.find(c => !motif.palette.includes(c)) ?? '#808080'];
        commit({ ...motif, palette });
        choose(CODES[palette.length - 1]);
      }}>+ Add color</button>}</div>
    <div className="motif-swatches">
      {motif.palette.map((item, i) => <button key={i} title={item} aria-label={`Color ${CODES[i]} ${item}`}
        aria-pressed={index === i} onClick={() => choose(CODES[i])}>
        <i style={{ background: item }} /><strong>{yarns ? ['CC','MC'][i] : CODES[i]}</strong><span>{(counts.get(CODES[i]) || 0).toLocaleString('en-US')}</span>
      </button>)}
    </div>
    {!yarns && <div className="motif-color">
      <input type="color" aria-label="Edit palette color" value={color} onChange={e => recolor(e.target.value)} />
      <input aria-label="Hex color" value={hex ?? color} onChange={e => setHex(e.target.value)} onBlur={e => recolor(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <span>{(counts.get(CLEAR) || 0).toLocaleString('en-US')} transparent</span>
    </div>}
  </section>;
}

const previewKey = 'colorwork-studio:motif-preview-background';
const defaultPreview = '#00FFFF';
function readPreview() {
  try {
    const saved = JSON.parse(localStorage.getItem(previewKey) || 'null');
    if (typeof saved?.enabled === 'boolean' && /^#[0-9a-f]{6}$/i.test(saved.color))
      return { enabled: saved.enabled as boolean, color: saved.color as string };
  } catch { /* Preview settings are optional. */ }
  return { enabled: true, color: defaultPreview };
}

function PreviewColor({ enabled, color, update }: { enabled: boolean; color: string; update: (enabled: boolean, color: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <div className="motif-preview-color" title="Only changes how transparent cells appear in the editor">
    <label className="motif-check"><input type="checkbox" checked={enabled}
      onChange={e => update(e.target.checked, color)} />Preview background</label>
    <input type="color" aria-label="Preview background color" value={color} onChange={e => update(true, e.target.value.toUpperCase())} />
    <input aria-label="Preview background hex" value={draft ?? color} maxLength={7}
      onChange={e => setDraft(e.target.value)} onBlur={e => {
        const hex = e.target.value.trim().replace(/^#/, '');
        if (draft !== null && /^[a-f0-9]{6}$/i.test(hex)) update(true, '#' + hex.toUpperCase());
        setDraft(null);
      }} onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { e.preventDefault(); setDraft(null); }
      }} />
  </div>;
}

type HistoryEntry = { motif: Motif; canvasLoss?: number };

export function Editor({ motif, save, active, status, failed, backup, showBackup, placement = false, yarns = false }: {
  yarns?: boolean; showBackup?: () => void;
  motif: Motif; save: (m: Motif, canvasLoss?: number) => void; active: boolean; status?: string; failed?: boolean; backup?: ReturnType<typeof useMotifFolder>; placement?: boolean;
}) {
  const [tool, setTool] = useState<Tool>('pencil');
  const [code, setCode] = useState(() => motif.palette.length > 1 && motif.rows[0][0] === '0' ? '1' : '0');
  const [guides, setGuides] = useState(true);
  const [preview, setPreview] = useState(readPreview);
  useEffect(() => { if (active) setPreview(readPreview()); }, [active]);
  const [knit, setKnit] = useState(false);
  const [fabric, setFabric] = useState(false);
  const [direction, setDirection] = useState<FabricDirection>('top-down');
  const [selection, select] = useState<Area | null>(null);
  const [clipboard, setClipboard] = useState<string[] | null>(null);
  const [past, setPast] = useState<HistoryEntry[]>([]);
  const [future, setFuture] = useState<HistoryEntry[]>([]);
  const [copyName, setCopyName] = useState<string | null>(null);
  const [sizing, setSizing] = useState(false);
  const trim = useMemo(() => placement ? null : transparentEdges(motif.rows), [placement, motif.rows]);
  const [name, setName] = useState<string | null>(null);
  const [draftGauge, setDraftGauge] = useState<Gauge | null>(null);
  const gauge = draftGauge && validGauge(draftGauge) ? draftGauge : motif.gauge;
  const activeCode = motif.palette[CODES.indexOf(code)] ? code : '0';
  function commit(m: Motif, canvasLoss?: number) {
    setPast([...past.slice(-49), { motif, canvasLoss }]);
    setFuture([]);
    save(m, canvasLoss);
  }
  function applySize(next: Motif, removed: number) {
    select(null);
    if (clipboard && (clipboard.length > next.height || clipboard[0].length > next.width)) setClipboard(null);
    commit(next, removed);
    setSizing(false);
  }
  function change(rows: string[]) {
    if (rows.some((row, i) => row !== motif.rows[i])) commit({ ...motif, rows });
  }
  function history(redo: boolean) {
    const next = (redo ? future : past).at(-1);
    if (!next) return;
    const entry = { motif, canvasLoss: next.canvasLoss };
    setPast(redo ? [...past, entry] : past.slice(0, -1));
    setFuture(redo ? future.slice(0, -1) : [...future, entry]);
    select(null);
    setClipboard(null);
    setDraftGauge(null);
    // Undo restores the old pixels. Only redo can discard them again.
    save(next.motif, !redo && next.canvasLoss !== undefined ? 0 : next.canvasLoss);
  }
  function copy() {
    if (selection) setClipboard(copyArea(motif.rows, selection));
  }
  function paste() {
    if (!clipboard) return;
    const target = clampArea(motif, { x: selection?.x ?? 0, y: selection?.y ?? 0, width: clipboard[0].length, height: clipboard.length });
    change(place(motif.rows, clipboard, target));
    setTool('select');
    select(target);
  }
  function move(dx: number, dy: number) {
    if (!selection) return;
    const target = clampArea(motif, { ...selection, x: selection.x + dx, y: selection.y + dy });
    change(place(motif.rows, copyArea(motif.rows, selection), target, selection));
    select(target);
  }
  function clearSelection() {
    if (selection) change(place(motif.rows, [], selection, selection));
  }
  useEffect(() => {
    if (!active) return;
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea, [contenteditable]')) return;
      if (!placement && document.querySelector('dialog[open]')) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') history(e.shiftKey);
        else if (e.code === 'KeyY') history(true);
        else if (e.code === 'KeyC' && selection) copy();
        else if (e.code === 'KeyV' && clipboard) paste();
        else return;
      } else if (e.key === 'Escape') select(null);
      else if (!selection) return;
      else if (e.key === 'Delete' || e.key === 'Backspace') clearSelection();
      else if (e.key === 'ArrowLeft') move(-1, 0);
      else if (e.key === 'ArrowRight') move(1, 0);
      else if (e.key === 'ArrowUp') move(0, -1);
      else if (e.key === 'ArrowDown') move(0, 1);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  function finishGauge() {
    if (draftGauge && validGauge(draftGauge) && (gauge.stitches !== motif.gauge.stitches || gauge.rows !== motif.gauge.rows))
      commit({ ...motif, gauge });
    setDraftGauge(null);
  }
  const dimensions = `${(motif.width * 10 / gauge.stitches).toFixed(1)} × ${(motif.height * 10 / gauge.rows).toFixed(1)} cm`;
  return <div className="motif-layout">
    <main className="motif-desk">
      <div className="motif-toolbar">
        <div className="segmented">
          <button className={!knit ? 'active' : ''} onClick={() => setKnit(false)}>Square</button>
          <button className={knit ? 'active' : ''} onClick={() => setKnit(true)}>Knit preview</button>
        </div>
        <label className="motif-check"><input type="checkbox" checked={guides} onChange={e => setGuides(e.target.checked)} />Grid</label>
        <PreviewColor {...preview} update={(enabled, color) => {
          const next = { enabled, color };
          setPreview(next);
          try { localStorage.setItem(previewKey, JSON.stringify(next)); } catch { /* Keep the session setting. */ }
        }} />
        <div className="motif-actions">
          <button disabled={!past.length} onClick={() => history(false)} title="Ctrl+Z">Undo</button>
          <button disabled={!future.length} onClick={() => history(true)} title="Ctrl+Shift+Z">Redo</button>
        </div>
      </div>
      <MotifCanvas key={`${motif.width}x${motif.height}`} grid={motif} code={activeCode} {...{ tool, selection, select, change, guides }}
        preview={fabric ? grid => <FabricPreview grid={grid} gauge={gauge} direction={direction}
          setDirection={setDirection} background={preview.enabled ? preview.color : undefined} /> : undefined}
        actions={!placement && <div className="motif-actions">
          <button className="fabric-toggle" aria-pressed={fabric} onClick={() => setFabric(!fabric)}>
            <svg width="19" height="18" viewBox="0 0 19 18" aria-hidden="true">
              <path d="M2 2 L5 8 8 2 M11 2 L14 8 17 2 M2 10 L5 16 8 10 M11 10 L14 16 17 10"
                fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Fabric preview
          </button>
          <button onClick={() => setSizing(true)}>Canvas size…</button>
          <button disabled={!trim} onClick={() => {
            const result = trim && resizeCanvas(motif, trim);
            if (result && !result.removed) applySize(result.motif, 0);
          }}>Trim transparent edges</button>
        </div>}
        background={preview.enabled ? preview.color : undefined}
        ratio={knit ? gauge.stitches / gauge.rows : 1} />
    </main>
    <aside className="motif-side">
      {!placement && <section>
        <label>Motif name<input value={name ?? motif.name} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setName(null); }}
          onBlur={() => { if (name?.trim() && name.trim() !== motif.name) commit({ ...motif, name: name.trim() }); setName(null); }} /></label>
        <div className="motif-heading"><span className={failed ? 'error-text' : 'motif-status'} role="status">{status || 'Saved in browser'}</span>
          <button className="motif-link" onClick={() => setCopyName(motif.name + ' copy')}>Save a copy</button></div>
        {backup && (failed || backup.blocked || !backup.permission) && <button className="motif-link" onClick={showBackup}>
          {failed ? 'Download a safety backup…' : backup.blocked ? 'Review backup issue…'
            : backup.folder ? 'Reconnect backup folder…' : 'Back up motif library…'}
        </button>}
      </section>}
      <section><h2>Tools</h2>
        <div className="motif-tools">{(Object.keys(tools) as Tool[]).map(key =>
          <button key={key} aria-pressed={key === tool} onClick={() => { setTool(key); if (key !== 'select') select(null); }}>{tools[key]}</button>)}</div>
        <p>{hints[tool]}</p>
        {tool === 'select' && <>
          <div className="motif-actions">
            <button disabled={!selection} onClick={copy}>Copy</button>
            <button disabled={!clipboard} onClick={paste}>Paste</button>
            <button disabled={!selection} onClick={clearSelection}>Clear</button>
            <button disabled={!selection} onClick={() => select(null)}>Deselect</button>
          </div>
          {clipboard && <p>Copied {clipboard[0].length} × {clipboard.length}. Click a destination cell, then paste.</p>}
        </>}
      </section>
      <section>
        <h2>{selection ? `Selection · ${selection.width} × ${selection.height}` : 'Entire motif'}</h2>
        <div className="motif-tools">
          <button onClick={() => change(flipPixels(motif.rows, 'horizontal', selection))}>Flip horizontal</button>
          <button onClick={() => change(flipPixels(motif.rows, 'vertical', selection))}>Flip vertical</button>
        </div>
      </section>
      <Palette key={activeCode} motif={motif} commit={commit} code={activeCode} yarns={yarns} choose={c => {
        setCode(c); if (tool !== 'fill') setTool('pencil'); select(null);
      }} />
      {!placement && <section>
        <div className="motif-heading"><h2>Gauge</h2><strong>{dimensions}</strong></div>
        <div onBlur={finishGauge} onKeyDown={e => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.target.blur(); }}>
          <GaugeFields value={draftGauge ?? motif.gauge} onChange={setDraftGauge} />
        </div>
        <p>Created at {motif.sourceGauge.stitches} × {motif.sourceGauge.rows} per 10 cm</p>
      </section>}
      {backup && <FolderSection {...backup} />}
    </aside>
    {active && sizing && <CanvasSize motif={motif} apply={applySize} close={() => setSizing(false)} />}
    {copyName !== null && <Dialog title="Save a copy" close={() => setCopyName(null)}>
      <form onSubmit={e => { e.preventDefault(); save({ ...motif, id: crypto.randomUUID(), name: copyName.trim() }); }}>
        <label>Copy name<input value={copyName} onChange={e => setCopyName(e.target.value)} /></label>
        <footer><button className="primary-button" disabled={!copyName.trim()}>Save copy</button></footer>
      </form>
    </Dialog>}
  </div>;
}

export default function MotifEditor({ active, library }: { active: boolean; library: ReturnType<typeof useMotifs> }) {
  const { current, items, save, loading, backup } = library;
  const [dialog, setDialog] = useState<'open' | 'backup' | 'create' | File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!active) setDialog(null); }, [active]);
  function accept(m: Motif) {
    const exists = items.some(item => item.id === m.id);
    save(exists ? { ...m, id: crypto.randomUUID(), name: m.name + ' copy' } : m, !exists);
    setDialog(null);
  }
  function download() {
    if (current) downloadBlob(new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' }), fileSafeName(current.name) + '.motif.json');
  }
  return <div className="motifs">
    <StudioHeader motifs>
      <div className="header-actions">
        <button className="header-link" disabled={loading} onClick={() => setDialog('open')}>Saved motifs</button>
        <button className="header-link" disabled={!current} onClick={download}>Download JSON</button>
        <SendToKnit make={current && (() => fromMotif(current))} />
        <button className="secondary-button" disabled={loading} onClick={() => setDialog('create')}>New motif</button>
        <button className="primary-button" disabled={loading} onClick={() => input.current?.click()}>Import JSON / PNG</button>
      </div>
      <input ref={input} type="file" accept=".json,.png,application/json,image/png" hidden onChange={e => {
        const file = e.target.files?.[0];
        if (file) setDialog(file);
        e.target.value = '';
      }} />
    </StudioHeader>
    {loading ? <p>Loading motifs…</p> : current ? <Editor key={current.id} motif={current} active={active} backup={backup}
      save={(m, removed) => save(m, false, removed)}
      showBackup={() => setDialog('backup')} status={library.status} failed={!!library.warning} /> :
      <main className="motif-start">
        <div className="motif-star" aria-hidden="true" />
        <h1>Start a motif</h1>
        <p>Open a motif JSON or pixel PNG, or draw on a blank grid.</p>
        <div className="motif-actions">
          <button className="primary-button" onClick={() => input.current?.click()}>Import a file</button>
          <button className="secondary-button" onClick={() => setDialog('create')}>Blank grid</button>
        </div>
        {!!library.recovery.length && <button className="motif-link" onClick={() => setDialog('open')}>Saved motifs &amp; recovery</button>}
        {library.warning && <p role="alert">{library.warning}</p>}
      </main>}
    {dialog === 'open' || dialog === 'backup' ? <MotifLibrary library={library} backup={dialog === 'backup'} close={() => setDialog(null)}>
      <FolderSection {...backup} />
    </MotifLibrary> : dialog && <MotifImport file={dialog === 'create' ? null : dialog} close={() => setDialog(null)} accept={accept} />}
  </div>;
}
