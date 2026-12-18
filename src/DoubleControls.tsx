import { useState } from 'react';
import { createMotif, type Motif } from './motif';
import { backModes, matchMonochrome, newLayer, transformLayer, validYarns, type Canvas, type Design, type Layer, type Yarns } from './scarf';
import { backGrid, chartPalette, storeCustomRows, inferYarns, instructions, pairs, yarnRows } from './doubleKnitting';
import { MotifPixels } from './MotifCanvas';
import { Editor } from './MotifEditor';
import { Dialog } from './MotifImport';

export type Side = 'front' | 'back' | 'combined';

export function YarnSettings({ design, set, pick }: {
  design: Design; set: (d: Design) => void; pick: (yarns: Yarns, key: keyof Yarns, hex: string) => void;
}) {
  const yarns = design.yarns ?? inferYarns(design);
  return <section className="dk-settings">
    <label className="motif-check"><input type="checkbox" checked={!!design.doubleKnit}
      onChange={e => set({ ...design, doubleKnit: e.target.checked })} />Double knitting</label>
    {design.doubleKnit && <>
      <div className="dk-yarns">
        {(['mc','cc'] as const).map(key => <label key={key}>
          {key.toUpperCase()}
          <input type="color" aria-label={key.toUpperCase() + ' color'} value={yarns[key]}
            onChange={e => pick(yarns, key, e.target.value)} />
          {yarns[key].toUpperCase()}
        </label>)}
      </div>
      <div className="motif-heading">
        <button className="motif-link" type="button" onClick={() => set({ ...design, yarns: { cc: yarns.mc, mc: yarns.cc } })}>Swap MC / CC</button>
        <button className="motif-link" type="button" onClick={() => set({ ...design, yarns: undefined })}>Auto match</button>
      </div>
      <p>{design.yarns ? 'Manual match · Keep these yarn roles.' : 'Auto match · MC is the most used color on Side A. Ties use the background.'}</p>
      {!validYarns(yarns) && <span className="error-text">Choose different colors for MC and CC.</span>}
    </>}
  </section>;
}

export function ChartKey({ yarns, counts }: { yarns: Yarns; counts: number[] }) {
  const colors = chartPalette(yarns);
  return <section className="dk-key">
    <h2>Double knitting</h2>
    <div className="dk-yarn-list">{(['mc','cc'] as const).map(k =>
      <div key={k}><i style={{ background: yarns[k] }} /><strong>{k.toUpperCase()}</strong>
        <span>{yarns[k].toUpperCase()}</span></div>)}</div>
    <h2>Chart key</h2>
    <p>Use the column for the side facing you. K = knit, P = purl.</p>
    <div className="dk-pairs">
      <div><span /><strong>Side A</strong><strong>Side B</strong></div>
      {pairs.map(({ color }, i) => <div key={color} title={`${counts[i]} pairs`}>
        <i style={{ background: colors[i] }} /><span>{instructions(i,'A')}</span><span>{instructions(i,'B')}</span>
      </div>)}
    </div>
    <p>Pink and olive mark pairs that use one yarn for both stitches.</p>
    <p className="dk-count">{(counts[2] + counts[3]).toLocaleString('en-US')} same-yarn pairs</p>
    <p>PDF order from row 1. Start on Side A and read right to left, then left to right on Side B.</p>
  </section>;
}

const hints = {
  Standard: 'Mirror the motif and swap yarns.',
  Readable: 'Keep the lettering upright and swap yarns.',
  Identical: 'Keep the same image and colors on both faces.',
  'Adaptive Outline': 'Keep the same image and colors on both faces, adjusting the outer outline to contrast with the background.',
  Custom: 'Draw a separate back for this placement.',
};

type BackProps = { layer: Layer; range: {first: number; last: number}; upright: boolean; background: string; yarns: Yarns; update: (l: Layer) => void; edit: () => void };
export function BackOptions({ layer, background, upright, range, yarns, update, edit }: BackProps) {
  const mode = layer.backMode ?? 'Standard';
  const adaptive = mode === 'Adaptive Outline';
  const contrast = yarns.mc.toUpperCase() === background.toUpperCase() ? yarns.cc : yarns.mc;
  let back;
  try { back = backGrid(layer, yarns, background, upright); } catch { /* The main warning identifies unmatched colors. */ }
  return <section className="dk-options">
    <label>Back design
      <select aria-label="Back design" value={mode} onChange={e => {
        const backMode = e.target.value as Layer['backMode'];
        if (backMode === 'Custom' && (adaptive || !layer.customBack)) edit();
        else update({ ...layer, backMode });
      }}>
        {backModes.map(m => <option key={m}>{m}</option>)}
      </select>
    </label>
    <p>{hints[mode]}</p>
    {back && <div className="dk-faces">
      <div><MotifPixels grid={transformLayer(layer, contrast)} background={adaptive ? background : undefined} />Side A</div>
      <div><MotifPixels grid={back} background={adaptive ? contrast : undefined} />Side B</div>
    </div>}
    <div className="motif-heading">
      <span>PDF {range.first}–{range.last}</span>
      {mode === 'Custom' && <button className="motif-link" onClick={edit}>Edit back</button>}
    </div>
  </section>;
}

export function BackEditor({ layer, upright, canvas, yarns, motifs, apply, close }: {
  layer: Layer; upright: boolean; canvas: Canvas; yarns: Yarns; motifs: Motif[]; apply: (l: Layer) => void; close: () => void;
}) {
  const [grid, save] = useState(() => {
    const { width, height } = transformLayer(layer);
    let rows: string[];
    try { rows = backGrid(layer, yarns, canvas.background, upright).rows; }
    catch { rows = Array(height).fill('.'.repeat(width)); }
    return createMotif({ width, height, rows, palette: [yarns.cc, yarns.mc] }, layer.source.name, canvas.gauge);
  });
  const [error, setError] = useState('');
  const matching = motifs.filter(m => m.width === grid.width && m.height === grid.height);
  return <Dialog title={`Edit Side B · ${grid.name}`} close={close}>
    <Editor key={grid.id} motif={grid} save={save} active placement yarns />
    <footer className="dk-back-footer">
      <span>Side B as seen from outside · {grid.width} × {grid.height}</span>
      <select aria-label="Start back from" value="" onChange={e => {
        try {
          const source = matching.find(m => m.id === e.target.value);
          let rows: string[];
          if (e.target.value === ':saved-back') {
            rows = backGrid({ ...layer, backMode: 'Custom' }, yarns, canvas.background).rows;
          } else if (source) {
            const copy = matchMonochrome(newLayer(source, 0, 0), canvas.background, yarns);
            rows = yarnRows(transformLayer(copy), yarns, source.name);
          } else rows = Array(grid.height).fill('.'.repeat(grid.width));
          save(createMotif({ ...grid, rows }, grid.name, canvas.gauge));
          setError('');
        } catch (cause) { setError((cause as Error).message); }
      }}>
        <option value="" disabled>Start from…</option>
        {layer.backMode === 'Adaptive Outline' && layer.customBack && <option value=":saved-back">Previous custom back</option>}
        <option value="blank">Blank grid</option>
        {matching.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <button className="secondary-button" onClick={close}>Cancel</button>
      <button className="primary-button" onClick={() => apply({ ...layer, backMode: 'Custom',
        customBackground: canvas.background.toUpperCase() === yarns.mc.toUpperCase() ? '1' : '0',
        customBack: storeCustomRows(layer, grid.rows) })}>Apply back</button>
      {error && <p className="error-text" role="alert">{error}</p>}
    </footer>
  </Dialog>;
}
