export const CODES = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
export const CLEAR = '.';
export const MAX_SIDE = 512;
export const defaultGauge = { stitches: 32, rows: 44 };
export type Gauge = typeof defaultGauge;
export type Grid = { width: number; height: number; palette: string[]; rows: string[] };
export type Motif = Grid & {
  format: 'colorwork-motif'; version: 1; id: string; name: string; updatedAt: number;
  origin: 'top-left'; rowOrder: 'top-to-bottom'; columnOrder: 'left-to-right';
  sourceGauge: Gauge; gauge: Gauge; sourceImage?: string;
};
export type Point = { x: number; y: number };
export type Area = Point & { width: number; height: number };

export function validSize(width: number, height: number) {
  return [width, height].every(n => Number.isInteger(n) && n >= 1 && n <= MAX_SIDE);
}

export function validGauge(g: Gauge) {
  return !!g && [g.stitches, g.rows].every(n => Number.isFinite(n) && n >= 1 && n <= 999);
}

export function blankGrid(width: number, height: number): Grid {
  if (!validSize(width, height)) throw new Error(`Use 1–${MAX_SIDE} stitches and rows.`);
  return { width, height, palette: ['#000000', '#FFFFFF'], rows: Array(height).fill(CLEAR.repeat(width)) };
}

export type CanvasEdges = Record<'top' | 'left' | 'right' | 'bottom', number>;

// Negative offsets crop the original edges. Count each lost cell once, even at corners.
export function resizeCanvas(motif: Motif, edges: CanvasEdges) {
  const { left, right, top, bottom } = edges;
  const width = motif.width + left + right, height = motif.height + top + bottom;
  if (!validSize(width, height) || !Object.values(edges).every(Number.isInteger) ||
      left < -motif.width || right < -motif.width || top < -motif.height || bottom < -motif.height) return null;
  const blank = CLEAR.repeat(width);
  const rows = Array<string>(height).fill(blank);
  let removed = 0;
  for (let y = 0; y < motif.height; y++) {
    const line = motif.rows[y], dest = y + top;
    const keep = dest >= 0 && dest < height;
    for (let x = 0; x < line.length; x++) {
      if (line[x] !== CLEAR && (!keep || x + left < 0 || x + left >= width)) removed++;
    }
    if (keep) {
      const middle = line.slice(Math.max(0, -left), Math.min(motif.width, width - left));
      rows[dest] = blank.slice(0, Math.max(0, left)) + middle + blank.slice(0, Math.max(0, right));
    }
  }
  return { motif: { ...motif, width, height, rows }, removed };
}

export function transparentEdges(rows: string[]): CanvasEdges | null {
  let left = rows[0].length, right = -1, top = rows.length, bottom = -1;
  rows.forEach((row, y) => {
    const start = row.search(/[^.]/);
    if (start < 0) return;
    top = Math.min(top, y);
    bottom = y;
    left = Math.min(left, start);
    let end = row.length - 1;
    while (row[end] === CLEAR) end--;
    right = Math.max(right, end);
  });
  if (right < 0) return null;
  const edges = { left: -left, top: -top, right: right + 1 - rows[0].length, bottom: bottom + 1 - rows.length };
  return Object.values(edges).some(Boolean) ? edges : null;
}

export function createMotif(grid: Grid, name: string, gauge = defaultGauge): Motif {
  return {
    format: 'colorwork-motif', version: 1, id: crypto.randomUUID(), name: name.trim() || 'Untitled motif',
    origin: 'top-left', rowOrder: 'top-to-bottom', columnOrder: 'left-to-right',
    width: grid.width, height: grid.height, palette: grid.palette, rows: grid.rows,
    sourceGauge: { ...gauge }, gauge: { ...gauge }, updatedAt: Date.now(),
  };
}

export function readMotif(input: unknown): Motif {
  if (!input || typeof input !== 'object') throw new Error('Expected a motif JSON object.');
  const m = input as Partial<Omit<Motif, 'format'>> & { format?: string };
  if (m.format !== 'colorwork-motif-test' && m.format !== 'colorwork-motif') {
    throw new Error('Expected colorwork-motif or colorwork-motif-test. Open project backups in Recolor → Projects.');
  }
  if (m.version !== 1) throw new Error('Unsupported motif version. Use version 1.');
  if (m.origin !== 'top-left' || m.rowOrder !== 'top-to-bottom' || m.columnOrder !== 'left-to-right')
    throw new Error('Use top-left origin, top-to-bottom rows and left-to-right columns.');
  const { width, height, palette, rows, name } = m;
  if (!width || !height || !validSize(width, height)) throw new Error(`Width and height must each be 1–${MAX_SIDE}.`);
  if (typeof name !== 'string' || !name.trim()) throw new Error('A motif name is required.');
  if (!Array.isArray(palette) || !palette.length || palette.length > CODES.length ||
    !palette.every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)))
    throw new Error('Use 1–64 palette colors in #RRGGBB format.');
  if (!Array.isArray(rows) || rows.length !== height) throw new Error(`Expected ${height} rows.`);
  const symbols = CODES.slice(0, palette.length) + CLEAR;
  rows.forEach((line, i) => {
    if (typeof line !== 'string' || line.length !== width) throw new Error(`Row ${i + 1} from the top must contain ${width} cells.`);
    if ([...line].some(code => !symbols.includes(code))) throw new Error(`Row ${i + 1} from the top has an unknown color code.`);
  });
  const result = createMotif({ width, height, palette, rows }, name);
  if (m.format === 'colorwork-motif-test') return result;
  if (typeof m.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(m.id) || !Number.isSafeInteger(m.updatedAt))
    throw new Error('Missing or invalid motif ID or save time.');
  if (!m.sourceGauge || !validGauge(m.sourceGauge) || !m.gauge || !validGauge(m.gauge))
    throw new Error('Invalid gauge. Use positive stitches and rows per 10 cm.');
  if (m.sourceImage !== undefined && (typeof m.sourceImage !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(m.sourceImage)))
    throw new Error('Invalid attached PNG.');
  return { ...result, id: m.id, updatedAt: m.updatedAt!, sourceGauge: m.sourceGauge, gauge: m.gauge, sourceImage: m.sourceImage };
}

