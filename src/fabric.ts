import { CLEAR, CODES, type Gauge, type Grid } from './motif.ts';

export type FabricDirection = 'top-down' | 'bottom-up';

// Show several repeats of small motifs, but always fit at least one full motif.
export function fabricLayout(grid: Grid, gauge: Gauge, width: number, height: number, zoom: number | null) {
  const ratio = gauge.stitches / gauge.rows;
  const fit = Math.min(width / grid.width, height / (grid.height * ratio));
  const unit = zoom ?? Math.min(fit, 36, Math.max(10, fit / 3));
  return { unit, tileWidth: unit * grid.width, tileHeight: unit * ratio * grid.height };
}

// Tile coordinates are always top-left first. Only the shape within a stitch
// changes direction. Adjacent rows interlock, including across the tile seam.
export function fabricTile(grid: Grid, direction: FabricDirection, background: string | undefined, scale: number) {
  const { width, height, palette, rows } = grid;
  return stitchRaster(width, height, direction, scale, (x,y) => {
    const code = rows[y][x];
    return code === CLEAR ? background : palette[CODES.indexOf(code)];
  });
}

// Colorways may use more colors than fit in the motif alphabet. Share the
// stitch shading without forcing a whole garment through the motif format.
export function stitchRaster(width: number, height: number, direction: FabricDirection, scale: number,
  colorAt: (x:number,y:number) => string | undefined) {
  // Bound the work per edit, independently of zoom, gauge and repeat count.
  const pitch = Math.min(Math.max(8, Math.ceil(scale)), 96, Math.max(2,Math.floor(2048 / Math.max(width, height))));
  const tileWidth = width * pitch;
  const tileHeight = height * pitch;
  const pixels = new Uint8ClampedArray(tileWidth * tileHeight * 4);
  const packed = new Uint32Array(pixels.buffer);

  // Each side of the V is a sloping strand. Map the same small template
  // onto every color, with a narrow crease where two strands meet.
  const offsets = new Int32Array(pitch * pitch);
  const light = new Float32Array(offsets.length);
  for (let x = 0; x < pitch; x++) {
    const side = Math.abs((x + .5) * 2 / pitch - 1);
    const slope = .5 - side + .075 * Math.sin(Math.PI * side);
    const shift = Math.round(pitch * slope) * (direction === 'bottom-up' ? 1 : -1);
    const ends = Math.min(1, Math.min(side, 1 - side) * 9);
    for (let y = 0; y < pitch; y++) {
      const i = x * pitch + y;
      const round = Math.sin(Math.PI * (y + .5) / pitch);
      offsets[i] = (y + shift) * tileWidth + x;
      light[i] = .52 + .48 * Math.sqrt(round * ends);
    }
  }
  // Shade each yarn once, then copy whole RGBA pixels during pencil drags.
  const stamps = new Map<string, Uint32Array>();
  function stampFor(code: string | undefined) {
    if (!code) return;
    const cached = stamps.get(code);
    if (cached) return cached;
    const rgb = parseInt(code.slice(1),16);
    const rgba = new Uint8ClampedArray(light.length * 4);
    const r = rgb >> 16, g = rgb >> 8 & 255, b = rgb & 255;
    for (let i = 0; i < light.length; i++) {
      const shade = light[i];
      const shine = Math.max(0, (shade - .86) * 110);
      rgba[i * 4] = r * shade + shine;
      rgba[i * 4 + 1] = g * shade + shine;
      rgba[i * 4 + 2] = b * shade + shine;
      rgba[i * 4 + 3] = 255;
    }
    const stamp = new Uint32Array(rgba.buffer);
    stamps.set(code, stamp);
    return stamp;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const stamp = stampFor(colorAt(x,y));
      if (!stamp) continue;
      const start = (y * tileWidth + x) * pitch;
      for (let i = 0; i < offsets.length; i++) {
        let p = start + offsets[i];
        if (p < 0) p += packed.length;
        if (p >= packed.length) p -= packed.length;
        packed[p] = stamp[i];
      }
    }
  }
  return { pixels, width: tileWidth, height: tileHeight };
}
