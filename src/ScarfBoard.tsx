import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent, type Ref } from 'react';
import { ChartGuides } from './GuideLayer';
import { labelIndices } from './chartGuides';
import { MotifPixels } from './MotifCanvas';
import { layerBounds, layerHeight, maxLayerWidth, transformLayer, type Design, type Layer } from './scarf';
import type { Motif } from './motif';

export type BoardHandle = { jump: (row: number) => void; center: () => number };
type Props = {
  design: Design; selected: string | null; select: (id: string | null) => void;
  update: (layer: Layer) => void; resize: (layer: Layer) => void;
  dragged: Motif | null; drop: (motif: Motif, x: number, bottom: number) => void;
  ref: Ref<BoardHandle>;
};

const LayerImage = memo(function LayerImage({ layer, design }: { layer: Layer; design: Design }) {
  const { source, edited, width, turned, flipped, inverted } = layer;
  const pixels = useMemo(() => transformLayer(layer), [source, edited, width, turned, flipped, inverted]);
  const { top, height } = layerBounds(design, layer);
  return <div className="sc-art" style={{ left: layer.x / design.width * 100 + '%', top: top / design.height * 100 + '%',
    width: width / design.width * 100 + '%', height: height / design.height * 100 + '%' }}>
    <MotifPixels grid={pixels} />
  </div>;
});

function Artwork({ design }: { design: Design }) {
  return <div className="sc-artwork" style={{ background: design.background }}>
    {design.layers.map(l => l.visible && <LayerImage key={l.id} layer={l} design={design} />)}
  </div>;
}

