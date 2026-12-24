import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { ChartGuides } from './GuideLayer';
import { labelIndices } from './chartGuides';
import { MotifPixels } from './MotifCanvas';
import { frontOutline, hitLayer, layerBounds, layerHeight, maxLayerWidth, MAX_ROWS, panelCanvas, repeatedGrid, transformLayer, turnPlacement, turnRows, type Canvas, type Design, type Layer } from './scarf';
import { panelNames, rowRange, type Panel, type Section } from './workspace';
import { CLEAR, type Grid, type Motif } from './motif';
import { instructions } from './doubleKnitting';
import { placements, type PlacementBox } from './placementRepeat';
import { editPlacement, extent, members, movePlacement, unitBox } from './repeatEditing';
import { bandRange, triangleRows, type Mask } from './triangle';
import { RowDetails, SectionLines, TriangleMask } from './TriangleChart';
import { EditBar, EditPixels, type ArtworkEditor } from './ArtworkEditor';

type Point = { x: number; bottom: number };
type Zoom = number | 'width' | 'full';
export type BoardHandle = {
  inspectCopy: (row:number,x:number)=>void;
  jump: (row: number, panel: Panel, x?: number) => void;
  center: (panel: Panel) => Point | undefined;
};
type Props = {
  editor?: ArtworkEditor;
  repeatGuides: boolean;
  readOnly?: boolean; chart?: Grid; startRow?: number; outline?: string;
  design: Design; panel: Panel; selected: string | null; select: (panel: Panel, id: string | null) => void;
  update: (layer: Layer) => void; resize: (layer: Layer) => void;
  dragged: Motif | null; drop: (motif: Motif, panel: Panel, x: number, bottom: number) => void;
  single: boolean; expand: (value: boolean) => void;
  focused: boolean; folded: boolean; toggleNeck: () => void; color: (key: Section) => void;
  ref: Ref<BoardHandle>;
  openPreview: () => void;
  renderPreview: (moving: Layer | null) => ReactNode;
};

type PaneHandle = {
  center: () => Point;
  jump: (row: number, x?: number) => void;
  unit: number;
  offset: () => number;
  follow: (distance: number) => void;
  transfer: (x: number, y: number, layer: Layer) => Layer | undefined;
};

type PaneProps = Pick<Props, 'editor' | 'selected' | 'update' | 'resize' | 'dragged' | 'drop' | 'select' | 'panel' | 'readOnly' | 'chart' | 'startRow' | 'outline' | 'repeatGuides'> & {
  mask: Mask; inspectRow: (row:number)=>void;
  inspect: (text: string) => void;
  design: Canvas; ref: Ref<PaneHandle>; zoom: Zoom; knit: boolean; guides: boolean;
  compact: boolean; fullHeight: number; sync: (offset: number) => void;
  cross: (x: number, y: number, layer: Layer) => Layer | undefined;
  preview: Layer | null; setPreview: (l: Layer | null) => void;
};

const LayerImage = memo(function LayerImage({ layer, design, outline }: { layer: Layer; design: Canvas; outline?: string }) {
  const { source, edited, width, turned, flipped, inverted, backMode } = layer;
  const pixels = useMemo(() => transformLayer(layer, outline), [source, edited, width, turned, flipped, inverted, backMode, outline, layer.quarter, layer.rotatedSize]);
  const repeated = useMemo(() => !layer.copyEdits && (layer.repeat || layer.bandId) && repeatedGrid(design, layer, pixels),
    [pixels, layer.repeat, layer.x, layer.bottom, layer.bandId, layer.copyEdits, design.width, design.height, design.triangle]);
  if (layer.copyEdits) return <div className="sc-art" style={{inset:0}}><EditPixels design={design} layer={layer} grid={pixels} /></div>;
  if (repeated) return <div className="sc-art" style={{ inset: 0 }}><MotifPixels grid={repeated} /></div>;
  const { top, height } = layerBounds(design, layer);
  return <div className="sc-art" style={{ left: layer.x / design.width * 100 + '%', top: top / design.height * 100 + '%',
    width: width / design.width * 100 + '%', height: height / design.height * 100 + '%' }}>
    <MotifPixels grid={pixels} />
  </div>;
});

