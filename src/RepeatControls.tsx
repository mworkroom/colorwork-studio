import { useState } from 'react';
import { MotifPixels } from './MotifCanvas';
import { defaultRepeat, editPlacement, extent, fitGroup, groupRepeat, members, minRowGap, movePlacement, positionLimits, setRepeat, ungroup } from './repeatEditing';
import { MAX_ROWS, transformLayer, type Canvas, type Layer } from './scarf';
import type { PlacementRepeat } from './placementRepeat';

function Stepper({ label, value, min = 0, max = MAX_ROWS, change, disabled }: {
  label: string; value: number; min?: number; max?: number; change: (n: number) => void; disabled?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && (!draft.trim() || !Number.isInteger(+draft) || +draft < min || +draft > max);
  return <div className="rp-step">
    <span>{label}</span>
    <div>
      <button type="button" aria-label={'Decrease ' + label} disabled={disabled || value <= min}
        onClick={() => change(value - 1)}>−</button>
      <input type="number" aria-label={label} min={min} max={max} disabled={disabled} value={draft ?? value}
        aria-invalid={invalid} onChange={e => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && !invalid && +draft !== value) change(+draft);
          setDraft(null);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setDraft(null);
        }} />
      <button type="button" aria-label={'Increase ' + label} disabled={disabled || value >= max}
        onClick={() => change(value + 1)}>+</button>
    </div>
    {invalid && <small>{min} to {max}</small>}
  </div>;
}

type Props = {
  canvas: Canvas; layer: Layer; apply: (layers: Layer[]) => void;
  guides: boolean; toggleGuides: (value: boolean) => void;
};

function GroupPicker({ canvas, layer, apply, close }: Pick<Props, 'canvas' | 'layer' | 'apply'> & { close: () => void }) {
  const [ids, setIds] = useState([layer.id]);
  const eligible = canvas.layers.filter(l => !l.repeat?.group && l.bandId === layer.bandId);
  const chosen = eligible.filter(l => ids.includes(l.id));
  const box = extent(chosen);
  const tooLarge = Math.max(box.width, box.height) > MAX_ROWS;
  const gapTooLarge = layer.repeat && Math.max(layer.repeat.gapX, layer.repeat.gapY) > MAX_ROWS;
  return <div className="rp-picker">
    <strong>Repeat together</strong>
    {eligible.slice().reverse().map(l => <label key={l.id} className="motif-check">
      <input type="checkbox" checked={ids.includes(l.id)} disabled={l.id === layer.id}
        onChange={e => setIds(e.target.checked ? [...ids,l.id] : ids.filter(id => id !== l.id))} />
      <MotifPixels grid={transformLayer(l)} />
      <span>{l.source.name} · row {l.bottom + 1}</span>
    </label>)}
    <p>{chosen.length} layers · {box.width} × {box.height} cells</p>
    {chosen.some(l => l !== layer && l.repeat) && <p>Existing repeats will use the selected layer’s settings.</p>}
    {tooLarge && <p className="error-text">Move the layers closer together first.</p>}
    {gapTooLarge && <p className="error-text">Reduce the gap to {MAX_ROWS} or less first.</p>}
    <div className="motif-actions">
      <button className="secondary-button" onClick={close}>Cancel</button>
      <button className="primary-button" disabled={chosen.length < 2 || tooLarge || gapTooLarge}
        onClick={() => { apply(groupRepeat(canvas.layers, chosen, layer)); close(); }}>Create group</button>
    </div>
  </div>;
}