function hitTest(d: Design, x: number, y: number) {
  for (let i = d.layers.length - 1; i >= 0; i--) {
    const l = d.layers[i];
    const { top, height } = layerBounds(d, l);
    if (!l.visible || x < l.x || x >= l.x + l.width || y < top || y >= top + height) continue;
    if (transformLayer(l).rows[y - top][x - l.x] !== '.') return l;
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const left = 46, top = 46;

export function ScarfBoard({ design, selected, select, update, resize, dragged, drop, ref }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const scrollRow = useRef(1);
  const start = useRef<{ id: number; x: number; y: number; layer: Layer; scale: boolean } | null>(null);
  const [preview, setPreview] = useState<Layer | null>(null);
  const [target, setTarget] = useState<{ x: number; bottom: number } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ top: 0, height: 1 });
  const [zoom, setZoom] = useState<number | 'width' | 'full'>('width');
  const [guides, setGuides] = useState(true);
  const [knit, setKnit] = useState(false);
  const [go, setGo] = useState('');
  const { width, height } = design;
  const ratio = knit ? design.gauge.stitches / design.gauge.rows : 1;
  const fit = Math.max(1, Math.min(32, Math.floor((size.w - 2 * left - 20) / width)));
  const unit = zoom === 'width' ? fit : zoom === 'full' ? Math.min(fit, Math.max(1, size.h - 2 * top - 8) / height / ratio) : zoom;
  const rowHeight = unit * ratio;
  const w = width * unit, h = height * rowHeight;
  const shown = preview ? { ...design, layers: design.layers.map(l => l.id === preview.id ? preview : l) } : design;
  const active = shown.layers.find(l => l.id === selected && l.visible);
  const cols = useMemo(() => Array.from({ length: width }, (_, i) => width - i), [width]);
  const rows = useMemo(() => Array.from({ length: height }, (_, i) => height - i), [height]);
  const fontSize = Math.min(16, Math.max(12, unit * .68));
  const spacing = Math.ceil((String(width).length * fontSize * .58 + 2) / unit);
  const shownCols = useMemo(() => spacing > 2 ? labelIndices(cols, spacing) : undefined, [cols, spacing]);
  // At fit width, 12px digits fit an 11px row without skipping odd rows.
  const shownRows = useMemo(() => rowHeight < fontSize * .9 ? labelIndices(rows, Math.ceil(fontSize / rowHeight)) : undefined, [rows, rowHeight, fontSize]);

  function syncScroll() {
    const el = viewport.current!;
    if (!size.w || !el.clientHeight) return;
    const visible = Math.min(1, el.clientHeight / h);
    const offset = clamp((el.scrollTop - top) / h, 0, 1 - visible);
    setView({ top: offset, height: visible });
    if (visible < 1) scrollRow.current = (1 - offset - visible / 2) * height;
  }
  function jump(row: number) {
    const el = viewport.current!;
    scrollRow.current = row;
    el.scrollTop = top + (height - row + .5) * rowHeight - el.clientHeight / 2;
    syncScroll();
  }
  useImperativeHandle(ref, () => ({ jump, center: () => Math.round(scrollRow.current) }));
  useLayoutEffect(() => {
    const el = viewport.current!;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth > 0) setSize({ w: el.offsetWidth, h: el.offsetHeight });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!size.w) return;
    jump(scrollRow.current);
    const el = viewport.current!;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [size, height, unit, rowHeight]);

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button || start.current) return;
    const box = sheet.current!.getBoundingClientRect();
    const scale = (e.target as Element).classList.contains('sc-grip');
    const layer = scale ? active : hitTest(design, Math.floor((e.clientX - box.left) / unit), Math.floor((e.clientY - box.top) / rowHeight));
    select(layer?.id ?? null);
    if (!layer) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, layer, scale };
  }
  function motion(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || e.pointerId !== s.id) return null;
    const dx = Math.round((e.clientX - s.x) / unit);
    const dy = Math.round((s.y - e.clientY) / rowHeight);
    const l = s.layer;
    if (s.scale) return { ...l, width: clamp(l.width + dx, 1, maxLayerWidth(l)) };
    return { ...l, x: clamp(l.x + dx, 1 - l.width, width - 1), bottom: clamp(l.bottom + dy, 1 - layerHeight(l), height - 1) };
  }
  function stop(e: PointerEvent<HTMLDivElement>, cancel = false) {
    const s = start.current;
    const next = motion(e);
    if (!s || !next) return;
    start.current = null;
    setPreview(null);
    if (cancel) return;
    if (s.scale && s.layer.width !== next.width) resize(next);
    else if (s.layer.x !== next.x || s.layer.bottom !== next.bottom) update(next);
  }
  function dropTarget(e: DragEvent, motif: Motif) {
    const rect = sheet.current!.getBoundingClientRect();
    const x = Math.round((e.clientX - rect.left) / unit - motif.width / 2);
    const bottom = Math.round((rect.bottom - e.clientY) / rowHeight - motif.height / 2);
    return { x: clamp(x, 0, Math.max(0, width - motif.width)), bottom: clamp(bottom, 0, Math.max(0, height - motif.height)) };
  }
  return <main className="sc-board">
    <div className="sc-board-bar">
      <div className="sc-group">
        <button aria-pressed={zoom === 'width'} onClick={() => setZoom('width')}>Fit width</button>
        <button aria-pressed={zoom === 'full'} onClick={() => setZoom('full')}>Full</button>
        <button aria-label="Zoom out" disabled={unit <= 1} onClick={() => setZoom(Math.max(1, Math.floor(unit * .8)))}>−</button>
        <button aria-label="Zoom in" disabled={unit >= 40} onClick={() => setZoom(Math.min(40, Math.max(2, Math.ceil(unit * 1.25))))}>+</button>
      </div>
      <div className="sc-group">
        <button aria-pressed={guides} onClick={() => setGuides(!guides)}>Grid</button>
        <button aria-pressed={knit} onClick={() => setKnit(!knit)}>Knit ratio</button>
      </div>
    </div>
    <div className="sc-body">
      <div className="sc-scroll" ref={viewport} onScroll={syncScroll}
        onDragOver={e => { if (dragged) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setTarget(dropTarget(e, dragged)); } }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTarget(null); }}
        onDrop={e => {
          e.preventDefault();
          if (dragged) { const p = dropTarget(e, dragged); drop(dragged, p.x, p.bottom); }
          setTarget(null);
        }}>
        <div className="sc-paper" style={{ width: w + left * 2, height: h + top * 2 }}>
          <div className="sc-sheet" ref={sheet} style={{ left, top, width: w, height: h }}
            onPointerDown={begin} onPointerMove={e => { if (start.current) setPreview(motion(e)); }}
            onPointerUp={e => stop(e)} onPointerCancel={e => stop(e, true)} onLostPointerCapture={e => stop(e, true)}>
            <Artwork design={shown} />
            {active && <div className={`sc-selection${layerBounds(shown, active).outside ? ' invalid' : ''}`}
              style={{ left: active.x * unit, bottom: active.bottom * rowHeight, width: active.width * unit, height: layerHeight(active) * rowHeight }}>
              <span className="sc-grip" title="Drag horizontally to resize" />
            </div>}
            {dragged && target && <div className="sc-target" style={{ left: target.x * unit, bottom: target.bottom * rowHeight, width: dragged.width * unit, height: dragged.height * rowHeight }}>
              <MotifPixels grid={dragged} />
            </div>}
          </div>
          {guides && <svg className="motif-overlay" width="100%" height="100%" aria-hidden="true">
            <ChartGuides colNumbers={cols} rowNumbers={rows} unit={unit} rowHeight={rowHeight} left={left} top={top}
              fontSize={fontSize} lanes={spacing === 2 ? 2 : 1} grid={Math.min(unit, rowHeight) >= 4} shownRows={shownRows} shownCols={shownCols} />
          </svg>}
        </div>
      </div>
      <div className="sc-map" title="Click to navigate the scarf" onClick={e => {
        const box = e.currentTarget.getBoundingClientRect();
        jump(Math.round((box.bottom - e.clientY) / box.height * height));
      }}>
        <Artwork design={shown} />
        <div className="sc-window" style={{ top: view.top * 100 + '%', height: view.height * 100 + '%' }} />
      </div>
    </div>
    <div className="sc-board-bar sc-bottom">
      <span>{active ? `Rows ${active.bottom + 1}–${active.bottom + layerHeight(active)} · ${active.width} × ${layerHeight(active)}` : 'Drop a motif or click to add'}</span>
      <form onSubmit={e => { e.preventDefault(); if (go) jump(+go); }}>
        <input type="number" aria-label="Go to row" placeholder="Row" min={1} max={height} value={go} onChange={e => setGo(e.target.value)} />
        <button>Go</button>
      </form>
    </div>
  </main>;
}
