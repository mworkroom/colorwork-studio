import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dialog, GaugeFields } from './MotifImport';
import { Editor } from './MotifEditor';
import { YarnSettings } from './DoubleControls';
import { customRows } from './doubleKnitting';
import { MotifPixels } from './MotifCanvas';
import { Artwork } from './ScarfBoard';
import { createMotif, type Motif } from './motif';
import {
  changeBackground, changeSectionBackground, sectionBackground, changeYarn, layerBounds, layerHeight, layerWarning, matchMonochrome, maxLayerWidth, MAX_ROWS, MAX_WIDTH, newLayer,
  flipLayer, transformLayer, validDesign, type Canvas, type Design, type Layer, type Scarf, type Yarns,
} from './scarf';
import { defaultLayout, panelNames, rowRange, sectionKeys, totalRows, type Section, type Workspace } from './workspace';
import { newTriangle } from './triangle';
import { ShapeFields, ShapeSummary, previewShape } from './TriangleSettings';

type Modal = { close: () => void };

type SectionDialog = Modal & { design: Design; apply: (d: Design) => void };

export function SectionColor({ design, section, yarns, apply, close }: SectionDialog & { section: Section; yarns?: Yarns }) {
  const original = sectionBackground(design, section).toUpperCase();
  const [color, setColor] = useState(original);
  const [swap, setSwap] = useState(false);
  const [all, setAll] = useState(false);
  return <Dialog title={panelNames[section] + ' background'} close={close}>
    <form className="sc-section-form" onSubmit={e => {
      e.preventDefault();
      const keys: readonly Section[] = all ? sectionKeys : [section];
      apply(keys.reduce((d, key) => changeSectionBackground(d, key, color, swap, yarns), design));
    }}>
      {yarns ? <>
        <strong>Side A</strong>
        <div className="sc-kinds">{(['mc', 'cc'] as const).map(key =>
          <button key={key} type="button" aria-pressed={color === yarns[key].toUpperCase()}
            onClick={() => setColor(yarns[key].toUpperCase())}>
            <span className="sc-color" style={{ background: yarns[key] }} />
            <strong>{key.toUpperCase()} · {yarns[key].toUpperCase()}</strong>
          </button>)}</div>
        <p>Side B uses the other yarn. MC and CC stay the same across all sections.</p>
      </> : <label>Background color<input type="color" value={color} onChange={e => setColor(e.target.value.toUpperCase())} /></label>}
      <label className="motif-check"><input type="checkbox" checked={swap} onChange={e => setSwap(e.target.checked)} />
        Also swap motif colors</label>
      <p>{swap ? 'Swap the old and new colors in matching cells.' : 'Keep motif colors. Adaptive outlines follow the background.'}</p>
      <label className="motif-check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />
        Apply to all sections</label>
      <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={!all && original === color}>Apply</button></footer>
    </form>
  </Dialog>;
}

export function OutputSides({ design, apply, close }: SectionDialog) {
  const layout = design.layout!;
  const [swapFaces, set] = useState(layout.swapFaces ?? {});
  return <Dialog title="Output sides" close={close}>
    <form className="sc-section-form" onSubmit={e => {
      e.preventDefault();
      apply({ ...design, layout: { ...layout, swapFaces } });
    }}>
      <p>Choose which design faces front in the combined chart and PDF. The workbench stays as designed.</p>
      {sectionKeys.map(key => {
        const range = rowRange(layout, key);
        return <label key={key}>{panelNames[key]} · Rows {range.first}–{range.last}
          <select aria-label={panelNames[key] + ' output front'} value={swapFaces[key] ? 'B' : 'A'}
            onChange={e => set({ ...swapFaces, [key]: e.target.value === 'B' })}>
            <option value="A">Side A</option><option value="B">Side B · Swap faces</option>
          </select>
        </label>;
      })}
      <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button">Apply</button></footer>
    </form>
  </Dialog>;
}