export function colorCounts(rows: string[]) {
  const counts = new Map<string, number>();
  for (const line of rows) for (const c of line) counts.set(c, (counts.get(c) || 0) + 1);
  return counts;
}

// Every color transition must lie on a block edge. The common divisors
// of all edge coordinates are exactly the lossless square block sizes.
function gcd(a: number, b: number) {
  while (b) [a, b] = [b, a % b];
  return a;
}

export function inspectPixels(width: number, height: number, data: Uint8ClampedArray) {
  const palette: string[] = [];
  const codes = new Map<number, number>();
  const pixels = new Uint8Array(width * height);
  let step = gcd(width, height);
  for (let i = 0; i < pixels.length; i++) {
    const p = 4 * i;
    if (data[p + 3] !== 255 && data[p + 3] !== 0) throw new Error('Semi-transparent pixels found. Use a PNG with solid colors and fully transparent cells.');
    if (!data[p + 3]) pixels[i] = 255;
    else {
      const rgb = data[p] * 65536 + data[p + 1] * 256 + data[p + 2];
      let index = codes.get(rgb);
      if (index === undefined) {
        if (palette.length === CODES.length) throw new Error('Over 64 colors. Use a clean pixel PNG without numbers, grid lines or smoothing.');
        index = palette.length;
        codes.set(rgb, index);
        palette.push('#' + rgb.toString(16).padStart(6, '0').toUpperCase());
      }
      pixels[i] = index;
    }
    if (step > 1 && i % width && pixels[i - 1] !== pixels[i]) step = gcd(step, i % width);
    if (step > 1 && i >= width && pixels[i - width] !== pixels[i]) step = gcd(step, Math.floor(i / width));
  }
  const scales: number[] = [];
  for (let s = step; s >= 1; s--) if (step % s === 0 && validSize(width / s, height / s)) scales.push(s);
  if (!scales.length) throw new Error(`No exact grid fits ${MAX_SIDE} × ${MAX_SIDE}. Check for borders, numbers or smoothing.`);
  const defaultScale = scales.includes(1) && (width === step || height === step) ? 1 : scales[0];
  function restore(scale: number): Grid {
    if (!scales.includes(scale)) throw new Error('This scale would lose pixel data.');
    const rows: string[] = [];
    for (let y = 0; y < height; y += scale) {
      let row = '';
      for (let x = 0; x < width; x += scale) row += CODES[pixels[y * width + x]] ?? CLEAR;
      rows.push(row);
    }
    return { width: width / scale, height: height / scale, rows, palette: palette.length ? palette : ['#000000', '#FFFFFF'] };
  }
  return { width, height, scales, defaultScale, restore };
}

export function rectangle(a: Point, b: Point): Area {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) + 1, height: Math.abs(a.y - b.y) + 1 };
}

export function stroke(rows: string[], from: Point, to: Point, code: string) {
  const result = rows.slice();
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y), 1);
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(from.x + (to.x - from.x) * i / steps);
    const y = Math.round(from.y + (to.y - from.y) * i / steps);
    const row = result[y];
    if (row[x] !== code) result[y] = row.slice(0, x) + code + row.slice(x + 1);
  }
  return result;
}

export function flood(rows: string[], start: Point, code: string, all = false) {
  const original = rows[start.y][start.x];
  if (original === code) return rows;
  if (all) return rows.map(line => line.replaceAll(original, code));
  const cells = rows.map(row => [...row]);
  const stack = [start];
  while (stack.length) {
    const { x, y } = stack.pop()!;
    if (cells[y]?.[x] !== original) continue;
    cells[y][x] = code;
    stack.push({ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 });
  }
  return cells.map(row => row.join(''));
}

export function copyArea(rows: string[], area: Area) {
  return rows.slice(area.y, area.y + area.height).map(line => line.slice(area.x, area.x + area.width));
}

export type FlipDirection = 'horizontal' | 'vertical';

export function flipPixels(rows: string[], direction: FlipDirection, selection: Area | null = null) {
  const patch = selection ? copyArea(rows, selection) : rows;
  const flipped = direction === 'horizontal'
    ? patch.map(line => [...line].reverse().join(''))
    : patch.slice().reverse();
  // Clear the old rectangle so transparent cells replace their previous contents.
  return selection ? place(rows, flipped, selection, selection) : flipped;
}

export function place(rows: string[], patch: string[], destination: Point, cut?: Area) {
  const result = rows.slice();
  if (cut) for (let i = cut.y; i < cut.y + cut.height; i++) {
    result[i] = result[i].slice(0, cut.x) + CLEAR.repeat(cut.width) + result[i].slice(cut.x + cut.width);
  }
  patch.forEach((line, i) => {
    const y = destination.y + i;
    const row = result[y];
    const data = [...line].map((code, j) => code === CLEAR ? row[destination.x + j] : code).join('');
    result[y] = row.slice(0, destination.x) + data + row.slice(destination.x + line.length);
  });
  return result;
}

export function clampArea(grid: Grid, area: Area): Area {
  return { ...area, x: Math.max(0, Math.min(grid.width - area.width, area.x)), y: Math.max(0, Math.min(grid.height - area.height, area.y)) };
}
