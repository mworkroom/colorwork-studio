import { useEffect, useMemo, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { MotifPixels } from './MotifCanvas';
import { FolderSection } from './MotifEditor';
import { Dialog, MotifImport } from './MotifImport';
import type { Motif } from './motif';
import { useDocumentFolder, useDocuments, type useMotifs } from './motifStorage';
import { downloadBlob, fileSafeName } from './storage';
import {
  currentDesign, duplicateDesign, layerBounds, layerHeight, layerWarning, matchMonochrome, measures, newLayer,
  newProject, panelCanvas, positionInPanel, readScarf, transformLayer, updateDesign, type Design, type Layer,
} from './scarf';
import { panelNames, panelSize, sectionKeys, type Panel } from './workspace';
import { ScarfBoard, type BoardHandle } from './ScarfBoard';
import { EditCopy, LayerSettings, ResizePreview, Settings } from './ScarfControls';
import { saveScarfPdf } from './scarfPdf';
import { doubleChart, inferYarns, knittingRange } from './doubleKnitting';
import { BackEditor, BackOptions, ChartKey, type Side } from './DoubleControls';

type Modal = 'projects' | 'settings' | 'new' | 'duplicate' | 'edit' | 'back' | 'resize' | File;
type Props = { active: boolean; library: ReturnType<typeof useMotifs> };
type Snapshot = { design: Design; name: string };

export default function Composer({ active, library }: Props) {
  const docs = useDocuments('colorwork-studio:scarves:v1', 'colorwork-studio-current-scarf', readScarf);
  const [empty] = useState(() => newProject('scarf'));
  const backup = useDocumentFolder(docs.current, 'scarf');
  const project = docs.current ?? empty;
  const design = currentDesign(project);
  const [selected, setSelected] = useState<string | null>(null);
  const [area, setArea] = useState<Panel>('left');
  const layer = design.layers.find(l => l.id === selected);
  const [view, setView] = useState<Side>('front');
  const panel = design.layout ? layer?.section ?? (area === 'canvas' ? 'left' : area) : 'canvas';
  const canvas = panelCanvas(design, panel);
  function select(key: Panel, id: string | null) { setArea(key); setSelected(id); }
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
  const [fresh, setFresh] = useState(() => newProject('scarf'));
  const board = useRef<BoardHandle>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const scarfRef = useRef<HTMLInputElement>(null);
  const { cm, delta } = measures(design);
  const outside = design.layers.find(l => l.visible && layerBounds(panelSize(design, l.section ?? 'canvas'), l).outside);
  const result = useMemo(() => {
    if (!design.doubleKnit || outside) return {};
    try { return { proof: doubleChart(design) }; }
    catch (e) { return { warning: (e as Error).message }; }
  }, [design, outside]);
  const { proof, warning } = result;
  const yarns = useMemo(() => proof?.yarns ?? (design.doubleKnit ? design.yarns ?? inferYarns(design) : undefined), [proof, design]);
  const side = proof ? view : 'front';
  const combined = side === 'combined';
  const displayed = combined ? { ...design, layout: undefined, layers: [] }
    : side === 'back' ? proof!.backDesign : design;
  const range = layer && knittingRange(design, layer);
  const filtered = library.items.filter(m => m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const position = canvas.layers.findIndex(l => l.id === selected);

  function create() { setFresh(newProject('scarf')); setModal('new'); }
  function close() { setModal(null); }
  function reset() {
    close(); setPast([]); setFuture([]); select('left', null); setError(''); setView('front');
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
    const restored = next.design.layers.find(l => l.id === selected);
    select(restored?.section ?? panel, restored?.id ?? null);
  }
  function focus(l: Layer) {
    const key = l.section ?? 'canvas';
    select(key, l.id);
    if (combined) {
      const { first, last } = knittingRange(design, l);
      board.current?.jump((first + last) / 2, 'canvas');
    } else {
      const shown = side === 'back' ? displayed.layers.find(item => item.id === l.id) ?? l : l;
      board.current?.jump(shown.bottom + layerHeight(shown) / 2, key, shown.x + shown.width / 2);
    }
  }
  function update(next: Layer) {
    commit({ ...design, layers: design.layers.map(l => l.id === next.id ? next : l) });
  }
  function changeSettings(next: Layer) {
    update(next);
    if (layer && (next.bottom !== layer.bottom || next.x !== layer.x)) focus(next);
  }
  function add(l: Layer, reveal = true) {
    commit({ ...design, layers: [...design.layers, l] });
    if (reveal) focus(l); else select(l.section ?? 'canvas', l.id);
  }
  function centered(l: Layer, key: Panel) {
    const center = board.current?.center(key);
    const size = panelSize(design, key);
    return positionInPanel(design, l, key, (center?.x ?? size.width / 2) - l.width / 2,
      (center?.bottom ?? size.height / 2) - layerHeight(l) / 2);
  }
  function placement(m: Motif) {
    return matchMonochrome(newLayer(m, 0, 0), design.background, yarns);
  }
  function addFromLibrary(m: Motif) {
    add(centered(placement(m), panel));
  }
  function duplicate() {
    if (!layer) return;
    const height = layerHeight(layer);
    const above = layer.bottom + height + 4;
    const bottom = above + height <= canvas.height ? above : Math.max(0, layer.bottom - height - 4);
    const beside = layer.x + layer.width + 4;
    const x = beside + layer.width <= canvas.width ? beside : Math.max(0, layer.x - layer.width - 4);
    add({ ...layer, id: crypto.randomUUID(), ...(panel === 'neck' ? { x } : { bottom }) });
  }
  function remove() {
    if (!layer) return;
    commit({ ...design, layers: design.layers.filter(l => l.id !== layer.id) });
    select(panel, null);
  }
  function reorder(by: number) {
    const adjacent = canvas.layers[position + by];
    if (!layer || !adjacent) return;
    const layers = design.layers.slice();
    layers[layers.indexOf(layer)] = adjacent;
    layers[design.layers.indexOf(adjacent)] = layer;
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
      } else if (e.key === 'Escape') select(panel, null);
      else if (!layer || side !== 'front') return;
      else if (e.key === 'Delete') remove();
      else if (e.key.startsWith('Arrow')) {
        const x = layer.x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
        const bottom = layer.bottom + Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
        if (x > -layer.width && x < canvas.width && bottom > -layerHeight(layer) && bottom < canvas.height)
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
    } catch { close(); setError('This file is not a valid Composer backup. The current design is unchanged.'); }
  }
  async function pdf() {
    setError('');
    setExporting(true);
    try { await saveScarfPdf(project); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'PDF export failed.'); }
    finally { setExporting(false); }
  }
  const settings = modal === 'new' ? fresh : project;
  if (docs.loading) return <p>Opening projects…</p>;
  return <div className="motifs composer">
    <StudioHeader composer>
      <div className="header-actions">
        <button className="header-link" onClick={() => setModal('projects')}>Projects</button>
        <button className="header-link" onClick={create}>New project</button>
        <button className="header-link" onClick={() => downloadBlob(new Blob([JSON.stringify(project)], { type: 'application/json' }), fileSafeName(project.name) + '.scarf.json')}>Download JSON</button>
        <button className="primary-button" onClick={() => void pdf()} disabled={exporting || !!outside || !!warning}>{exporting ? 'Exporting…' : 'Save as PDF'}</button>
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
      <button className="sc-title" onClick={() => setModal('settings')} title="Edit project settings">
        <strong>{project.name}</strong><span>Settings</span>
      </button>
      <select aria-label="Active design" value={design.id} onChange={e => {
        docs.save({ ...project, activeId: e.target.value }); reset();
      }}>{project.designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      <button className="secondary-button" onClick={() => {
        setDraftName(`Design ${project.designs.length < 26 ? String.fromCharCode(65 + project.designs.length) : project.designs.length + 1}`);
        setModal('duplicate');
      }}>Duplicate design</button>
      <label className="motif-check"><input type="checkbox" checked={!!design.doubleKnit}
        onChange={e => { setView('front'); commit({ ...design, doubleKnit: e.target.checked }); }} />Double knitting</label>
      <div className="sc-dimensions">
        <strong>{design.width} sts × {design.height} rows · {cm}</strong>
        <span>{design.minCm}–{design.maxCm} cm · {delta === 0 ? 'Within target' : `${Math.abs(delta)} rows ${delta > 0 ? 'over' : 'short'}`}</span>
      </div>
      <div className="sc-group">
        <button disabled={!past.length} onClick={() => undo(false)}>Undo</button>
        <button disabled={!future.length} onClick={() => undo(true)}>Redo</button>
      </div>
    </div>
    {design.doubleKnit && <div className="dk-bar">
      <div className="sc-group" role="group" aria-label="Double knitting view">
        {(['front', 'back', 'combined'] as const).map((key, i) =>
          <button key={key} aria-pressed={side === key} disabled={!proof && i > 0}
            onClick={() => { setView(key); setDragged(null); }}>{['Side A', 'Side B', 'Combined chart'][i]}</button>)}
      </div>
      <span>{combined ? 'Knitting order · Select a layer to jump to its rows.'
        : side === 'back' ? 'Back view · Select a layer to change its back design.' : 'Front view · Position and edit motifs here.'}</span>
      <button className="motif-link" onClick={() => setModal('settings')}>Yarn settings</button>
    </div>}
    {(error || warning || outside || docs.failed) && <div className="sc-warning" role="alert">
      {error || warning || (outside ? `${panelNames[outside.section ?? 'canvas']} · ${outside.source.name} — ${layerWarning(panelSize(design, outside.section ?? 'canvas'), outside)}. Fix or hide this layer to export.` : docs.status)}
      {outside && <button onClick={() => focus(outside)}>Find layer</button>}
      {error && <button onClick={() => setError('')}>Dismiss</button>}
    </div>}
    <div className="sc-layout">
      <aside className="sc-library">
        {proof && side !== 'front' ? <ChartKey yarns={proof.yarns} counts={proof.counts} /> : <>
        <div className="sc-library-head">
          <div className="motif-heading"><h2>Motif library</h2><button className="motif-link" onClick={() => importRef.current?.click()}>Import</button></div>
          <input type="search" aria-label="Search motifs" placeholder="Search motifs" value={query} onChange={e => search(e.target.value)} />
          <p>Click to add to <strong>{panelNames[panel]}</strong> or drag onto the chart.</p>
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
        </>}
        <div className="sc-save"><span role="status">{docs.status || (docs.current ? 'Saved in browser' : 'Auto-saves on first change')}</span>
          <FolderSection {...backup} /></div>
      </aside>
      <ScarfBoard key={project.id + design.id} ref={board} design={displayed}
        panel={combined ? 'canvas' : panel} chart={combined ? proof?.chart : undefined} readOnly={side !== 'front'}
        startRow={combined && range ? (range.first + range.last) / 2 : undefined}
        {...{ selected, select, update, resize, dragged }}
        drop={(m, key, x, y) => { add(positionInPanel(design, placement(m), key, x, y), false); setDragged(null); }} />
      <aside className="sc-inspector">
        <div className="motif-heading"><h2>{panelNames[panel]} · Layers ({canvas.layers.length})</h2>
          <button className="sc-background" onClick={() => setModal('settings')} title={`Side A background · ${design.background}`}>
            <span className="sc-color" style={{ background: design.background }} />Background</button></div>
        {design.layout && <div className="sc-group sc-panel-tabs">{sectionKeys.map(key =>
          <button key={key} aria-pressed={panel === key} onClick={() => select(key, null)}>{panelNames[key]}</button>)}</div>}
        <div className="sc-layers" key={panel}>
          {!canvas.layers.length && <p>{side === 'front' ? 'Add a motif to start. Top layers cover the ones below.' : 'Add motifs on Side A.'}</p>}
          {canvas.layers.slice().reverse().map(l => <div className={`sc-row${l.id === selected ? ' selected' : ''}`} key={l.id}>
            <button className="sc-item" aria-pressed={l.id === selected} onClick={() => focus(l)}>
              <MotifPixels grid={transformLayer(l)} /><span><strong>{l.source.name}{l.edited ? ' · edited' : ''}</strong>
                <small>{l.bottom + 1}–{l.bottom + layerHeight(l)} {design.doubleKnit && `· ${l.backMode ?? 'Standard'}`} {l.visible && layerBounds(canvas, l).outside && '· Outside'}</small></span>
            </button>
            <button className="motif-link" onClick={() => update({ ...l, visible: !l.visible })}>{l.visible ? 'Hide' : 'Show'}</button>
          </div>)}
        </div>
        {design.doubleKnit && !layer && <p>Choose a layer to set its back design. Use Readable for lettering.</p>}
        {design.doubleKnit && layer && yarns && <BackOptions layer={layer} design={design} yarns={yarns} update={update} edit={() => setModal('back')} />}
        {side === 'front' && layer && <>
          <div className="sc-layer-actions">
            <button title="Bring forward" aria-label="Bring forward" disabled={position === canvas.layers.length - 1} onClick={() => reorder(1)}>↑</button>
            <button title="Send backward" aria-label="Send backward" disabled={position === 0} onClick={() => reorder(-1)}>↓</button>
            <button onClick={duplicate}>Duplicate</button><button onClick={remove}>Delete</button>
          </div>
          {design.layout && <label className="sc-move">Move to section
            <select value={panel} onChange={e => {
              const moved = centered(layer, e.target.value as Panel);
              update(moved);
              focus(moved);
            }}>{sectionKeys.map(key => <option key={key} value={key}>{panelNames[key]}</option>)}</select>
          </label>}
          <LayerSettings layer={layer} key={layer.id} design={canvas} yarns={yarns} latest={library.items.find(m => m.id === layer.source.id)}
            update={changeSettings} resize={resize} edit={() => setModal('edit')} />
        </>}
      </aside>
    </div>
    {modal === 'projects' && <Dialog title="Composer projects" close={close}>
      <div className="motif-list">
        {!docs.items.length && <p>Make a change to save the first project.</p>}
        {docs.items.map(item => <button key={item.id} onClick={() => { docs.open(item); reset(); }}>
          <span><strong>{item.name}</strong><small>{currentDesign(item).layout ? 'Scarf' : 'Free Canvas'} · {item.designs.length} designs · {new Date(item.updatedAt).toLocaleString()}</small></span>
        </button>)}
      </div>
      <footer><button className="secondary-button" onClick={() => scarfRef.current?.click()}>Open project JSON</button>
        <button className="primary-button" onClick={create}>New project</button></footer>
    </Dialog>}
    {(modal === 'settings' || modal === 'new') && <Settings creating={modal === 'new'}
      project={settings} design={currentDesign(settings)} close={close} apply={(name, d) => {
        if (!d.doubleKnit) setView('front');
        if (modal === 'new') { docs.save(updateDesign({ ...settings, name, version: d.layout ? 2 : 1 }, d)); reset(); }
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
    {modal === 'edit' && layer && <EditCopy {...{ layer, close }} design={canvas} apply={l => { update(l); close(); }} />}
    {modal === 'back' && layer && yarns && <BackEditor {...{ layer, canvas, yarns, close }} motifs={library.items} apply={l => { update(l); close(); }} />}
    {modal === 'resize' && layer && resized && <ResizePreview original={layer} next={resized} close={close}
      apply={() => { update(resized); close(); }} />}
  </div>;
}