export function Settings({ creating, project, design, close, apply }: Modal & {
  creating: boolean; project: Scarf; design: Design; apply: (name: string, d: Design) => void;
}) {
  const [name, setName] = useState(project.name);
  const [base, setBase] = useState(design);
  const [shape, setShape] = useState(design.triangle);
  const [color, background] = useState(design.background);
  const [match, setMatch] = useState(true);
  const [hex, setHex] = useState<string | null>(null);
  // Preview from the last chosen palette. A picker can pass through the other yarn.
  const d = useMemo(() => changeBackground(base, color, match), [base, color, match]);
  const result = useMemo(()=>shape && previewShape(d,shape),[d,shape]);
  const ready = result ? result.design : d;
  function set(next: Design) {
    const { yarns } = changeBackground(next, base.background, false);
    const layout = next.layout && { ...next.layout, backgrounds: base.layout?.backgrounds };
    setBase({ ...next, layout, yarns, layers: base.layers, chartEdits:base.chartEdits, background: base.background });
  }
  const [linked, link] = useState(design.layout?.matchSides ?? false);
  const [cm, setCm] = useState(false);
  const [draft, edit] = useState<{ key: Section; text: string } | null>(null);
  const layout = d.layout;
  function switchWorkspace(kind: Workspace) {
    if (kind === (shape ? 'triangle' : layout ? 'scarf' : 'free')) return;
    if (name === 'Untitled canvas' || name === 'Untitled scarf') setName(kind === 'free' ? 'Untitled canvas' : 'Untitled scarf');
    setShape(kind === 'triangle' ? newTriangle() : undefined);
    link(false);
    const next = kind === 'scarf' ? { ...defaultLayout } : undefined;
    set({ ...d, layout: next, height: next ? totalRows(next) : d.height });
  }
  function length(key: Section, n: number, both = linked) {
    if (!layout) return;
    const next = { ...layout, matchSides: both, [key]: n };
    if (both && key !== 'neck') next.left = next.right = n;
    set({ ...d, layout: next, height: totalRows(next) });
  }
  const asCm = (rows: number) => d.gauge.rows > 0 ? (rows * 10 / d.gauge.rows).toFixed(1) : '';
  function field(label: string, key: 'width' | 'height' | 'minCm' | 'maxCm', max?: number) {
    return <label>{label}<input required type="number" min={1} max={max} step={max ? 1 : 'any'} value={d[key] || ''}
      onChange={e => set({ ...d, [key]: +e.target.value })} /></label>;
  }
  return <Dialog title={creating ? 'New project' : shape ? 'Triangle Scarf settings' : layout ? 'Scarf settings' : 'Free Canvas settings'} close={close}>
    <form className="sc-project-form" onSubmit={e => { e.preventDefault(); if (ready) apply(name.trim(), { ...ready, name: d.name.trim() }); }}>
      {creating && <div className="sc-kinds sc-three">
        <button type="button" aria-pressed={!!layout} onClick={() => switchWorkspace('scarf')}><strong>Scarf</strong>Left, neck and right</button>
        <button type="button" aria-pressed={!!shape} onClick={() => switchWorkspace('triangle')}><strong>Triangle Scarf</strong>Shape and repeat</button>
        <button type="button" aria-pressed={!layout && !shape} onClick={() => switchWorkspace('free')}><strong>Free Canvas</strong>One continuous grid</button>
      </div>}
      <div className="motif-pair">
        <label>Project name<input value={name} onChange={e => setName(e.target.value)} required /></label>
        <label>Design name<input value={d.name} onChange={e => set({ ...d, name: e.target.value })} required /></label>
      </div>
      {shape && result ? <ShapeSummary t={shape} base={d} result={result} /> : <div className="motif-pair">{field('Width (stitches)', 'width', MAX_WIDTH)}
        {layout ? <div className="sc-total"><strong>{d.height} rows in total</strong>{asCm(d.height)} cm</div> : field('Total rows', 'height', MAX_ROWS)}
      </div>}
      <GaugeFields value={d.gauge} onChange={gauge => set({ ...d, gauge })} />
      {shape && result && <ShapeFields t={shape} base={d} result={result} change={setShape} />}
      {layout && <section className="sc-lengths">
        <div className="motif-heading"><h2>Section lengths</h2>
          <div className="sc-group">
            <button type="button" aria-pressed={!cm} onClick={() => setCm(false)}>Rows</button>
            <button type="button" aria-pressed={cm} onClick={() => setCm(true)}>cm</button>
          </div>
        </div>
        <div className="sc-three">{sectionKeys.map(key => {
          const { first, last } = rowRange(layout, key);
          return <label key={key}>{panelNames[key]}
            <input type="number" step={cm ? 'any' : 1} min={cm ? 0 : 1} max={cm ? undefined : MAX_ROWS} required
              aria-label={`${panelNames[key]} ${cm ? 'cm' : 'rows'}`}
              value={draft?.key === key ? draft.text : cm ? asCm(layout[key]) : layout[key] || ''}
              onChange={e => {
                const text = e.target.value;
                edit({ key, text });
                length(key, cm ? Math.round(+text * d.gauge.rows / 10) : +text);
              }} onBlur={() => edit(null)} />
            <span>{cm ? `${layout[key]} rows` : `${asCm(layout[key])} cm`}</span>
            <span>PDF {first}–{last}</span>
          </label>;
        })}</div>
        <label className="motif-check"><input type="checkbox" checked={linked} onChange={e => {
          link(e.target.checked);
          length('left', layout.left, e.target.checked);
        }} />Match left and right lengths</label>
        {sectionKeys.some(key => layout[key] < 1) && <span className="error-text">Each section needs at least one row.</span>}
        {d.height > MAX_ROWS && <span className="error-text">Use up to {MAX_ROWS} rows in total.</span>}
        {cm && <span>Lengths round to whole rows at this gauge.</span>}
        <div className="sc-assembly">
          <strong>Knitting order</strong>
          <span>Left ↑</span><span>Neck →</span><span>Right ↓</span>
          <p>The PDF turns the neck 90° counterclockwise and the entire right side 180°.</p>
        </div>
      </section>}
      {!shape && <div className="motif-pair">{field('Target min (cm)', 'minCm')}{field('Target max (cm)', 'maxCm')}</div>}
      {!shape && d.minCm > d.maxCm && <span className="error-text">Maximum length must be at least the minimum.</span>}
      <section className="sc-background-settings">
        <div className="motif-color">
          <label htmlFor="sc-background">{layout ? 'Base background' : 'Background'}</label>
          <input type="color" id="sc-background" value={d.background} onChange={e => { setHex(null); background(e.target.value); }} />
          <input aria-label="Background hex" value={hex ?? d.background} required pattern="#?[a-fA-F0-9]{6}" maxLength={7}
            title="Enter a six-digit hex color" onChange={e => {
              const value = e.target.value;
              setHex(value);
              if (/^#?[a-f0-9]{6}$/i.test(value)) background('#' + value.replace('#', ''));
            }} onBlur={() => setHex(null)} />
        </div>
        {layout && <span>Use the swatch on each section to choose its background.</span>}
        {!!design.layers.length && <label className="motif-check">
          <input type="checkbox" checked={match} onChange={e => setMatch(e.target.checked)} />Also recolor matching motif cells
        </label>}
      </section>
      <YarnSettings design={d} set={set} pick={(yarns, key, hex) => {
        const next = changeYarn(d, yarns, key, hex, match);
        setBase(next);
        background(next.background);
      }} />
      <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={!name.trim() || !ready || !validDesign(ready)}>
          {result?.size && Math.abs(result.size.difference)>.00001 ? 'Apply nearest fit' : 'Apply'}</button></footer>
    </form>
  </Dialog>;
}

export function EditCopy({ layer, design, close, apply, outline }: Modal & { layer: Layer; design: Canvas; apply: (l: Layer) => void; outline?: string }) {
  const [m, save] = useState(() => createMotif(transformLayer(layer), layer.source.name, design.gauge));
  const [preview, show] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    el.scrollLeft = (layer.x + layer.width / 2) * 16 - el.clientWidth / 2;
    el.scrollTop = (design.height - layer.bottom - layerHeight(layer) / 2) * 16 - el.clientHeight / 2;
  }, [preview, design.height, layer]);
  const { width, height, palette, rows } = m;
  const next = { ...layer, width, quarter: false, rotatedSize: undefined, turned: false, flipped: false, inverted: false,
    customBack: layer.customBack ? customRows(layer, layer.customBack) : undefined, edited: { width, height, palette, rows } };
  return <Dialog title={`Edit placement · ${layer.source.name}`} close={close}>
    <div hidden={preview}><Editor motif={m} save={save} active={!preview} placement /></div>
    {preview && <div className="rp-preview" ref={viewport}>
      <div style={{ width: design.width * 16, height: design.height * 16 }}>
        <Artwork design={{ ...design, layers: design.layers.map(l => l.id === layer.id ? next : l) }} outline={outline} />
      </div>
    </div>}
    <footer><span>{layer.repeat ? 'Edits affect every repeat of this layer.' : 'Only this placement will change.'}</span>
      {layer.repeat && <button className="secondary-button" onClick={() => show(!preview)}>{preview ? 'Back to pixels' : 'Preview repeats'}</button>}
      <button className="secondary-button" onClick={close}>Cancel</button>
      <button className="primary-button" onClick={() => { apply(next); close(); }}>Apply edits</button></footer>
  </Dialog>;
}

