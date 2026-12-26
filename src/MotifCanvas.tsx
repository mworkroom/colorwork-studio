import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ChartGuides } from './GuideLayer';
import { labelIndices } from './chartGuides';
import { axisNumbers } from './model';
import { CLEAR, CODES, clampArea, copyArea, flood, place, rectangle, stroke, type Area, type Grid, type Point } from './motif';

export const tools = {
  pencil: 'Pencil', erase: 'Eraser', fill: 'Fill', select: 'Select',
  connected: 'Clear connected', color: 'Clear color',
};
export type Tool = keyof typeof tools;

export function MotifPixels({ grid, background }: { grid: Grid; background?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { width, height, rows, palette } = grid;
  useLayoutEffect(() => {
    const context = canvas.current!.getContext('2d')!;
    const image = context.createImageData(width, height);
    const colors = palette.map(hex => parseInt(hex.slice(1), 16));
    let p = 0;
    for (const row of rows) for (const code of row) {
      if (code !== CLEAR) {
        const rgb = colors[CODES.indexOf(code)];
        image.data[p] = rgb >> 16;
        image.data[p + 1] = (rgb >> 8) & 255;
        image.data[p + 2] = rgb & 255;
        image.data[p + 3] = 255;
      }
      p += 4;
    }
    context.putImageData(image, 0, 0);
  }, [width, height, rows, palette]);
  return <canvas ref={canvas} width={width} height={height} className="motif-pixels" style={background ? { background } : undefined} />;
}

type Props = {
  actions?: ReactNode;
  preview?: (grid: Grid) => ReactNode;
  onDraft?: (rows:string[] | null) => void;
  grid: Grid; tool: Tool; code: string; ratio: number; guides: boolean; background?: string;
  selection: Area | null; select: (a: Area | null) => void; change: (rows: string[]) => void;
};
type Drag = { id: number; start: Point; last: Point; rows: string[]; moving: Area | null; original: Area | null };

export function MotifCanvas({ grid, tool, code, ratio, guides, selection, select, change, background, actions, preview, onDraft }: Props) {
  const { width, height, rows } = grid;
  const panel = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [space, setSpace] = useState({ w: 800, h: 600 });
  useLayoutEffect(() => {
    const el = panel.current!;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight) setSpace({ w: el.clientWidth, h: el.clientHeight });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const left = 44, top = 48;
  const fit = Math.max(1, Math.min(36, Math.floor((space.w - 2 * left - 6) / width), Math.floor((space.h - 2 * top - 6) / (height * ratio))));
  const unit = zoom ?? fit;
  const rowHeight = unit * ratio;
  const w = width * unit, h = height * rowHeight;
  const fontSize = Math.min(16, Math.max(12, unit * 0.66));
  const lanes = unit < String(width).length * fontSize * .58 + 3 ? 2 : 1;
  const colNumbers = useMemo(() => axisNumbers(width, width, -1), [width]);
  const rowNumbers = useMemo(() => axisNumbers(height, height, -1), [height]);
  const shownCols = useMemo(() => {
    const spacing = Math.ceil((String(width).length * fontSize * .58 + 2) / unit);
    return spacing <= 2 ? undefined : labelIndices(colNumbers, spacing);
  }, [width, colNumbers, unit, fontSize]);
  const shownRows = useMemo(() => rowHeight >= fontSize ? undefined : labelIndices(rowNumbers, Math.ceil(fontSize / rowHeight)),
    [rowHeight, fontSize, rowNumbers]);

  function point(e: PointerEvent<HTMLDivElement>): Point {
    const box = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(width - 1, Math.floor((e.clientX - box.left) / box.width * width))),
      y: Math.max(0, Math.min(height - 1, Math.floor((e.clientY - box.top) / box.height * height))),
    };
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || drag.current) return;
    e.preventDefault();
    const p = point(e);
    setCursor(p);
    if (tool !== 'select') select(null);
    if (tool === 'fill' || tool === 'connected' || tool === 'color') {
      change(flood(rows, p, tool === 'fill' ? code : CLEAR, tool === 'color'));
      return;
    }
    const moving = tool === 'select' && selection && p.x >= selection.x && p.x < selection.x + selection.width &&
      p.y >= selection.y && p.y < selection.y + selection.height ? selection : null;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, start: p, last: p, rows, moving, original: selection };
    update(e);
  }
  function update(e: PointerEvent<HTMLDivElement>) {
    const p = point(e);
    setCursor(p);
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.moving) {
      const origin = d.moving;
      const destination = clampArea(grid, { ...origin, x: origin.x + p.x - d.start.x, y: origin.y + p.y - d.start.y });
      select(destination);
      d.rows = place(rows, copyArea(rows, origin), destination, origin);
    } else if (tool === 'select') {
      select(rectangle(d.start, p));
      return;
    } else {
      d.rows = stroke(d.rows, d.last, p, tool === 'erase' ? CLEAR : code);
    }
    d.last = p;
    setDraft(d.rows);
    onDraft?.(d.rows);
  }
  function finish(e: PointerEvent<HTMLDivElement>, cancel = false) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (!cancel) { update(e); change(d.rows); }
    else select(d.original);
    drag.current = null;
    setDraft(null);
    onDraft?.(null);
  }

  const visible = draft ? { ...grid, rows: draft } : grid;
  const editor = (
    <div className="motif-viewport" ref={panel}>
      <div className="motif-sheet" style={{ width: w + left * 2, height: h + top * 2 }}>
        <div className="motif-surface" aria-label="Motif pixels" style={{ left, top, width: w, height: h }}
          onPointerDown={start} onPointerMove={update} onPointerUp={e => finish(e)} onPointerCancel={e => finish(e, true)}
          onLostPointerCapture={e => finish(e, true)} onPointerLeave={() => setCursor(null)}>
          <MotifPixels grid={visible} background={background} />
        </div>
        <svg className="motif-overlay" width="100%" height="100%" aria-hidden="true">
          {guides && <ChartGuides {...{ colNumbers, rowNumbers, unit, rowHeight, left, top, fontSize, lanes, shownRows, shownCols }}
            grid={Math.min(unit, rowHeight) >= 4} />}
          {selection && <g fill="none" strokeWidth="2">
            {['white', '#1862ce'].map((color, i) => <rect key={color} stroke={color} strokeDasharray={i ? '5 4' : undefined}
              x={left + selection.x * unit} y={top + selection.y * rowHeight} width={selection.width * unit} height={selection.height * rowHeight} />)}
          </g>}
          {cursor && <rect x={left + cursor.x * unit} y={top + cursor.y * rowHeight} width={unit} height={rowHeight} fill="none" stroke="#3287f5" strokeWidth="2" />}
        </svg>
      </div>
    </div>
  );
  return <>
    <div className="motif-workarea">{editor}{preview?.(visible)}</div>
    <div className="motif-footer">
      <span>{cursor ? `Stitch ${width - cursor.x} · Row ${height - cursor.y}` : `${width} × ${height} · ${(width * height).toLocaleString('en-US')} cells`}</span>
      {actions}
      <div className="motif-zoom">
        <button aria-label="Zoom out" disabled={unit <= 1} onClick={() => setZoom(Math.max(1, Math.floor(unit / 1.25)))}>−</button>
        <span>{unit} px</span>
        <button aria-label="Zoom in" disabled={unit >= 64} onClick={() => setZoom(Math.min(64, Math.ceil(unit * 1.25)))}>+</button>
        <button aria-pressed={zoom === null} onClick={() => setZoom(null)}>Fit</button>
      </div>
    </div>
  </>;
}
