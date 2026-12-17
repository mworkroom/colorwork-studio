import { useState } from 'react';
import { Dialog, GaugeFields } from './MotifImport';
import { Editor } from './MotifEditor';
import { MotifPixels } from './MotifCanvas';
import { createMotif, type Motif } from './motif';
import {
  layerBounds, layerHeight, layerWarning, maxLayerWidth, MAX_ROWS, MAX_WIDTH, newLayer,
  transformLayer, validDesign, type Design, type Layer, type Scarf,
} from './scarf';

type Modal = { close: () => void };

export function Settings({ title, project, design, close, apply }: Modal & {
  title: string; project: Scarf; design: Design; apply: (name: string, d: Design) => void;
}) {
  const [name, setName] = useState(project.name);
  const [d, set] = useState(design);
  function field(label: string, key: 'width' | 'height' | 'minCm' | 'maxCm', max?: number) {
    return <label>{label}<input required type="number" min={1} max={max} step={max ? 1 : 'any'} value={d[key] || ''}
      onChange={e => set({ ...d, [key]: +e.target.value })} /></label>;
  }
  return <Dialog title={title} close={close}>
    <form onSubmit={e => { e.preventDefault(); apply(name.trim(), { ...d, name: d.name.trim() }); }}>
      <label>Scarf name<input value={name} onChange={e => setName(e.target.value)} required /></label>
      <label>Design name<input value={d.name} onChange={e => set({ ...d, name: e.target.value })} required /></label>
      <div className="motif-pair">{field('Width (stitches)', 'width', MAX_WIDTH)}{field('Total rows', 'height', MAX_ROWS)}</div>
      <GaugeFields value={d.gauge} onChange={gauge => set({ ...d, gauge })} />
      <div className="motif-pair">{field('Target min (cm)', 'minCm')}{field('Target max (cm)', 'maxCm')}</div>
      {d.minCm > d.maxCm && <span className="error-text">Maximum length must be at least the minimum.</span>}
      <label>Background · {d.background}<input type="color" value={d.background} onChange={e => set({ ...d, background: e.target.value })} /></label>
      <footer><button type="button" className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={!name.trim() || !validDesign(d)}>Apply</button></footer>
    </form>
  </Dialog>;
}

export function EditCopy({ layer, design, close, apply }: Modal & { layer: Layer; design: Design; apply: (l: Layer) => void }) {
  const [m, save] = useState(() => createMotif(transformLayer(layer), layer.source.name, design.gauge));
  return <Dialog title={`Edit placement · ${layer.source.name}`} close={close}>
    <Editor motif={m} save={save} active placement />
    <footer><span>Only this placement will change.</span>
      <button className="secondary-button" onClick={close}>Cancel</button>
      <button className="primary-button" onClick={() => {
        const { width, height, palette, rows } = m;
        apply({ ...layer, width, turned: false, flipped: false, inverted: false, edited: { width, height, palette, rows } });
      }}>Apply edits</button></footer>
  </Dialog>;
}

export function ResizePreview({ original, next, apply, close }: Modal & { original: Layer; next: Layer; apply: () => void }) {
  return <Dialog title="Resize placement" close={close}>
    <div className="sc-resize">
      {[original, next].map(l => <div key={l.width}>
        <MotifPixels grid={transformLayer(l)} /><strong>{l.width} × {layerHeight(l)}</strong>
      </div>)}
    </div>
    <p>Fine details can change when resizing. The library original stays intact.</p>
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

export function LayerSettings({ layer: l, design: d, latest, update, resize, edit }: {
  layer: Layer; design: Design; latest?: Motif; update: (l: Layer) => void; resize: (l: Layer) => void; edit: () => void;
}) {
  const { height, top, right } = layerBounds(d, l);
  const warning = layerWarning(d, l);
  const [confirm, setConfirm] = useState(false);
  const room = d.width - l.width;
  const changed = latest && (latest.updatedAt !== l.source.updatedAt || !!l.edited);
  const max = maxLayerWidth(l);
  const replacement = confirm && latest ? newLayer(latest, l.x, l.bottom) : null;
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
      <Field label="Width (stitches)" min={1} max={max} value={l.width} submit={width => resize({ ...l, width })} />
      <label>Height (locked)<input value={height} readOnly /></label>
    </div>
    <div className="sc-pair sc-transforms">
      <button aria-pressed={l.turned} onClick={() => update({ ...l, turned: !l.turned })}>Rotate 180°</button>
      <button aria-pressed={l.flipped} onClick={() => update({ ...l, flipped: !l.flipped })}>Mirror</button>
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
          update({ ...l, source: replacement.source, edited: undefined, width: replacementWidth,
            inverted: l.inverted && replacement.source.palette.length <= 2 });
          setConfirm(false);
        }}>Replace placement</button></footer>
    </Dialog>}
  </section>;
}