export function ResizePreview({ original, next, outline, apply, close }: Modal & { original: Layer; next: Layer; outline?: string; apply: () => void }) {
  return <Dialog title="Resize placement" close={close}>
    <div className="sc-resize">
      {[original, next].map(l => <div key={l.width}>
        <MotifPixels grid={transformLayer(l, outline)} /><strong>{l.width} × {layerHeight(l)}</strong>
      </div>)}
    </div>
    <p>Fine details can change when resizing. The library original stays intact.</p>
    {next.repeat && next.repeat.gapY!==original.repeat?.gapY &&
      <p>Row gap will change to {next.repeat.gapY} so repeats still advance one row.</p>}
    <footer><button className="secondary-button" onClick={close}>Cancel</button><button className="primary-button" onClick={apply}>Apply size</button></footer>
  </Dialog>;
}

function Field({ label, value, min, max, submit }: {
  label: string; value: number; min: number; max: number; submit: (n: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  return <label>{label}<input type="number" min={min} max={max} value={text ?? value}
    onChange={e => setText(e.target.value)} onKeyDown={e => {
      // Prevent Enter from also clicking the newly focused dialog close button.
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
      if (e.key === 'Escape') setText(null);
    }}
    onBlur={() => {
      if (text && Number.isInteger(+text) && +text !== value && +text >= min && +text <= max) submit(+text);
      setText(null);
    }} /></label>;
}

export function LayerSettings({ layer: l, upright, design: d, latest, yarns, update, resize, edit }: {
  layer: Layer; upright: boolean; design: Canvas; latest?: Motif; yarns?: Yarns; update: (l: Layer) => void; resize: (l: Layer) => void; edit: () => void;
}) {
  const { height, top, right } = layerBounds(d, l);
  const warning = layerWarning(d, l);
  const [confirm, setConfirm] = useState(false);
  const room = d.width - l.width;
  const changed = latest && (latest.updatedAt !== l.source.updatedAt || !!l.edited);
  const max = maxLayerWidth(l);
  const replacement = confirm && latest ? { ...newLayer(latest, l.x, l.bottom), quarter: l.quarter } : null;
  const replacementWidth = replacement ? Math.min(l.width, maxLayerWidth(replacement)) : l.width;
  return <section className="sc-settings">
    <h2>{l.source.name}</h2>
    {warning && <p className="error-text">{warning}. Move, resize or hide this layer.</p>}
    <div className="sc-pair">
      <Field label="Start row" min={1} max={d.height} value={l.bottom + 1} submit={n => update({ ...l, bottom: n - 1 })} />
      <Field label="End row" min={height} max={d.height} value={l.bottom + height} submit={n => update({ ...l, bottom: n - height })} />
      <Field label="Left gap" min={0} max={d.width - 1} value={l.x} submit={x => update({ ...l, x })} />
      <Field label="Right gap" min={0} max={d.width - 1} value={right} submit={n => update({ ...l, x: room - n })} />
      <Field label="Rows below" min={0} max={d.height - 1} value={l.bottom} submit={bottom => update({ ...l, bottom })} />
      <Field label="Rows above" min={0} max={d.height - 1} value={top} submit={n => update({ ...l, bottom: d.height - height - n })} />
    </div>
    <div className="sc-group sc-align">
      {[0, Math.floor(room / 2), room].map((x, i) => <button key={i} onClick={() => update({ ...l, x })}>{['Left', 'Center', 'Right'][i]}</button>)}
    </div>
    <div className="sc-pair">
      <Field label={l.section === 'neck' && !upright ? 'Width (cells)' : 'Width (stitches)'} min={1} max={max} value={l.width} submit={width => resize({ ...l, width })} />
      <label>Height (locked)<input value={height} readOnly /></label>
    </div>
    <div className="sc-pair sc-transforms">
      <button onClick={() => update(flipLayer(l, 'horizontal'))}>Flip horizontal</button>
      <button onClick={() => update(flipLayer(l, 'vertical'))}>Flip vertical</button>
      <button onClick={() => update({ ...l, turned: !l.turned })}>Rotate 180°</button>
      <button aria-pressed={l.inverted} disabled={(l.edited ?? l.source).palette.length > 2}
        title="Swap the two yarn colors" onClick={() => update({ ...l, inverted: !l.inverted })}>Swap colors</button>
      <button onClick={edit}>Edit pixels</button>
    </div>
    {changed && <button className="motif-link" onClick={() => setConfirm(true)}>Use library version…</button>}
    {replacement && <Dialog title="Replace this placement?" close={() => setConfirm(false)}>
      <p>Replace local pixel edits with the library version at {replacementWidth} × {layerHeight(replacement, replacementWidth)}.
        The bottom left corner stays in place. Other layers stay unchanged.</p>
      <footer><button className="secondary-button" onClick={() => setConfirm(false)}>Cancel</button>
        <button className="primary-button" onClick={() => {
          update(matchMonochrome({ ...l, source: replacement.source, edited: undefined, rotatedSize: undefined, width: replacementWidth,
            inverted: l.inverted && replacement.source.palette.length <= 2 }, d.background, yarns));
          setConfirm(false);
        }}>Replace placement</button></footer>
    </Dialog>}
  </section>;
}
