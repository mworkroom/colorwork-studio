import { useEffect, useMemo, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { SendToKnit } from './SendToKnit';
import { fromComposer, knitCount } from './knit';
import { SavedRow } from './SavedRow';
import { MotifPixels } from './MotifCanvas';
import { FolderSection } from './MotifEditor';
import { Dialog, MotifImport } from './MotifImport';
import type { Motif } from './motif';
import { useDocumentFolder, useDocuments, type useMotifs } from './motifStorage';
import { downloadBlob, fileSafeName } from './storage';
import {
  currentDesign, duplicateDesign, frontOutline, layerBounds, layerHeight, layerWarning, matchMonochrome, measures, newLayer,
  newProject, panelCanvas, positionInPanel, projectForComposer, readScarf, rebaseCustom, sectionBackground, transformLayer, turnPlacement, updateDesign, type Design, type Layer,
} from './scarf';
import { panelNames, panelSize, sectionKeys, type Panel, type Section } from './workspace';
import { ScarfBoard, type BoardHandle } from './ScarfBoard';
import { EditCopy, LayerSettings, ResizePreview, Settings, SectionColor, OutputSides } from './ScarfControls';
import { PdfSettings } from './PdfSettings';
import { DesignPreview } from './DesignPreview';
import { doubleChart, inferYarns, knittingRange } from './doubleKnitting';
import { BackEditor, BackOptions, ChartKey, type Side } from './DoubleControls';
import { RepeatControls } from './RepeatControls';
import { assignBand, editPlacement, fitRowGap, independentLayer, members, movePlacement } from './repeatEditing';
import { triangleSize } from './triangle';
import { StartControl } from './TriangleSettings';
import { EditList, EditTools, useArtworkEditor } from './ArtworkEditor';
import { ClipReview } from './ClipReview';

type Modal = 'projects' | 'settings' | 'new' | 'duplicate' | 'edit' | 'back' | 'resize' | 'output' | 'pdf' | 'preview' | 'clipping' | File;
type Props = { active: boolean; library: ReturnType<typeof useMotifs> };
type Snapshot = { design: Design; name: string };

export default function Composer({ active, library }: Props) {
  const docs = useDocuments('colorwork-studio:scarves:v1', 'colorwork-studio-current-scarf', readScarf);
  const [empty, setEmpty] = useState(() => newProject('scarf'));
  const backup = useDocumentFolder(docs.current, 'scarf');
  const project = useMemo(() => projectForComposer(docs.current ?? empty), [docs.current, empty]);
  const design = currentDesign(project);
  const triangle = useMemo(()=>design.triangle && triangleSize(design.triangle,design.gauge),[design.triangle,design.gauge]);
  const [bandId,chooseBand] = useState('');
  const targetBand = triangle?.bands.find(b=>b.id===bandId);
  const [selected, setSelected] = useState<string | null>(null);
  const [area, setArea] = useState<Panel>('left');
  const stored = design.layers.find(l => l.id === selected);
  const [single, expand] = useState(false);
  const [compactHeader, collapse] = useState(false);
  const [focused, setFocused] = useState(false);
  const [folded, fold] = useState(false);
  const [repeatGuides, showRepeatGuides] = useState(true);
  const [colorPanel, setColorPanel] = useState<Section | null>(null);
  const [view, setView] = useState<Side>('front');
  const panel = design.layout ? stored?.section ?? (area === 'canvas' ? 'left' : area) : 'canvas';
  const canvas = panelCanvas(design, panel, single);
  const layer = canvas.layers.find(l => l.id === selected);
  function select(key: Panel, id: string | null) {
    if (key === 'neck' && !single) { fold(false); setFocused(false); }
    setArea(key); setSelected(id);
  }
  function toggleFocus() {
    if (!focused && panel === 'neck' && !single) select('left', null);
    setFocused(!focused);
  }
  function toggleNeck() {
    if (!folded && panel === 'neck') select('left', null);
    fold(!folded);
  }
  const [modal, setModal] = useState<Modal | null>(null);
  const [draftName, setDraftName] = useState('');
  const [query, search] = useState('');
  const [dragged, setDragged] = useState<Motif | null>(null);
  const [resized, setResized] = useState<Layer | null>(null);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const snapshot = { design, name: project.name };
  const [error, setError] = useState('');
  const [fresh, setFresh] = useState(() => newProject('scarf'));
  const board = useRef<BoardHandle>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const scarfRef = useRef<HTMLInputElement>(null);
  const { cm, delta } = measures(design);
  const outside = triangle ? undefined : design.layers.find(l => l.visible && layerBounds(panelSize(design, l.section ?? 'canvas'), l).outside);
  const result = useMemo(() => {
    if (!design.doubleKnit || outside) return {};
    try { return { proof: doubleChart(design) }; }
    catch (e) { return { warning: (e as Error).message }; }
  }, [design, outside]);
  const { proof, warning } = result;
  const yarns = useMemo(() => proof?.yarns ?? (design.doubleKnit ? design.yarns ?? inferYarns(design) : undefined), [proof, design]);
  const outline = useMemo(() => frontOutline(design, panel), [design, panel]);
  const side = proof ? view : 'front';
  const combined = side === 'combined';
  const displayed = combined ? { ...design, layout: undefined, chartEdits:undefined, layers: [] }
    : side === 'back' ? proof!.backDesign : design;
  const range = stored && knittingRange(design, stored);
  const filtered = library.items.filter(m => m.name.toLowerCase().includes(query.trim().toLowerCase()));
  const position = canvas.layers.findIndex(l => l.id === selected);
  const editor = useArtworkEditor(design,selected,setSelected,commit,yarns);
  const editing = triangle && side==='front' && editor.mode!=='layout';

  function create() { setFresh(newProject('scarf')); setModal('new'); }
  function close() { setModal(null); setColorPanel(null); }
  function reset() {
    editor.choose('layout');
    chooseBand('');
    close(); expand(false); setFocused(false); setPast([]); setFuture([]); select('left', null); setError(''); setView('front');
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
      const { first, last } = knittingRange(design, toStored(l));
      board.current?.jump((first + last) / 2, 'canvas');
    } else {
      const shown = side === 'back' ? panelCanvas(displayed, key, single).layers.find(item => item.id === l.id) ?? l : l;
      board.current?.jump(shown.bottom + layerHeight(shown) / 2, key, shown.x + shown.width / 2);
    }
  }
  function toStored(l: Layer) {
    return fitRowGap(single && l.section === 'neck' ? turnPlacement(l, design.width, true) : l);
  }
  function withPanelLayers(layers: Layer[]) {
    const changes = new Map<string,Layer>();
    layers.forEach((item,i) => {
      if (item !== canvas.layers[i]) changes.set(item.id, toStored(item));
    });
    return { ...design, layers: design.layers.map(l => changes.get(l.id) ?? l) };
  }
  function withLayer(next: Layer, together = true) {
    if (next.repeat?.group) return withPanelLayers(editPlacement(canvas.layers, next, together));
    const original = design.layers.find(l => l.id === next.id);
    const moved = original && original.section !== next.section &&
      sectionBackground(design, original.section) !== sectionBackground(design, next.section);
    const replacement = toStored(moved ? rebaseCustom(next) : next);
    return { ...design, layers: design.layers.map(l => l.id === next.id ? replacement : l) };
  }
  function update(next: Layer, together = true) {
    try { commit(withLayer(next, together)); }
    catch (e) { setError((e as Error).message); }
  }
  function changeSettings(next: Layer) {
    update(next, false);
    if (layer && (next.bottom !== layer.bottom || next.x !== layer.x)) focus(next);
  }
  function add(l: Layer, reveal = true) {
    commit({ ...design, layers: [...design.layers, toStored(l)] });
    if (reveal) focus(l); else select(l.section ?? 'canvas', l.id);
  }
  function centered(l: Layer, key: Panel) {
    const center = board.current?.center(key);
    const size = panelSize(design, key, single);
    return positionInPanel(design, l, key, (center?.x ?? size.width / 2) - l.width / 2,
      (center?.bottom ?? size.height / 2) - layerHeight(l) / 2, single);
  }
  function placement(m: Motif, key: Panel) {
    const l = matchMonochrome(newLayer(m, 0, 0), design.background, yarns);
    return !single && key === 'neck' ? turnPlacement(l, design.width, true) : l;
  }
  function addFromLibrary(m: Motif) {
    const l = centered(placement(m, panel), panel);
    if (triangle) {
      l.x = design.triangle?.fixed==='right' ? design.width-l.width : 0;
      l.bottom = targetBand?.bottom ?? 0;
      l.bandId = targetBand?.id;
    }
    add(l);
  }
  function duplicate() {
    if (!layer) return;
    const height = layerHeight(layer);
    const above = layer.bottom + height + 4;
    const bottom = above + height <= canvas.height ? above : Math.max(0, layer.bottom - height - 4);
    const beside = layer.x + layer.width + 4;
    const x = beside + layer.width <= canvas.width ? beside : Math.max(0, layer.x - layer.width - 4);
    add({ ...independentLayer(layer), id: crypto.randomUUID(), ...(panel === 'neck' && !single ? { x } : { bottom }) });
  }
  function remove() {
    if (!layer) return;
    const rest = members(design.layers, stored!).filter(l => l.id !== layer.id);
    const layers = design.layers.filter(l => l.id !== layer.id);
    commit({ ...design, layers: rest.length === 1 ? layers.map(l => l === rest[0] ? independentLayer(l) : l) : layers });
    select(panel, null);
  }
  function reorder(by: number) {
    const adjacent = canvas.layers[position + by];
    if (!layer || !adjacent) return;
    const layers = design.layers.slice();
    const a = layers.findIndex(l => l.id === layer.id);
    const b = layers.findIndex(l => l.id === adjacent.id);
    [layers[a], layers[b]] = [layers[b], layers[a]];
    commit({ ...design, layers });
  }
  function resize(next: Layer) { setResized(fitRowGap(next)); setModal('resize'); }
  useEffect(() => {
    if (!active) { setModal(null); return; }
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]')) return;
      if (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat &&
          (modal === 'preview' || (!modal && !colorPanel && !document.querySelector('dialog[open]')))) {
        e.preventDefault();
        setModal(modal === 'preview' ? null : 'preview');
        return;
      }
      if (modal || colorPanel || document.querySelector('dialog[open]')) return;
      if (e.ctrlKey || e.metaKey) {
        if (e.code === 'KeyZ') undo(e.shiftKey);
        else if (e.code === 'KeyY') undo(true);
        else return;
      } else if (e.key === 'Escape') {
        if (editing) editor.choose('layout');
        else if (focused) setFocused(false);
        else select(panel, null);
      }
      else if (editing) {
        if (editor.mode!=='copy' || !e.key.startsWith('Arrow')) return;
        editor.nudge(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'),Number(e.key==='ArrowUp')-Number(e.key==='ArrowDown'));
      }
      else if (!layer || side !== 'front') return;
      else if (e.key === 'Delete') remove();
      else if (e.key.startsWith('Arrow')) {
        const moved = movePlacement(canvas, layer, Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
          Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown'));
        if (moved.x !== layer.x || moved.bottom !== layer.bottom) update(moved);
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
  const settings = modal === 'new' ? fresh : project;
  if (docs.loading) return <p>Opening projects…</p>;
  const compact = compactHeader || focused;
  const swaps = sectionKeys.filter(key => design.layout?.swapFaces?.[key]);
  return <div className={`motifs composer${triangle ? ' sc-triangle' : ''}${compact ? ' sc-compact' : ''}${focused ? ' sc-focus' : ''}`}>
    <StudioHeader composer>
      <div className="header-actions">
        <button className="header-link" onClick={() => setModal('projects')}>Projects</button>
        <button className="header-link" onClick={create}>New project</button>
        <button className="header-link" onClick={() => downloadBlob(new Blob([JSON.stringify(project)], { type: 'application/json' }), fileSafeName(project.name) + '.scarf.json')}>Download JSON</button>
        {!triangle && <SendToKnit make={docs.current && !outside && !warning ? () => fromComposer(project.id,project.name,design) : null} />}
        <button className="primary-button" onClick={() => setModal('pdf')} disabled={!!outside || !!warning}>Save as PDF</button>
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
    <div className="sc-tools">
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
        <strong>{knitCount(design.width,!!design.doubleKnit,true)} × {design.height} rows · {cm}</strong>
        {triangle ? <span>Turn {triangle.turn} · Return {triangle.turn+1} · {displayed.triangle!.fixed} fixed</span> :
          <span>{design.minCm}–{design.maxCm} cm · {delta === 0 ? 'Within target' : `${Math.abs(delta)} rows ${delta > 0 ? 'over' : 'short'}`}</span>}
      </div>
      <div className="sc-group">
        <button disabled={!past.length} onClick={() => undo(false)}>Undo</button>
        <button disabled={!future.length} onClick={() => undo(true)}>Redo</button>
      </div>
      <div className="sc-group sc-view-tools">
        {!focused && <button aria-expanded={!compact} onClick={() => collapse(!compact)}>{compact ? 'Show header' : 'Hide header'}</button>}
        <button aria-pressed={focused} onClick={toggleFocus}>{focused ? 'Exit focus' : 'Focus'}</button>
      </div>
    </div>
    {design.doubleKnit && <div className="dk-bar">
      <div className="sc-group" role="group" aria-label="Double knitting view">
        {(['front', 'back', 'combined'] as const).map((key, i) =>
          <button key={key} aria-pressed={side === key} disabled={!proof && i > 0}
            onClick={() => { if (editing) editor.choose('layout'); setView(key); setDragged(null); }}>{['Side A', 'Side B', 'Combined chart'][i]}</button>)}
      </div>
      <span>{combined ? 'Knitting order · Select a layer to jump to its rows.'
        : side === 'back' ? 'Back view · Select a layer to change its back design.' : 'Front view · Position and edit motifs here.'}</span>
      <button className="motif-link" onClick={() => setModal('settings')}>Yarn settings</button>
      {design.layout && <button className="motif-link" onClick={() => setModal('output')}>
        Output sides{swaps.length ? ' · B first in ' + swaps.map(k => panelNames[k]).join(', ') : ''}
      </button>}
    </div>}
    </div>
    {library.warning && <div className="sc-warning" role="alert">Motif library · {library.warning}</div>}
    {(error || warning || outside || docs.failed) && <div className="sc-warning" role="alert">
      {error || warning || (outside ? `${panelNames[outside.section ?? 'canvas']} · ${outside.source.name} — ${layerWarning(panelSize(design, outside.section ?? 'canvas'), outside)}. Fix or hide this layer to export.` : docs.status)}
      {outside && <button onClick={() => focus(single && outside.section === 'neck' ? turnPlacement(outside, design.width, false) : outside)}>Find layer</button>}
      {error && <button onClick={() => setError('')}>Dismiss</button>}
    </div>}
    <div className="sc-layout">
      <aside className="sc-library">
        {triangle && <StartControl design={design} apply={d=>commit(d)} />}
        {editing ? <EditTools design={design} editor={editor} apply={d=>commit(d)} /> :
          proof && side !== 'front' ? <ChartKey yarns={proof.yarns} counts={proof.counts} /> : <>
        <div className="sc-library-head">
          <div className="motif-heading"><h2>Motif library</h2><button className="motif-link" disabled={library.loading} onClick={() => importRef.current?.click()}>Import</button></div>
          <input type="search" aria-label="Search motifs" placeholder="Search motifs" value={query} onChange={e => search(e.target.value)} />
          {triangle ? <>
            <label className="sc-move">Add to section<select value={targetBand?.id ?? ''} onChange={e=>chooseBand(e.target.value)}>
              <option value="">Whole scarf</option>
              {triangle.bands.map(b=><option key={b.id} value={b.id}>{b.name} · {b.first}–{b.last}</option>)}
            </select></label>
            <p>Click to start at the fixed edge, or drag onto the chart.</p>
          </> : <p>Click to add to <strong>{panelNames[panel]}</strong> or drag onto the chart.</p>}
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
        editor={triangle && side==='front' ? editor : undefined}
        openPreview={() => setModal('preview')}
        renderPreview={moving => <DesignPreview design={moving ? withLayer(moving) : editor.draft ?? design}
          back={moving || editor.draft ? undefined : proof?.backDesign} projectName={project.name} side={side}
          open={modal === 'preview'} show={() => setModal('preview')} close={close} />}
        {...{ single, focused, folded, toggleNeck, repeatGuides }} color={setColorPanel}
        expand={value => {
          if (!value && panel === 'neck') { setFocused(false); fold(false); }
          expand(value);
        }}
        panel={combined ? 'canvas' : panel} chart={combined ? proof?.chart : undefined} readOnly={side !== 'front'}
        startRow={combined && range ? (range.first + range.last) / 2 : undefined}
        {...{ selected, select, update, resize, dragged }}
        drop={(m, key, x, y) => {
          const l = positionInPanel(design, placement(m, key), key, x, y, single);
          if (targetBand) {
            l.bandId = targetBand.id;
            l.bottom = Math.max(targetBand.bottom,Math.min(targetBand.last-1,l.bottom));
          }
          add(l,false); setDragged(null);
        }} />
      <aside className="sc-inspector">
        <div className="motif-heading"><h2>{triangle?'Triangle Scarf':panelNames[panel]} · Layers ({canvas.layers.length})</h2>
          <button className="sc-background" onClick={() => panel === 'canvas' ? setModal('settings') : setColorPanel(panel)} title={`Side A background · ${canvas.background}`}>
            <span className="sc-color" style={{ background: canvas.background }} />{triangle && side==='back'?'Side A background':'Background'}</button></div>
        {triangle && <>
          <div className="clip-actions">
            <button className="motif-link" onClick={()=>setModal('settings')}>Edit shape &amp; sections</button>
            <button className="secondary-button" disabled={!design.layers.some(l=>l.visible)}
              onClick={()=>setModal('clipping')}>Check clipping</button>
          </div>
          <p>Gold ± shaping · Green borders<br/>Blue turn · Dashed section break</p>
          {design.doubleKnit && <p>{combined?'Combined':side==='back'?'Side B':'Side A'} · One cell per pair. I-cord is counted separately.</p>}
        </>}
        {design.layout && <div className="sc-group sc-panel-tabs">{sectionKeys.map(key =>
          <button key={key} aria-pressed={panel === key} onClick={() => select(key, null)}>{panelNames[key]}</button>)}</div>}
        {triangle && side==='front' && <EditList editor={editor} locate={(row,x)=>board.current?.jump(row,'canvas',x)} />}
        <div className="sc-layers" key={panel}>
          {!canvas.layers.length && <p>{side === 'front' ? 'Add a motif to start. Top layers cover the ones below.' : 'Add motifs on Side A.'}</p>}
          {canvas.layers.slice().reverse().map(l => <div className={`sc-row${l.id === selected ? ' selected' : ''}
            ${l.repeat?.group && l.repeat.group.id === layer?.repeat?.group?.id ? 'rp-member' : ''}`} key={l.id}>
            <button className="sc-item" aria-pressed={l.id === selected} onClick={() => {
              if (editing) { editor.pick(); if (editor.mode==='copy') editor.setTool('move'); }
              focus(l);
            }}>
              <MotifPixels grid={transformLayer(l, outline)} /><span><strong>{l.source.name}{l.edited ? ' · edited' : ''}</strong>
                <small>{triangle?.bands.find(b=>b.id===l.bandId)?.name} {l.bottom + 1}–{l.bottom + layerHeight(l)} {l.repeat && (l.repeat.group ? '· Group' : '· Repeat')} {design.doubleKnit && `· ${l.backMode ?? 'Standard'}`} {l.visible && !triangle && layerBounds(canvas, l).outside && '· Outside'}</small></span>
            </button>
            <button className="motif-link" onClick={() => update({ ...l, visible: !l.visible })}>{l.visible ? 'Hide' : 'Show'}</button>
          </div>)}
        </div>
        {design.doubleKnit && !layer && <p>Choose a layer to set its back design. Use Readable for lettering.</p>}
        {design.doubleKnit && layer && yarns && !editing && <BackOptions layer={layer} range={range!} background={canvas.background} upright={single} yarns={yarns} update={update} edit={() => setModal('back')} />}
        {side === 'front' && layer && !editing && <>
          {triangle && <label className="sc-move">{layer.repeat?.group?'Group section':'Layer section'}
            <select value={layer.bandId ?? ''} onChange={e=>{
              const layers = assignBand(canvas,layer,e.target.value);
              commit(withPanelLayers(layers));
              focus(layers[position]);
            }}>
              <option value="">Whole scarf</option>
              {triangle.bands.map(b=><option key={b.id} value={b.id}>{b.name} · {b.first}–{b.last}</option>)}
            </select>
          </label>}
          <RepeatControls key={'repeat-' + layer.id + single} canvas={canvas} layer={layer} guides={repeatGuides}
            toggleGuides={showRepeatGuides} apply={layers => commit(withPanelLayers(layers))} />
          <div className="sc-layer-actions">
            <button title="Bring forward" aria-label="Bring forward" disabled={position === canvas.layers.length - 1} onClick={() => reorder(1)}>↑</button>
            <button title="Send backward" aria-label="Send backward" disabled={position === 0} onClick={() => reorder(-1)}>↓</button>
            <button onClick={duplicate}>Duplicate</button><button onClick={remove}>Delete</button>
          </div>
          {design.layout && layer.repeat?.group && <p>Ungroup to move a layer to another section.</p>}
          {design.layout && !layer.repeat?.group && <label className="sc-move">Move to section
            <select value={panel} onChange={e => {
              const key = e.target.value as Panel;
              const orient = !single && (key === 'neck' || panel === 'neck');
              const moved = centered(orient ? turnPlacement(layer, design.width, key === 'neck') : layer, key);
              update(moved);
              focus(moved);
            }}>{sectionKeys.map(key => <option key={key} value={key}>{panelNames[key]}</option>)}</select>
          </label>}
          <LayerSettings layer={layer} upright={single} key={layer.id + single} design={canvas} yarns={yarns} latest={library.items.find(m => m.id === layer.source.id)}
            update={changeSettings} resize={resize} edit={() => setModal('edit')} />
          {!library.loading && !library.items.some(m => m.id === layer.source.id) &&
            <button className="secondary-button" onClick={() => library.save(layer.source, true)}>Restore original to library</button>}
        </>}
      </aside>
    </div>
    {modal==='clipping' && triangle && design.layers.some(l=>l.visible) && <ClipReview key={design.id}
      {...{design,selected,close}} yarns={proof?.yarns} back={side==='back'} apply={d=>{commit(d);close();}}
      locate={item=>{
        setView('front');
        const target=design.layers.find(l=>l.id===item.id.layerId)!;
        editor.choose(target.repeat?'copy':'layout');
        if (target.repeat) editor.pick(item.id);
        else select('canvas',target.id);
        board.current?.inspectCopy(item.focusRow,item.focusX);
        close();
      }} />}
    {colorPanel && <SectionColor section={colorPanel} {...{ design, yarns, close }} apply={d => { commit(d); close(); }} />}
    {modal === 'output' && <OutputSides {...{ design, close }} apply={d => { commit(d); close(); }} />}
    {modal === 'pdf' && <PdfSettings {...{ project, proof, close }} remember={pdfOptions => {
      if (docs.current && JSON.stringify(project.pdfOptions) !== JSON.stringify(pdfOptions))
        docs.save({ ...project, pdfOptions });
    }} />}
    {modal === 'projects' && <Dialog title="Composer projects" close={close}>
      <div className="motif-list">
        {!docs.items.length && <p>Make a change to save the first project.</p>}
        {docs.items.map(item => <SavedRow kind="project" key={item.id} name={item.name} current={item.id === project.id}
          open={() => { docs.open(item); reset(); }} remove={async () => {
            await docs.remove(item.id);
            if (item.id === project.id) {
              if (docs.items.length === 1) setEmpty(newProject('scarf'));
              reset();
              setModal('projects');
            }
          }}>
          <span><strong>{item.name}</strong><small>{currentDesign(item).triangle ? 'Triangle Scarf' : currentDesign(item).layout ? 'Scarf' : 'Free Canvas'} · {item.designs.length} designs · {new Date(item.updatedAt).toLocaleString()}</small></span>
        </SavedRow>)}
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
    {modal === 'edit' && layer && <EditCopy {...{ layer, close, outline }} design={canvas} apply={l => { update(l); close(); }} />}
    {modal === 'back' && layer && yarns && <BackEditor upright={single} {...{ layer, canvas, yarns, close }} motifs={library.items} apply={l => { update(l); close(); }} />}
    {modal === 'resize' && layer && resized && <ResizePreview original={layer} next={resized} outline={outline} close={close}
      apply={() => { update(resized); close(); }} />}
  </div>;
}