export function Artwork({ design, chart, outline, mask='gray' }: { design: Canvas; chart?: Grid; outline?: string; mask?:Mask }) {
  return <div className="sc-artwork" style={{ background: design.background }}>
    {chart ? <MotifPixels grid={chart} /> : design.layers.map(l => l.visible && <LayerImage key={l.id} layer={l} design={design} outline={outline} />)}
    {design.chartEdits && <EditPixels design={design} />}
    {design.triangle && <TriangleMask design={design} mask={mask} />}
  </div>;
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function RepeatGuides({ design, layer, view, unit, rowHeight }: {
  design: Canvas; layer: Layer; view: PlacementBox; unit: number; rowHeight: number;
}) {
  const tile = unitBox(design.layers, layer);
  const width = tile.width * unit, height = tile.height * rowHeight;
  const anchor = `M${tile.x * unit} ${(design.height - tile.bottom - tile.height) * rowHeight}h${width}v${height}h-${width}z`;
  // At overview scale, a box around each tiny cell would obscure the entire pattern.
  let copies = '';
  if (width >= 7 && height >= 7) {
    for (const p of placements(tile,layer.repeat,view)) {
      if (!p.col && !p.row) continue;
      copies += `M${p.x * unit} ${(design.height - p.bottom - tile.height) * rowHeight}h${width}v${height}h-${width}z`;
    }
  }
  const band = design.triangle && bandRange(design.triangle,design.height,layer.bandId);
  return <svg className="rp-guides" width="100%" height="100%" fill="none" aria-hidden="true"
    style={band ? {clipPath:'inset('+(design.height-band.last)*rowHeight+'px 0 '+band.bottom*rowHeight+'px 0)'} : undefined}>
    <path d={copies} stroke="white" strokeWidth="2.5" opacity=".68" />
    <path d={copies} stroke="#b63329" strokeWidth="1.5" strokeDasharray="5 3" />
    {layer.repeat?.group && <path d={anchor} stroke="#ce382a" strokeWidth="2.5" />}
  </svg>;
}

function Pane({ design, panel, selected, select, update, resize, dragged, drop, ref, zoom, knit, guides, readOnly, chart, inspect, startRow, outline,
  compact, fullHeight, sync, cross, preview, setPreview, repeatGuides, mask, inspectRow, editor }: PaneProps) {
  const editing = editor && editor.mode!=='layout' ? editor : undefined;
  const pointer = useRef<{id:number;left:number;top:number;unit:number;rowHeight:number} | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const scrollRow = useRef(startRow ?? 1);
  const followTarget = useRef<number | null>(null);
  const pan = useRef<{ id: number; x: number; y: number } | null>(null);
  const start = useRef<{ id: number; x: number; y: number; layer: Layer; scale: boolean } | null>(null);
  const [target, setTarget] = useState<Point | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ top: 0, height: 1 });
  const { width, height } = design;
  const [visibleBox, setVisibleBox] = useState<PlacementBox>({x:0,bottom:0,width:0,height:0});
  const dropGrid = useMemo(() => dragged && (compact && panel === 'neck'
    ? { width: dragged.height, height: dragged.width, palette: dragged.palette, rows: turnRows(dragged.rows, true) }
    : dragged), [dragged, compact, panel]);
  const left = compact && height < 1000 ? 36 : 46;
  const top = compact && panel === 'neck' && zoom === 'full' && width > 80 ? 24 : 46;
  const ratio = knit ? design.gauge.stitches / design.gauge.rows : 1;
  const fit = Math.max(.1, Math.min(32, (size.w - 2 * left - 20) / width));
  const fitHeight = Math.max(1, size.h - 2 * top - 8) / fullHeight / ratio;
  const limit = zoom === 'full' ? Math.min(fit, fitHeight) : fit;
  const unit = typeof zoom === 'number' ? zoom : limit >= 4 ? Math.floor(limit) : limit;
  const rowHeight = unit * ratio;
  const w = width * unit, h = height * rowHeight;
  let shown = editing?.draft ?? design;
  if (preview) {
    const here = (preview.section ?? 'canvas') === panel;
    const layers = design.layers.slice();
    const index = layers.findIndex(l => l.id === preview.id);
    if (here && index >= 0 && preview.repeat?.group) {
      shown = { ...design, layers: editPlacement(layers, preview) };
    } else {
      if (index >= 0) layers.splice(index, 1, ...here ? [preview] : []);
      else if (here) layers.push(preview);
      shown = { ...design, layers };
    }
  }
  const active = shown.layers.find(l => l.id === selected && l.visible);
  const mirrored=!!design.triangle && readOnly && !chart;
  const cols = useMemo(() => Array.from({ length: width }, (_, i) => mirrored?i+1:width-i), [width,mirrored]);
  const rows = useMemo(() => Array.from({ length: height }, (_, i) => height - i), [height]);
  const fontSize = Math.min(16, Math.max(12, unit * .68));
  const spacing = Math.ceil((String(width).length * fontSize * .58 + 2) / unit);
  const lanes = spacing === 2 && top >= 40 ? 2 : 1;
  const shownCols = useMemo(() => spacing > lanes ? labelIndices(cols, spacing) : undefined, [cols, spacing, lanes]);
  const alternateRows = !!chart;
  const shownRows = useMemo(() => {
    if (!alternateRows) return rowHeight < fontSize * .9 ? labelIndices(rows, Math.ceil(fontSize / rowHeight)) : undefined;
    const stride = Math.ceil(fontSize / (2 * rowHeight));
    if (stride <= 1) return undefined;
    const indices = new Set<number>();
    for (let r = rows.length - 1; r >= 0; r -= 2 * stride) {
      indices.add(r);
      if (r > 0) indices.add(r - 1);
    }
    return indices;
  }, [rows, rowHeight, fontSize, alternateRows]);

  function offset() {
    const el = viewport.current!;
    return el.scrollHeight - el.clientHeight - el.scrollTop;
  }
  function syncScroll() {
    const el = viewport.current!;
    if (!size.w || !el.clientHeight) return;
    if (hasRepeat) {
      const x = Math.max(0, Math.floor((el.scrollLeft - left) / unit));
      const bottom = Math.max(0, Math.floor((top + h - el.scrollTop - el.clientHeight) / rowHeight));
      setVisibleBox({ x, bottom, width: Math.min(width-x, Math.ceil(el.clientWidth / unit) + 2),
        height: Math.min(height-bottom, Math.ceil(el.clientHeight / rowHeight) + 2) });
    }
    const visible = Math.min(1, el.clientHeight / h);
    const position = clamp((el.scrollTop - top) / h, 0, 1 - visible);
    if (!compact) setView({ top: position, height: visible });
    if (visible < 1) scrollRow.current = (1 - position - visible / 2) * height;
  }
  const hasRepeat = design.layers.some(l => l.repeat);
  useLayoutEffect(() => {
    if (hasRepeat) syncScroll();
  }, [hasRepeat, width, left, size, unit, rowHeight]);
  function jump(row: number, x?: number) {
    const el = viewport.current!;
    scrollRow.current = row;
    el.scrollTop = top + (height - row + .5) * rowHeight - el.clientHeight / 2;
    if (x !== undefined) el.scrollLeft = left + x * unit - el.clientWidth / 2;
    syncScroll();
  }
  function at(x: number, y: number, cols: number, rows: number) {
    const rect = sheet.current!.getBoundingClientRect();
    return {
      x: clamp(Math.round((x - rect.left) / unit - cols / 2), 0, Math.max(0, width - cols)),
      bottom: clamp(Math.round((rect.bottom - y) / rowHeight - rows / 2), 0, Math.max(0, height - rows)),
    };
  }
  useImperativeHandle(ref, () => ({
    jump, unit, offset,
    center() {
      const box = viewport.current!.getBoundingClientRect();
      return at(box.left + box.width / 2, box.top + box.height / 2, 0, 0);
    },
    follow(distance) {
      const el = viewport.current!;
      el.scrollTop = el.scrollHeight - el.clientHeight - distance;
      // The follower can hit its own end first. Do not echo that clamped offset.
      followTarget.current = el.scrollTop;
    },
    transfer(x, y, layer) {
      const box = viewport.current!.getBoundingClientRect();
      if (panel === 'canvas' || x < box.left || y < box.top || x >= box.right || y >= box.bottom) return;
      const orient = layer.section === 'neck' || panel === 'neck';
      const next = orient ? turnPlacement(layer, panel === 'neck' ? height : width, panel === 'neck') : layer;
      return { ...next, section: panel, ...at(x, y, next.width, layerHeight(next)) };
    },
  }));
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
    jump(compact && panel === 'neck' ? height / 2 : scrollRow.current);
  }, [size, height, unit, rowHeight, panel, top]);
  // Opening the copy tools can reduce the viewport height after a jump.
  // Keep the inspected column visible during that second layout.
  useLayoutEffect(() => {
    if (!size.w) return;
    const el = viewport.current!;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [size.w, unit, panel]);

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button || start.current || pan.current || pointer.current!==null) return;
    const box = sheet.current!.getBoundingClientRect();
    const x = Math.floor((e.clientX - box.left) / unit);
    const y = Math.floor((e.clientY - box.top) / rowHeight);
    if (design.triangle) inspectRow(height-y);
    if (chart) {
      const code = chart.rows[y]?.[x];
      const r=design.triangle && triangleRows(design.triangle,design.gauge)[height-y-1];
      if (!code || code===CLEAR) inspect('No Stitch');
      else if (r && (x<r.from || x>=r.to)) inspect(x>=r.change && x<r.change+Math.abs(r.delta)?'Shaping':'Border');
      else inspect((r?'Pair':`Row ${height-y} · Stitch`)+` ${width-x} · A ${instructions(+code, 'A')} · B ${instructions(+code, 'B')}`);
      return;
    }
    if (editing) {
      e.preventDefault();
      // Selecting a copy can wrap the row readout and recenter the board.
      // Keep the original grid under the pointer for the entire stroke.
      pointer.current = {id:e.pointerId,left:box.left,top:box.top,unit,rowHeight};
      e.currentTarget.setPointerCapture(e.pointerId);
      editing.start({x,bottom:height-y-1},mask==='full');
      return;
    }
    const scale = (e.target as Element).classList.contains('sc-grip');
    const layer = scale ? active : hitLayer(design, x, y, mask==='full');
    if (layer || !design.triangle) select(panel, layer?.id ?? null);
    if (!layer && !readOnly) {
      const el = viewport.current!;
      pan.current = { id: e.pointerId, x: el.scrollLeft + e.clientX, y: el.scrollTop + e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (!layer || readOnly) return;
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
    if (s.scale) {
      const resized = { ...l, width: clamp(l.width + dx, 1, maxLayerWidth(l)) };
      if (l.repeat?.group) {
        const size = extent(members(design.layers, l).map(item => item.id === l.id ? resized : item));
        if (Math.max(size.width, size.height) > MAX_ROWS) return l;
      }
      return resized;
    }
    const moved = !l.repeat?.group && cross(e.clientX, e.clientY, l);
    if (moved) return moved;
    return movePlacement(design, l, dx, dy);
  }
  function cellAt(e:PointerEvent<HTMLDivElement>) {
    const origin=pointer.current!;
    return {x:clamp(Math.floor((e.clientX-origin.left)/origin.unit),0,width-1),
      bottom:clamp(height-1-Math.floor((e.clientY-origin.top)/origin.rowHeight),0,height-1)};
  }
  function stop(e: PointerEvent<HTMLDivElement>, cancel = false) {
    if (pointer.current?.id===e.pointerId) {
      if (cancel) editing?.cancel(); else editing?.finish(cellAt(e));
      pointer.current=null;
      return;
    }
    if (pan.current?.id === e.pointerId) { pan.current = null; return; }
    const s = start.current;
    const next = motion(e);
    if (!s || !next) return;
    start.current = null;
    setPreview(null);
    if (cancel) return;
    if (s.scale && s.layer.width !== next.width) resize(next);
    else if (s.layer.section !== next.section || s.layer.x !== next.x || s.layer.bottom !== next.bottom) update(next);
  }
  function dropTarget(e: DragEvent, motif: Grid) {
    return at(e.clientX, e.clientY, motif.width, motif.height);
  }
  return <div className="sc-body">
      <div className="sc-scroll" ref={viewport} aria-label={(design.triangle?'Triangle Scarf':panelNames[panel]) + ' grid'} onScroll={e => {
        syncScroll();
        if (e.currentTarget.scrollTop !== followTarget.current) sync(offset());
        followTarget.current = null;
      }}
        onDragOver={e => { if (dropGrid) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setTarget(dropTarget(e, dropGrid)); } }}
        onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setTarget(null); }}
        onDrop={e => {
          e.preventDefault();
          if (dragged && dropGrid) { const p = dropTarget(e, dropGrid); drop(dragged, panel, p.x, p.bottom); }
          setTarget(null);
        }}>
        <div className="sc-paper" style={{ width: w + left * 2, height: h + top * 2 }}>
          <div className="sc-sheet" ref={sheet} style={{ left, top, width: w, height: h, cursor:editing && editing.tool!=='move'?'crosshair':undefined }}
            onPointerDown={begin} onPointerMove={e => {
              if (pointer.current?.id===e.pointerId) { editing?.draw(cellAt(e)); return; }
              const p = pan.current;
              if (p && p.id === e.pointerId) viewport.current?.scrollTo(p.x - e.clientX, p.y - e.clientY);
              else if (start.current) setPreview(motion(e));
            }}
            onPointerUp={e => stop(e)} onPointerCancel={e => stop(e, true)} onLostPointerCapture={e => stop(e, true)}>
            <Artwork design={shown} chart={chart} outline={outline} mask={mask} />
            {editing?.box && <div className="sc-selection ae-selected" style={{left:editing.box.x*unit,
              bottom:editing.box.bottom*rowHeight,width:editing.box.width*unit,height:editing.box.height*rowHeight}} />}
            {!editing && repeatGuides && !readOnly && active?.repeat &&
              <RepeatGuides design={shown} layer={active} view={visibleBox} unit={unit} rowHeight={rowHeight} />}
            {!editing && active && <div className={`sc-selection${layerBounds(shown, active).outside ? ' invalid' : ''}`}
              style={{ left: active.x * unit, bottom: active.bottom * rowHeight, width: active.width * unit, height: layerHeight(active) * rowHeight }}>
              {!readOnly && <span className="sc-grip" title="Drag horizontally to resize" />}
            </div>}
            {dropGrid && target && <div className="sc-target" style={{ left: target.x * unit, bottom: target.bottom * rowHeight, width: dropGrid.width * unit, height: dropGrid.height * rowHeight }}>
              <MotifPixels grid={dropGrid} />
            </div>}
          </div>
          {guides && <svg className="motif-overlay" width="100%" height="100%" aria-hidden="true">
            <ChartGuides colNumbers={cols} rowNumbers={rows} unit={unit} rowHeight={rowHeight} left={left} top={top}
              alternateRows={alternateRows} mirrored={mirrored}
              fontSize={fontSize} lanes={lanes} grid={Math.min(unit, rowHeight) >= 4} shownRows={shownRows} shownCols={shownCols} />
          </svg>}
          {design.triangle && <div className="tri-overlay" style={{left,top,width:w,height:h}}>
            {mask==='hide' && <TriangleMask design={design} mask={mask} outsideOnly />}
            {guides && <SectionLines design={design} />}
          </div>}
        </div>
      </div>
      {!compact && <div className="sc-map" title="Click to navigate the chart" onClick={e => {
        const box = e.currentTarget.getBoundingClientRect();
        jump(Math.round((box.bottom - e.clientY) / box.height * height));
      }}>
        <Artwork design={shown} chart={chart} outline={outline} mask={mask} />
        <div className="sc-window" style={{ top: view.top * 100 + '%', height: view.height * 100 + '%' }} />
      </div>}
    </div>;
}

