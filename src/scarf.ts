import { CLEAR, CODES, MAX_SIDE, defaultGauge, readMotif, validGauge, type Gauge, type Grid, type Motif } from './motif.ts';

export const MAX_WIDTH = 256;
export const MAX_ROWS = 4096;
export const PAGE_ROWS = 96;

export interface Layer {
  id: string;
  source: Motif;
  // Offsets from the left and bottom edges. Rows inside a grid run top to bottom.
  x: number;
  bottom: number;
  width: number;
  turned: boolean;
  flipped: boolean;
  inverted: boolean;
  visible: boolean;
  edited?: Grid;
}
export type Design = {
  id: string; name: string; width: number; height: number; gauge: Gauge;
  background: string; minCm: number; maxCm: number; layers: Layer[];
};
export type Scarf = {
  format: 'colorwork-scarf'; version: 1; id: string; name: string; updatedAt: number;
  designs: Design[]; activeId: string;
};

export function newScarf(name = 'Untitled scarf'): Scarf {
  const design: Design = {
    id: crypto.randomUUID(), name: 'Design A', width: 50, height: 836, gauge: { ...defaultGauge },
    background: '#000000', minCm: 180, maxCm: 200, layers: [],
  };
  return { format: 'colorwork-scarf', version: 1, id: crypto.randomUUID(), name, updatedAt: Date.now(),
    designs: [design], activeId: design.id };
}

export function currentDesign(project: Scarf) {
  return project.designs.find(d => d.id === project.activeId)!;
}

export function updateDesign(project: Scarf, design: Design) {
  return { ...project, designs: project.designs.map(d => d.id === design.id ? design : d) };
}

export function duplicateDesign(project: Scarf, name: string) {
  const design = { ...currentDesign(project), id: crypto.randomUUID(), name };
  design.layers = design.layers.map(layer => ({ ...layer, id: crypto.randomUUID() }));
  return { ...project, designs: [...project.designs, design], activeId: design.id };
}

export function measures(d: Design) {
  const min = Math.ceil(d.minCm * d.gauge.rows / 10);
  const max = Math.floor(d.maxCm * d.gauge.rows / 10);
  return {
    cm: `${(d.width * 10 / d.gauge.stitches).toFixed(1)} × ${(d.height * 10 / d.gauge.rows).toFixed(1)} cm`,
    delta: d.height < min ? d.height - min : d.height > max ? d.height - max : 0,
  };
}

export function newLayer(motif: Motif, x: number, bottom: number): Layer {
  // Keep the exact saved pixels, without duplicating a potentially large PNG.
  const source = { ...motif, sourceImage: undefined };
  return { id: crypto.randomUUID(), source, x, bottom, width: motif.width,
    turned: false, flipped: false, inverted: false, visible: true };
}

export function layerHeight(layer: Layer, width = layer.width) {
  const grid = layer.edited ?? layer.source;
  return Math.max(1, Math.round(width * grid.height / grid.width));
}

export function maxLayerWidth(layer: Layer) {
  const grid = layer.edited ?? layer.source;
  return Math.min(MAX_SIDE, Math.floor(MAX_SIDE * grid.width / grid.height));
}

export function layerBounds(d: Design, l: Layer) {
  const height = layerHeight(l);
  const top = d.height - l.bottom - height;
  const right = d.width - l.x - l.width;
  return { top, right, height, outside: Math.min(l.x, l.bottom, top, right) < 0 };
}

export function layerWarning(d: Design, l: Layer) {
  const bounds = layerBounds(d, l);
  if (l.width > d.width) return `${l.width - d.width} stitches too wide`;
  if (bounds.height > d.height) return `${bounds.height - d.height} rows too tall`;
  if (bounds.outside) return 'Outside the scarf';
  return '';
}

