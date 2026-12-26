import { useLayoutEffect, useRef, useState } from 'react';
import { fabricLayout, fabricTile, type FabricDirection } from './fabric';
import type { Gauge, Grid } from './motif';
import './fabric.css';

type Props = {
  grid: Grid; gauge: Gauge; background?: string;
  direction: FabricDirection; setDirection: (value: FabricDirection) => void;
};

export function FabricPreview({ grid, gauge, background, direction, setDirection }: Props) {
  const [outline, setOutline] = useState(false);
  const [zoom, setZoom] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const { width, height } = size;
  const { unit, tileWidth, tileHeight } = fabricLayout(grid, gauge, width, height, zoom);
  const { width: cols, height: rows, rows: cells, palette } = grid;

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.width && contentRect.height) setSize(contentRect);
    });
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const view = viewport.current!;
    const target = canvas.current!;
    const dpr = Math.min(2, window.devicePixelRatio);
    const tile = fabricTile({ width: cols, height: rows, rows: cells, palette }, direction, background,
      Math.max(tileWidth / cols, tileHeight / rows) * dpr * 2);
    const source = document.createElement('canvas');
    source.width = tile.width;
    source.height = tile.height;
    source.getContext('2d')!.putImageData(new ImageData(tile.pixels, tile.width, tile.height), 0, 0);
    // Only the viewport needs a backing store, even for large, zoomed charts.
    target.width = Math.round(width * dpr);
    target.height = Math.round(height * dpr);
    const ctx = target.getContext('2d')!;
    const pattern = ctx.createPattern(source, 'repeat')!;
    pattern.setTransform(new DOMMatrix().scale(tileWidth / tile.width, tileHeight / tile.height));
    ctx.imageSmoothingQuality = 'high';
    function paint() {
      const x = Math.max(0, (width - tileWidth) / 2) - view.scrollLeft;
      const y = Math.max(0, (height - tileHeight) / 2) - view.scrollTop;
      ctx.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr);
      ctx.clearRect(-x, -y, width, height);
      ctx.fillStyle = pattern;
      ctx.fillRect(-x, -y, width, height);
      if (outline) {
        ctx.strokeStyle = '#192431';
        ctx.lineWidth = 3;
        ctx.strokeRect(0, 0, tileWidth, tileHeight);
        ctx.strokeStyle = '#ffcf57';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, tileWidth, tileHeight);
      }
    }
    paint();
    view.addEventListener('scroll', paint);
    return () => view.removeEventListener('scroll', paint);
  }, [cols, rows, cells, palette, direction, background, tileWidth, tileHeight, width, height, outline]);

  return <section className="fabric" aria-label="Fabric preview">
    <div className="fabric-bar">
      <strong>Fabric</strong>
      <div className="segmented" role="group" aria-label="Stitch direction">
        {(['top-down', 'bottom-up'] as const).map(value =>
          <button key={value} className={direction === value ? 'active' : ''} aria-pressed={direction === value}
            onClick={() => setDirection(value)}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d={value === 'top-down' ? 'M3 15 Q5 7 9 3 Q13 7 15 15' : 'M3 3 Q5 11 9 15 Q13 11 15 3'}
                stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
            </svg>
            {value === 'top-down' ? 'Top-down' : 'Bottom-up'}
          </button>)}
      </div>
    </div>
    <div className="fabric-window" ref={viewport}>
      <div style={{ width: Math.max(width, tileWidth), height: Math.max(height, tileHeight) }}>
        <canvas ref={canvas} aria-label={`Repeated ${direction} fabric, ${cols} stitches by ${rows} rows per repeat`}
          style={{ width, height }} />
      </div>
    </div>
    <div className="fabric-bar">
      <label className="motif-check"><input type="checkbox" checked={outline}
        onChange={e => setOutline(e.target.checked)} />Outline repeat</label>
      <div className="motif-zoom">
        <button aria-label="Zoom out fabric" disabled={unit <= 2}
          onClick={() => setZoom(Math.max(2, Math.floor(unit / 1.4)))}>−</button>
        <button aria-label="Zoom in fabric" disabled={unit >= 64}
          onClick={() => setZoom(Math.min(64, Math.max(4, Math.ceil(unit * 1.4))))}>+</button>
        <button aria-label="Fit fabric" aria-pressed={zoom === null} onClick={() => setZoom(null)}>Fit</button>
      </div>
    </div>
  </section>;
}
