import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Dialog } from './MotifImport';
import { designImage, imageScales, imageSize, paintDesign, type ImageFace, type ImagePlan, type ImageView } from './designImage';
import { doubleChart } from './doubleKnitting';
import type { Side } from './DoubleControls';
import type { Design } from './scarf';
import { downloadBlob, fileSafeName } from './storage';
import './designPreview.css';

type Props = {
  design: Design; back?: Design; projectName: string; side: Side;
  open: boolean; show: () => void; close: () => void;
};

function Picture({ plan, scale, background, zoom, label, canvas }: {
  plan: ImagePlan; scale: number; background: string; zoom: number; label: string;
  canvas: RefObject<HTMLCanvasElement | null>;
}) {
  useLayoutEffect(() => {
    paintDesign(canvas.current!, plan, scale, background);
  }, [plan, scale, background, canvas]);
  const { width, height } = imageSize(plan, scale);
  return <div className="image-scroll">
    <canvas ref={canvas} aria-label={label} style={{ width: `min(${zoom * 100}cqw, ${zoom * 100 * width / height}cqh)` }} />
  </div>;
}

const faces = { front: 'Side A', back: 'Side B', both: 'Both' };
const views = { worn: 'Worn', flat: 'Flat' };

export function DesignPreview({ design, back, projectName, side, open, show, close }: Props) {
  const [pinned, pin] = useState(false);
  const [layout, setLayout] = useState<ImageView>('worn');
  const [choice, setChoice] = useState<ImageFace>();
  const [knit, setKnit] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState(8);
  const [mat, setMat] = useState('transparent');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const png = useRef<HTMLCanvasElement>(null);
  const liveCanvas = useRef<HTMLCanvasElement>(null);
  const view = design.layout ? layout : 'flat';
  const face = design.doubleKnit ? choice ?? (side === 'combined' ? 'both' : side) : 'front';
  const visible = open || pinned;
  const { plan, warning } = useMemo(() => {
    if (!visible) return {};
    try {
      const needBack = face !== 'front' || (view === 'flat' && Object.values(design.layout?.swapFaces ?? {}).some(Boolean));
      const other = design.doubleKnit && needBack ? back ?? doubleChart(design).backDesign : undefined;
      return { plan: designImage(design, other, { view, face, knit }) };
    } catch (e) {
      return { warning: e instanceof Error ? e.message : 'Check the design settings.' };
    }
  }, [visible, design, back, face, view, knit]);
  if (!visible) return null;

  const scales = plan ? imageScales(plan) : [];
  const scale = scales.filter(s => s <= size).at(-1) ?? scales[0];
  const separated = !!design.triangle || view === 'worn' || face === 'both';
  const background = separated ? mat : 'transparent';
  const label = [design.name, design.layout && views[view], design.doubleKnit && (face === 'both' ? 'Side A and Side B' : faces[face])].filter(Boolean).join(' · ');
  const note = [
    face === 'both' && 'Side A on the left, Side B on the right.',
    design.triangle && 'Finished shape without chart symbols or separate I-cord.',
    view === 'flat' && design.doubleKnit && Object.values(design.layout?.swapFaces ?? {}).some(Boolean)
      && 'Flat includes the face swaps from Output sides.',
  ].filter(Boolean).join(' ');
  function dismiss() {
    setZoom(1);
    setError('');
    close();
  }
  async function download() {
    const canvas = png.current;
    if (!canvas) return;
    setSaving(true);
    setError('');
    try {
      // The modal displays the full-resolution PNG. Zoom only changes CSS.
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error();
      downloadBlob(blob, fileSafeName(`${projectName}-${label.replaceAll(' · ', '-')}`) + '.png');
    } catch {
      setError('Could not create the PNG. Try a smaller size.');
    } finally {
      setSaving(false);
    }
  }
  const faceButtons = design.doubleKnit && <div className="sc-group" role="group" aria-label="Design face">
    {(Object.keys(faces) as ImageFace[]).map(f => <button key={f} aria-pressed={face === f} onClick={() => setChoice(f)}>{faces[f]}</button>)}
  </div>;
  function picture(live: boolean) {
    return <div className="image-stage">
      {plan && scale ? <Picture plan={plan} canvas={live ? liveCanvas : png}
        scale={live ? scales.find(s => s >= 4) ?? scale : scale}
        background={background} zoom={live ? 1 : zoom} label={label} />
        : <p role="alert">{warning || 'This gauge makes the image too large. Choose Square to preview it.'}</p>}
    </div>;
  }
  return <>
    {pinned && <aside className="image-live" aria-label="Live preview">
      <div className="image-heading"><h2>Live preview</h2><button onClick={() => pin(false)} aria-label="Close live preview">×</button></div>
      {faceButtons}
      {picture(true)}
      <div className="image-caption">{design.layout ? views[view] + ' · ' : ''}{knit ? 'Knit ratio' : 'Square'}</div>
      <button className="secondary-button" onClick={show}>Preview &amp; PNG</button>
    </aside>}
    {open && <Dialog title="Design preview" close={dismiss}>
      <div className="image-controls">
        {design.layout && <div className="sc-group" role="group" aria-label="Scarf layout">
          {(Object.keys(views) as ImageView[]).map(v => <button key={v} aria-pressed={view === v} onClick={() => setLayout(v)}>{views[v]}</button>)}
        </div>}
        {faceButtons}
        <div className="sc-group" role="group" aria-label="Cell shape">
          <button aria-pressed={knit} onClick={() => setKnit(true)}>Knit ratio</button>
          <button aria-pressed={!knit} onClick={() => setKnit(false)}>Square</button>
        </div>
        <div className="sc-group" role="group" aria-label="Preview zoom">
          {[1, 2, 4].map(z => <button key={z} aria-pressed={zoom === z} onClick={() => setZoom(z)}>{z === 1 ? 'Fit' : z + '×'}</button>)}
        </div>
      </div>
      {picture(false)}
      {note && <div className="image-caption">{note}</div>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <footer className="image-footer">
        {separated && <label>Backdrop<select value={mat} onChange={e => setMat(e.target.value)}>
          <option value="transparent">Transparent</option><option value="#FFFFFF">White</option><option value="#252931">Charcoal</option>
        </select></label>}
        <label>PNG size<select disabled={!scale} value={scale ?? ''} onChange={e => setSize(+e.target.value)}>
          {plan && scales.map(s => {
            const { width, height } = imageSize(plan, s);
            return <option key={s} value={s}>{s}× · {width} × {height} px</option>;
          })}
        </select></label>
        <button className="secondary-button" onClick={() => { pin(!pinned); dismiss(); }}>{pinned ? 'Unpin preview' : 'Pin preview'}</button>
        <button className="primary-button" disabled={!scale || saving} onClick={download}>{saving ? 'Saving…' : 'Download PNG'}</button>
      </footer>
    </Dialog>}
  </>;
}
