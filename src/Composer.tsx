import { useEffect, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { MotifPixels } from './MotifCanvas';
import { FolderSection } from './MotifEditor';
import { Dialog, MotifImport } from './MotifImport';
import type { Motif } from './motif';
import { useDocumentFolder, useDocuments, type useMotifs } from './motifStorage';
import { downloadBlob, fileSafeName } from './storage';
import {
  currentDesign, duplicateDesign, layerBounds, layerHeight, layerWarning, measures, newLayer,
  newScarf, readScarf, transformLayer, updateDesign, type Design, type Layer,
} from './scarf';
import { ScarfBoard, type BoardHandle } from './ScarfBoard';
import { EditCopy, LayerSettings, ResizePreview, Settings } from './ScarfControls';
import { saveScarfPdf } from './scarfPdf';

type Modal = 'projects' | 'settings' | 'new' | 'duplicate' | 'edit' | 'resize' | File;
type Props = { active: boolean; library: ReturnType<typeof useMotifs> };
type Snapshot = { design: Design; name: string };

export default function Composer({ active, library }: Props) {
  const docs = useDocuments('colorwork-studio:scarves:v1', 'colorwork-studio-current-scarf', readScarf);
  const [empty] = useState(() => newScarf());
  const backup = useDocumentFolder(docs.current, 'scarf');
  const project = docs.current ?? empty;
  const design = currentDesign(project);
  const [selected, select] = useState<string | null>(null);
  const layer = design.layers.find(l => l.id === selected);
  const [modal, setModal] = useState<Modal | null>(null);
  const [draftName, setDraftName] = useState('');
  const [query, search] = useState('');
  const [dragged, setDragged] = useState<Motif | null>(null);
  const [resized, setResized] = useState<Layer | null>(null);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const snapshot = { design, name: project.name };
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [fresh, setFresh] = useState(() => newScarf());
  const board = useRef<BoardHandle>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const scarfRef = useRef<HTMLInputElement>(null);
  const { cm, delta } = measures(design);
  const outside = design.layers.find(l => l.visible && layerBounds(design, l).outside);
  const filtered = library.items.filter(m => m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const position = design.layers.findIndex(l => l.id === selected);

  function close() { setModal(null); }
  function reset() {
    close(); setPast([]); setFuture([]); select(null); setError('');
  }
  function commit(d: Design, name = project.name) {
    setPast([...past.slice(-49), snapshot]);
    setFuture([]);
    docs.save(updateDesign({ ...project, name }, d));
    setError('');
  }
  function undo(redo: boolean) {
    const next = (redo ? future : past).at(-1);
    if (!next) return;
    setPast(redo ? [...past, snapshot] : past.slice(0, -1));
    setFuture(redo ? future.slice(0, -1) : [...future, snapshot]);
    docs.save(updateDesign({ ...project, name: next.name }, next.design));
    if (!next.design.layers.some(l => l.id === selected)) select(null);
  }
  function focus(l: Layer) {
    select(l.id);
    board.current?.jump(l.bottom + layerHeight(l) / 2);
  }
  function update(next: Layer) {
    commit({ ...design, layers: design.layers.map(l => l.id === next.id ? next : l) });
  }
  function changeSettings(next: Layer) {
    update(next);
    if (layer && next.bottom !== layer.bottom) focus(next);
  }
  function add(l: Layer, reveal = true) {
    commit({ ...design, layers: [...design.layers, l] });
    if (reveal) focus(l); else select(l.id);
  }
  function addFromLibrary(m: Motif) {
    const center = board.current?.center() ?? 1;
    const bottom = Math.max(0, Math.min(design.height - m.height, Math.round(center - m.height / 2)));
    add(newLayer(m, Math.floor((design.width - m.width) / 2), bottom));
  }
  function duplicate() {
    if (!layer) return;
    const height = layerHeight(layer);
    const above = layer.bottom + height + 4;
    const bottom = above + height <= design.height ? above : Math.max(0, layer.bottom - height - 4);
    add({ ...layer, id: crypto.randomUUID(), bottom });
  }
  function remove() {
    if (!layer) return;
    commit({ ...design, layers: design.layers.filter(l => l.id !== layer.id) });
    select(null);
  }
  function reorder(by: number) {
    if (!layer || !design.layers[position + by]) return;
    const layers = design.layers.slice();
    layers.splice(position, 1);
    layers.splice(position + by, 0, layer);
    commit({ ...design, layers });
  }
  function resize(next: Layer) { setResized(next); setModal('resize'); }
  useEffect(() => {
    if (!active) { setModal(null); return; }
    function key(e: KeyboardEvent) {
      if (modal || document.querySelector('dialog[open]') ||
          (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]'))) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') undo(e.shiftKey);
        else if (e.code === 'KeyY') undo(true);
        else return;
      } else if (e.key === 'Escape') select(null);
      else if (!layer) return;
      else if (e.key === 'Delete') remove();
      else if (e.key.startsWith('Arrow')) {
        const x = layer.x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
        const bottom = layer.bottom + Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
        if (x > -layer.width && x < design.width && bottom > -layerHeight(layer) && bottom < design.height)
          update({ ...layer, x, bottom });
      } else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  async function restore(file: File) {
    try {
      const restored = readScarf(JSON.parse(await file.text()));
      const exists = docs.items.some(item => item.id === restored.id);
      docs.save(exists ? { ...restored, id: crypto.randomUUID(), name: restored.name + ' copy' } : restored, !exists);
      reset();
    } catch { close(); setError('This file is not a valid scarf backup. The current design is unchanged.'); }
  }
  async function pdf() {
    setError('');
    setExporting(true);
    try { await saveScarfPdf(project); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'PDF export failed.'); }
    finally { setExporting(false); }
  }
  const settings = modal === 'new' ? fresh : project;
  if (docs.loading) return <p>Opening scarves…</p>;
  return <div className="motifs composer">
    <StudioHeader composer>
      <div className="header-actions">
        <button className="header-link" onClick={() => setModal('projects')}>Scarves</button>
        <button className="header-link" onClick={() => downloadBlob(new Blob([JSON.stringify(project)], { type: 'application/json' }), fileSafeName(project.name) + '.scarf.json')}>Download JSON</button>
        <button className="primary-button" onClick={() => void pdf()} disabled={exporting || !!outside}>{exporting ? 'Exporting…' : 'Save as PDF'}</button>
      </div>
      <input ref={importRef} type="file" hidden accept=".json,.png" onChange={e => {
        if (e.target.files?.[0]) setModal(e.target.files[0]);
        e.target.value = '';
      }} />
      <input ref={scarfRef} type="file" hidden accept=".json" onChange={e => {
        if (e.target.files?.[0]) void restore(e.target.files[0]);
        e.target.value = '';
      }} />
    </StudioHeader>
    <div className="sc-summary">
      <button className="sc-title" onClick={() => setModal('settings')} title="Edit scarf settings">
        <strong>{project.name}</strong><span>Settings</span>
      </button>
      <select aria-label="Active design" value={design.id} onChange={e => {
        docs.save({ ...project, activeId: e.target.value }); reset();
      }}>{project.designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      <button className="secondary-button" onClick={() => {
        setDraftName(`Design ${project.designs.length < 26 ? String.fromCharCode(65 + project.designs.length) : project.designs.length + 1}`);
        setModal('duplicate');
      }}>Duplicate design</button>
      <div className="sc-dimensions">
        <strong>{design.width} sts × {design.height} rows · {cm}</strong>
        <span>{design.minCm}–{design.maxCm} cm · {delta === 0 ? 'Within target' : `${Math.abs(delta)} rows ${delta > 0 ? 'over' : 'short'}`}</span>
      </div>
      <div className="sc-group">
        <button disabled={!past.length} onClick={() => undo(false)}>Undo</button>
        <button disabled={!future.length} onClick={() => undo(true)}>Redo</button>
      </div>
    </div>
    {(error || outside || docs.failed) && <div className="sc-warning" role="alert">
      {error || (outside ? `${outside.source.name} — ${layerWarning(design, outside)}. Fix or hide this layer to export.` : docs.status)}
      {outside && <button onClick={() => focus(outside)}>Find layer</button>}
      {error && <button onClick={() => setError('')}>Dismiss</button>}
    </div>}
    <div className="sc-layout">
      <aside className="sc-library">
        <div className="sc-library-head">
          <div className="motif-heading"><h2>Motif library</h2><button className="motif-link" onClick={() => importRef.current?.click()}>Import</button></div>
          <input type="search" aria-label="Search motifs" placeholder="Search motifs" value={query} onChange={e => search(e.target.value)} />
          <p>Click to add or drag onto the chart.</p>
        </div>
        <div className="sc-list">{filtered.map(m =>
          <button key={m.id} className="sc-item" draggable aria-label={`Add ${m.name}`} onDragStart={e => {
            e.dataTransfer.setData('text/plain', m.id); e.dataTransfer.effectAllowed = 'copy'; setDragged(m);
          }} onDragEnd={() => setDragged(null)} onClick={() => addFromLibrary(m)}>
            <MotifPixels grid={m} />
            <span><strong>{m.name}</strong><small>{m.width} × {m.height}</small></span><span>+</span>
          </button>)}
          {!filtered.length && <p>{query ? 'No matching motifs.' : 'Import a JSON or PNG, or draw a new motif in Motif editor.'}</p>}
        </div>
        <div className="sc-save"><span role="status">{docs.status || (docs.current ? 'Saved in browser' : 'Auto-saves on first change')}</span>
          <FolderSection {...backup} /></div>
      </aside>
      <ScarfBoard key={design.id} ref={board} {...{ design, selected, select, update, resize, dragged }}
        drop={(m, x, y) => { add(newLayer(m, x, y), false); setDragged(null); }} />
      <aside className="sc-inspector">
        <div className="motif-heading"><h2>Layers · {design.layers.length}</h2>
          <span className="sc-color" style={{ background: design.background }} title="Scarf background" /></div>
        <div className="sc-layers">
          {!design.layers.length && <p>Add a motif to start. Top layers cover the ones below.</p>}
          {design.layers.slice().reverse().map(l => <div className={`sc-row${l.id === selected ? ' selected' : ''}`} key={l.id}>
            <button className="sc-item" aria-pressed={l.id === selected} onClick={() => focus(l)}>
              <MotifPixels grid={transformLayer(l)} /><span><strong>{l.source.name}{l.edited ? ' · edited' : ''}</strong>
                <small>{l.bottom + 1}–{l.bottom + layerHeight(l)} {l.visible && layerBounds(design, l).outside && '· Outside'}</small></span>
            </button>
            <button className="motif-link" onClick={() => update({ ...l, visible: !l.visible })}>{l.visible ? 'Hide' : 'Show'}</button>
          </div>)}
        </div>
        {layer && <>
          <div className="sc-layer-actions">
            <button title="Bring forward" aria-label="Bring forward" disabled={position === design.layers.length - 1} onClick={() => reorder(1)}>↑</button>
            <button title="Send backward" aria-label="Send backward" disabled={position === 0} onClick={() => reorder(-1)}>↓</button>
            <button onClick={duplicate}>Duplicate</button><button onClick={remove}>Delete</button>
          </div>
          <LayerSettings layer={layer} key={layer.id} design={design} latest={library.items.find(m => m.id === layer.source.id)}
            update={changeSettings} resize={resize} edit={() => setModal('edit')} />
        </>}
      </aside>
    </div>
    {modal === 'projects' && <Dialog title="Scarves" close={close}>
      <div className="motif-list">
        {!docs.items.length && <p>Make a change to save the first scarf.</p>}
        {docs.items.map(item => <button key={item.id} onClick={() => { docs.open(item); reset(); }}>
          <span><strong>{item.name}</strong><small>{item.designs.length} designs · {new Date(item.updatedAt).toLocaleString()}</small></span>
        </button>)}
      </div>
      <footer><button className="secondary-button" onClick={() => scarfRef.current?.click()}>Open scarf JSON</button>
        <button className="primary-button" onClick={() => { setFresh(newScarf()); setModal('new'); }}>New scarf</button></footer>
    </Dialog>}
    {(modal === 'settings' || modal === 'new') && <Settings title={modal === 'new' ? 'New scarf' : 'Scarf settings'}
      project={settings} design={currentDesign(settings)} close={close} apply={(name, d) => {
        if (modal === 'new') { docs.save(updateDesign({ ...settings, name }, d)); reset(); }
        else { commit(d, name); close(); }
      }} />}
    {modal === 'duplicate' && <Dialog title="Duplicate design" close={close}>
      <form onSubmit={e => { e.preventDefault(); docs.save(duplicateDesign(project, draftName.trim())); reset(); }}>
        <label>Design name<input value={draftName} onChange={e => setDraftName(e.target.value)} /></label>
        <footer><button className="primary-button" disabled={!draftName.trim()}>Create copy</button></footer>
      </form>
    </Dialog>}
    {modal instanceof File && <MotifImport file={modal} close={close} accept={m => {
      const copy = library.items.some(item => item.id === m.id) ? { ...m, id: crypto.randomUUID(), name: m.name + ' copy' } : m;
      library.save(copy, true); search(''); close(); addFromLibrary(copy);
    }} />}
    {modal === 'edit' && layer && <EditCopy {...{ layer, design, close }} apply={l => { update(l); close(); }} />}
    {modal === 'resize' && layer && resized && <ResizePreview original={layer} next={resized} close={close}
      apply={() => { update(resized); close(); }} />}
  </div>;
}