export function ScarfBoard({ design, panel, selected, select, update, resize, dragged, drop, ref, readOnly, chart, startRow, single, expand, focused, folded, toggleNeck, color, openPreview, renderPreview, repeatGuides, editor }: Props) {
  const panes = useRef<Partial<Record<Panel, PaneHandle | null>>>({});
  const [preview, setPreview] = useState<Layer | null>(null);
  const [sideZoom, setSideZoom] = useState<Zoom>(design.triangle?'full':'width');
  const [display,setMask] = useState<Mask>('gray');
  const mask = chart && display==='full' ? 'gray' : display;
  const [row,inspectRow] = useState(1);
  const [neckZoom, setNeckZoom] = useState<Zoom>('full');
  const [chartZoom, setChartZoom] = useState<Zoom>('width');
  const [zoom, setZoom] = chart ? [chartZoom, setChartZoom]
    : panel === 'neck' ? [neckZoom, setNeckZoom] : [sideZoom, setSideZoom];
  const [guides, setGuides] = useState(true);
  const [knit, setKnit] = useState(false);
  const [linked, link] = useState(true);
  // Capture the current cell size before ResizeObserver sees the wider board.
  const [fixed, setFixed] = useState<number>();
  const wasFocused = useRef(false);
  useLayoutEffect(() => {
    setFixed(focused && !wasFocused.current ? panes.current[panel]?.unit : undefined);
    wasFocused.current = focused;
  }, [focused, !!chart, single]);
  function chooseZoom(value: Zoom) {
    setFixed(undefined);
    setZoom(value);
  }
  const [go, setGo] = useState('');
  const [location,locate] = useState<Point>();
  const [inspected, inspect] = useState('');
  useLayoutEffect(() => { inspect(''); }, [chart]);
  useLayoutEffect(() => { setGo(''); }, [panel, !!chart && !design.triangle, single]);
  const { layout } = design;
  const compact = !!layout && !single;
  const panels: Panel[] = compact ? focused ? ['left', 'right'] : ['neck', 'left', 'right'] : [panel];
  const canvas = panelCanvas(design, panel, single);
  const active = canvas.layers.find(l => l.id === selected);

  function sync(from: Panel, offset: number) {
    if (from === 'left' || from === 'right') panes.current[from === 'left' ? 'right' : 'left']?.follow(offset);
  }
  useImperativeHandle(ref, () => ({
    inspectCopy(row,x) {
      const at = clamp(row,1,design.height);
      const unit=Math.max(22,panes.current.canvas?.unit ?? 1);
      if (chart && design.triangle) setSideZoom(unit);
      chooseZoom(unit);
      setMask('full');
      inspectRow(at);
      setGo(String(at));
      locate({bottom:at,x:clamp(x+.5,0,design.width)});
    },
    jump: (row, key, x) => panes.current[key]?.jump(row, x),
    center: key => panes.current[key]?.center(),
  }));
  useLayoutEffect(()=>{
    if (location) panes.current.canvas?.jump(location.bottom,location.x);
  },[location]);
  useLayoutEffect(() => {
    if (single && active) panes.current[panel]?.jump(active.bottom + layerHeight(active) / 2, active.x + active.width / 2);
  }, [panel, single]);

  function changeZoom(factor: number) {
    const base = panes.current[panel]?.unit ?? 1;
    chooseZoom(clamp(factor > 1 ? Math.ceil(base * factor) : Math.floor(base * factor), 1, 40));
  }

  function renderPane(key: Panel) {
    const local = key === panel ? canvas : panelCanvas(design, key, single);
    const outline = chart ? undefined : frontOutline(design, key);
    const hidden = compact && key === 'neck' && folded;
    const range = layout && key !== 'canvas' ? rowRange(layout, key) : null;
    const length = layout && key !== 'canvas' ? layout[key] : design.height;
    // On returning from the print view, reopen the selected motif at its local row.
    const follow = key === panel || (compact && linked && key !== 'neck' && panel !== 'neck');
    const initialRow = active && follow ? active.bottom + layerHeight(active) / 2 : startRow;
    return <section key={chart && !design.triangle ? 'combined' : key === 'neck' && single ? 'upright' : key} data-panel={key} className={`sc-pane${key === panel ? ' current' : ''}`}
      onPointerDownCapture={e => { if (panel !== key && !(e.target as Element).closest('button')) select(key, null); }}>
      {range && <div className="sc-pane-head">
        <button className="sc-activate" aria-label={`Edit ${panelNames[key]}`} aria-pressed={panel === key}
          onClick={() => select(key, null)}>
          <strong>{panelNames[key]}</strong>
          <span>{length} rows · {+(length * 10 / design.gauge.rows).toFixed(1)} cm</span>
          <span className="sc-output">PDF {range.first}–{range.last}</span>
        </button>
        {key !== 'canvas' && <button className="sc-swatch" aria-label={panelNames[key] + ' background'}
          title={`${panelNames[key]} background · ${local.background} · Edit Side A`} onClick={() => color(key)}>
          <span className="sc-color" style={{ background: local.background }} />
        </button>}
        {compact && key === 'neck' && <button className="sc-fold" aria-expanded={!folded}
          onClick={toggleNeck}>{folded ? 'Show neck' : 'Hide neck'}</button>}
        <button className="sc-expand" aria-label={single ? 'Show all sections' : `Expand ${panelNames[key]}`}
          title={single ? 'Show all sections' : 'Expand section'} onClick={() => {
            if (panel !== key) select(key, null);
            expand(!single);
            if (key === 'neck') setNeckZoom(single ? 'full' : 'width');
            else setSideZoom('width');
          }}>{single ? 'Show all' : '⤢'}</button>
      </div>}
      {!hidden && <Pane ref={handle => { panes.current[key] = handle; }} panel={key} design={local}
        {...{ selected, select, resize, dragged, drop, guides, knit, compact, preview, setPreview, readOnly, chart, inspect, outline, repeatGuides, mask, inspectRow, editor }}
        startRow={initialRow} zoom={fixed ?? (chart ? chartZoom : key === 'neck' ? neckZoom : sideZoom)}
        fullHeight={compact && key !== 'neck' ? Math.max(layout!.left, layout!.right) : local.height}
        sync={offset => { if (linked && compact) sync(key, offset); }}
        update={layer => {
          if (layer.section && layer.section !== key) select(layer.section, layer.id);
          update(layer);
        }}
        cross={(x,y,l) => {
          for (const other of panels) {
            if (other === key) continue;
            const result = panes.current[other]?.transfer(x, y, l);
            if (result) return result;
          }
        }} />}
    </section>;
  }
  return <><main className={readOnly ? 'sc-board dk-preview' : 'sc-board'}>
    <div className="sc-board-bar">
      <div className="sc-group">
        <button aria-pressed={fixed === undefined && zoom === 'width'} onClick={() => chooseZoom('width')}>Fit width</button>
        <button aria-pressed={fixed === undefined && zoom === 'full'} onClick={() => chooseZoom('full')}>Full</button>
        <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => changeZoom(.8)}>−</button>
        <button aria-label="Zoom in" disabled={zoom === 40} onClick={() => changeZoom(1.25)}>+</button>
      </div>
      {compact && <label className="motif-check"><input type="checkbox" checked={linked} onChange={e => {
        link(e.target.checked);
        const from = panel === 'right' ? 'right' : 'left';
        if (e.target.checked) sync(from, panes.current[from]?.offset() ?? 0);
      }} />Sync scroll</label>}
      {design.triangle && <select aria-label="No Stitch display" value={mask} onChange={e=>setMask(e.target.value as Mask)}>
        <option value="gray">No Stitch · Gray</option><option value="hide">Hide No Stitch</option>
        {!chart && <option value="full">Full pattern</option>}
      </select>}
      <div className="sc-group">
        <button aria-pressed={guides} onClick={() => setGuides(!guides)}>Grid</button>
        <button aria-pressed={knit} onClick={() => setKnit(!knit)}>Knit ratio</button>
        <button className="image-open" onClick={openPreview} title="Preview design and export PNG (P)" aria-keyshortcuts="P">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
          </svg>Preview
        </button>
      </div>
    </div>
    {editor && <EditBar editor={editor} />}
    <div className={compact ? folded ? 'sc-panels folded' : 'sc-panels' : 'sc-single'}>{panels.map(renderPane)}</div>
    <div className="sc-board-bar sc-bottom">
      {design.triangle ? <RowDetails design={design} active={active} index={row} mirrored={readOnly && !chart} detail={chart?inspected:undefined} /> : <span aria-live="polite">{layout && <strong>{panelNames[panel]} · </strong>}
        {active ? `Rows ${active.bottom + 1}–${active.bottom + layerHeight(active)} · ${active.width} × ${layerHeight(active)}`
          : chart ? inspected || 'Click a pair for both knitting instructions' : readOnly ? 'Select a motif to edit its back' : 'Drop a motif or click to add'}</span>}
      <form onSubmit={e => { e.preventDefault(); if (go) { panes.current[panel]?.jump(+go); inspectRow(+go); inspect(''); } }}>
        <input type="number" aria-label="Go to row" placeholder="Row" min={1} max={canvas.height} value={go} onChange={e => setGo(e.target.value)} />
        <button>Go</button>
      </form>
    </div>
  </main>{renderPreview(preview)}</>;
}
