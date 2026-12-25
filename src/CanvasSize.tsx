import { useState } from 'react';
import { MotifPixels } from './MotifCanvas';
import { Dialog } from './MotifImport';
import { MAX_SIDE, resizeCanvas, type CanvasEdges, type Motif } from './motif';

type Props = { motif: Motif; apply: (next: Motif, removed: number) => void; close: () => void };
const labels = { top: 'Top', left: 'Left', right: 'Right', bottom: 'Bottom' };

export function CanvasSize({ motif, apply, close }: Props) {
  const [values, setValues] = useState({ top: '0', left: '0', right: '0', bottom: '0' });
  const [confirm, setConfirm] = useState(false);
  const offsets = { top: +values.top, left: +values.left, right: +values.right, bottom: +values.bottom };
  const result = Object.values(values).every(v => v.trim() !== '') && resizeCanvas(motif, offsets);
  const next = result && result.motif;
  const changed = next && (next.width !== motif.width || next.height !== motif.height ||
    next.rows.some((row, i) => row !== motif.rows[i]));
  const removed = result ? result.removed : 0;

  function control(side: keyof CanvasEdges) {
    const label = labels[side];
    const update = (value: string) => setValues({ ...values, [side]: value });
    return <div className={`edge-control edge-${side}`}>
      <label htmlFor={`edge-${side}`}>{label}</label>
      <div>
        <button type="button" aria-label={`Decrease ${side}`} onClick={() => update(String(offsets[side] - 1))}>−</button>
        <input type="number" id={`edge-${side}`} value={values[side]} required step="1"
          onFocus={e => e.target.select()} onChange={e => update(e.target.value)} />
        <button type="button" aria-label={`Increase ${side}`} onClick={() => update(String(offsets[side] + 1))}>+</button>
      </div>
    </div>;
  }

  return <>
    <Dialog title="Canvas size" close={close}>
      <form className="canvas-size" onSubmit={e => {
        e.preventDefault();
        if (!changed || !next) return;
        if (removed) setConfirm(true);
        else apply(next, 0);
      }}>
        <p>Add transparent cells with + or trim with −. Enter the change for each edge in stitches or rows.</p>
        <div className="canvas-edges">
          {control('top')}
          {control('left')}
          <div className="canvas-sample">
            {next && <div style={{ width: `${100 * Math.min(1, next.width / next.height)}%`, height: `${100 * Math.min(1, next.height / next.width)}%` }}>
              <MotifPixels grid={next} />
            </div>}
          </div>
          {control('right')}
          {control('bottom')}
        </div>
        <div className="canvas-dimensions" role="status">
          <span>Current size <strong>{motif.width} × {motif.height}</strong></span>
          <span>New size <strong>{next ? `${next.width} × ${next.height}` : '—'}</strong></span>
        </div>
        {!next && <p className="error-text">Use whole numbers and keep each side within 1–{MAX_SIDE} cells. Only existing cells can be trimmed.</p>}
        {removed > 0 && <p className="error-text">{removed} painted {removed === 1 ? 'cell is' : 'cells are'} outside the new canvas.</p>}
        <footer>
          <button type="button" className="secondary-button" onClick={close}>Cancel</button>
          <button className="primary-button" disabled={!changed}>{removed ? 'Review crop…' : 'Apply'}</button>
        </footer>
      </form>
    </Dialog>
    {confirm && next && <Dialog title="Remove painted cells?" close={() => setConfirm(false)}>
      <div className="canvas-warning">
        <p role="alert">Cropping to {next.width} × {next.height} will remove <strong>{removed} painted {removed === 1 ? 'cell' : 'cells'}</strong>.
          A copy of the current motif will be saved in Recovery.</p>
        <footer>
          <button type="button" className="secondary-button" onClick={() => setConfirm(false)}>Go back</button>
          <button type="button" className="primary-button" onClick={() => apply(next, removed)}>Crop anyway</button>
        </footer>
      </div>
    </Dialog>}
  </>;
}