export function RepeatControls({ canvas, layer, apply, guides, toggleGuides }: Props) {
  const [picking, pick] = useState(false);
  const rule = layer.repeat;
  const group = rule?.group;
  const layers = canvas.layers;
  const selected = members(layers, layer);
  const box = extent(selected);
  const limits = positionLimits(canvas, box);
  const maxGap = group ? MAX_ROWS : MAX_ROWS * 2;
  const [unitW, unitH] = (rule?.turns ?? 0) % 2 ? [box.height, box.width] : [box.width, box.height];
  const step=(group?.height ?? unitH)+(rule?.gapY ?? 0);
  function patch(fields: Partial<PlacementRepeat>) {
    apply(setRepeat(layers, selected, { ...rule!, ...fields }));
  }
  function move(dx: number, dy: number) {
    apply(editPlacement(layers, movePlacement(canvas, layer, dx, dy)));
  }
  const shift = rule?.axis !== 'horizontal' && rule?.style !== 'straight';
  const canGroup = layers.some(l => l.id !== layer.id && !l.repeat?.group && l.bandId === layer.bandId);
  return <section aria-label="Repeat settings" className="rp-controls">
    <div className="motif-heading">
      <label className="motif-check"><input type="checkbox" checked={!!rule} onChange={e => {
        pick(false);
        apply(setRepeat(layers, selected, e.target.checked ? defaultRepeat : undefined));
      }} />{group ? 'Repeat group' : 'Repeat'}</label>
      {group ? <button className="motif-link" onClick={() => apply(ungroup(layers, layer))}>Ungroup</button>
        : canGroup && <button className="motif-link" aria-expanded={picking} onClick={() => pick(!picking)}>Group…</button>}
    </div>
    {picking && !group && <GroupPicker {...{canvas,layer,apply}} close={() => pick(false)} />}
    {rule && (!picking || group) && <>
      <div className="rp-info">
        <strong>{group ? selected.length + ' layers' : '1 layer'} · {group?.width ?? unitW} × {group?.height ?? unitH}</strong>
        <label className="motif-check"><input type="checkbox" checked={guides}
          onChange={e => toggleGuides(e.target.checked)} />Bounds</label>
      </div>
      <div className="rp-grid">
        <label>Direction<select value={rule.axis}
          onChange={e => patch({ axis: e.target.value as PlacementRepeat['axis'] })}>
          <option value="both">Both</option><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option>
        </select></label>
        <label>Pattern<select value={rule.style} disabled={rule.axis === 'horizontal'}
          onChange={e => patch({ style: e.target.value as PlacementRepeat['style'],
            shift: e.target.value !== 'straight' && !rule.shift ? 1 : rule.shift })}>
          <option value="straight">Straight</option><option value="staggered">Staggered</option><option value="diagonal">Diagonal</option>
        </select></label>
        <Stepper label="Column gap" value={rule.gapX} max={maxGap} disabled={rule.axis === 'vertical'} change={gapX => patch({gapX})} />
        <Stepper label="Row gap" value={rule.gapY} min={minRowGap(layer)} max={maxGap} disabled={rule.axis === 'horizontal'} change={gapY => patch({gapY})} />
        {shift && <>
          <Stepper label="Shift by" value={Math.abs(rule.shift)} change={v => patch({shift: rule.shift < 0 ? -v : v})} />
          <label>Shift direction<select value={rule.shift < 0 ? 'left' : 'right'} onChange={e =>
            patch({shift: (e.target.value === 'left' ? -1 : 1) * (Math.abs(rule.shift) || 1)})}>
            <option value="right">Right</option><option value="left">Left</option>
          </select></label>
        </>}
      </div>
      {rule.axis!=='horizontal' && <p aria-live="polite">
        Repeat every {step===1?'row':step+' rows'} · {rule.gapY<0 ?
          `${-rule.gapY} ${rule.gapY===-1?'row':'rows'} of overlap` : 'Use a negative row gap to overlap.'}
      </p>}
      {!!rule.turns && <p>Repeat axes rotated {rule.turns * 90}° clockwise with the panel.</p>}
      {group && <>
        <div className="motif-heading"><strong>Unit with margins</strong>
          <button className="motif-link" disabled={Math.max(unitW, unitH) > MAX_ROWS}
            onClick={() => patch(fitGroup(rule,selected,true))}>Fit to layers</button>
        </div>
        <div className="rp-grid">
          <Stepper label="Unit width" value={group.width} min={unitW}
            change={width => patch({ group: {...group,width} })} />
          <Stepper label="Unit height" value={group.height} min={Math.max(unitH,1-rule.gapY)}
            change={height => patch({ group: {...group,height} })} />
        </div>
      </>}
      <div className="rp-grid">
        <Stepper label="From left" value={box.x} {...limits.x} change={x => move(x-box.x,0)} />
        <Stepper label="From bottom" value={box.bottom} {...limits.bottom} change={y => move(0,y-box.bottom)} />
      </div>
      <p>{group ? 'Drag or use arrows to move the group. Layer settings below edit one member.' :
        'Drag or use arrows to move all repeats.'}</p>
    </>}
  </section>;
}