export function transformLayer(layer: Layer): Grid {
  const grid = layer.edited ?? layer.source;
  const { width, turned, flipped, inverted } = layer;
  const height = layerHeight(layer);
  const palette = grid.palette.slice();
  if (inverted) {
    if (palette.length === 1) palette[0] = palette[0].toUpperCase() === '#FFFFFF' ? '#000000' : '#FFFFFF';
    else [palette[0], palette[1]] = [palette[1], palette[0]];
  }
  if (width === grid.width && !turned && !flipped) return { ...grid, palette };
  // Sample cell centers from the pinned grid, never from a previous resize.
  const rows = Array.from({ length: height }, (_, r) => {
    const y = Math.floor(((turned ? height - 1 - r : r) + .5) * grid.height / height);
    let line = '';
    for (let c = 0; c < width; c++) {
      const x = Math.floor(((flipped !== turned ? width - 1 - c : c) + .5) * grid.width / width);
      line += grid.rows[y][x];
    }
    return line;
  });
  return { width, height, palette, rows };
}

// Both the preview and PDF use the same bottom-to-top composition.
export function compose(d: Design) {
  const result = Array.from({ length: d.height }, () => Array<string>(d.width).fill(d.background));
  for (const layer of d.layers) {
    if (!layer.visible) continue;
    const { top, outside } = layerBounds(d, layer);
    if (outside) throw new Error(`${layer.source.name} — ${layerWarning(d, layer)}. Move, resize or hide it first.`);
    const grid = transformLayer(layer);
    grid.rows.forEach((row, r) => {
      for (let c = 0; c < grid.width; c++) {
        if (row[c] !== CLEAR) result[top + r][layer.x + c] = grid.palette[CODES.indexOf(row[c])];
      }
    });
  }
  return result;
}

export function splitPages(height: number) {
  return Array.from({ length: Math.ceil(height / PAGE_ROWS) }, (_, i) => ({
    first: i * PAGE_ROWS + 1, last: Math.min(height, (i + 1) * PAGE_ROWS),
  }));
}

const integer = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
const isId = (value: string) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const named = (value: string) => typeof value === 'string' && value.trim().length > 0;

export function validDesign(d: Design) {
  return named(d.name) && integer(d.width, 1, MAX_WIDTH) && integer(d.height, 1, MAX_ROWS)
    && validGauge(d.gauge) && Number.isFinite(d.minCm) && d.minCm > 0 && Number.isFinite(d.maxCm)
    && d.maxCm >= d.minCm && typeof d.background === 'string' && /^#[0-9a-f]{6}$/i.test(d.background);
}

export function readScarf(input: unknown): Scarf {
  const p = input as Scarf;
  if (!p || p.format !== 'colorwork-scarf' || p.version !== 1 || !isId(p.id) || !named(p.name)
    || !Number.isSafeInteger(p.updatedAt) || !Array.isArray(p.designs) || !p.designs.length)
    throw new Error('Choose a Colorwork Studio scarf JSON file.');
  const designIds = new Set<string>();
  for (const d of p.designs) {
    if (!d || !isId(d.id) || designIds.has(d.id) || !validDesign(d) || !Array.isArray(d.layers)) throw new Error('Invalid scarf design.');
    designIds.add(d.id);
    const ids = new Set<string>();
    for (const l of d.layers) {
      if (!l || !isId(l.id) || ids.has(l.id) || !integer(l.x, -MAX_SIDE, MAX_WIDTH) || !integer(l.bottom, -MAX_SIDE, MAX_ROWS)
        || [l.visible, l.turned, l.flipped, l.inverted].some(v => typeof v !== 'boolean')) throw new Error('Invalid layer settings.');
      ids.add(l.id);
      l.source = readMotif(l.source);
      if (l.edited !== undefined) {
        const validated = readMotif({ ...l.source, width: l.edited?.width, height: l.edited?.height, rows: l.edited?.rows, palette: l.edited?.palette });
        l.edited = { width: validated.width, height: validated.height, palette: validated.palette, rows: validated.rows };
      }
      if (!integer(l.width, 1, maxLayerWidth(l))) throw new Error('Invalid layer size.');
    }
  }
  if (!designIds.has(p.activeId)) throw new Error('Missing active design.');
  return p;
}
