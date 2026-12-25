import { CLEAR, CODES, MAX_SIDE, defaultGauge, readMotif, validGauge, type FlipDirection, type Gauge, type Grid, type Motif } from './motif.ts';
import { assemble, defaultLayout, panelSize, sectionKeys, totalRows, type Layout, type Panel, type Section, type Workspace } from './workspace.ts';
import type { PdfOptions } from './pdfLayout.ts';
import { fitsUnit, placements, repeatHeight, sameRepeat, turnRepeat, validRepeat, type PlacementRepeat } from './placementRepeat.ts';

import { bandRange, MAX_ROWS, MAX_WIDTH, newTriangle, shapeDesign, triangleRows, validTriangle, type Triangle } from './triangle.ts';
import { copies, coords, edgeX, inBody, indices, pickCopy, validChartEdits, validCopyEdits, type Cells, type CopyEdits } from './artworkEdits.ts';
import { validProtection, type Protection } from './artworkEdits.ts';
export { MAX_WIDTH, MAX_ROWS };
export const PAGE_ROWS = 96;

export const backModes = ['Standard', 'Readable', 'Identical', 'Adaptive Outline', 'Custom'] as const;
export type BackMode = typeof backModes[number];
export type Yarns = { mc: string; cc: string };

export interface Layer {
  id: string;
  section?: Section;
  bandId?: string;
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
  repeat?: PlacementRepeat;
  copyEdits?: CopyEdits;
  protection?: Protection;
  // Clockwise quarter-turn after resizing the original pixels.
  quarter?: boolean;
  // A rounded aspect ratio is not necessarily reversible after a quarter-turn.
  rotatedSize?: { width: number; height: number };
  backMode?: BackMode;
  // Side B in motif coordinates, with 0 = CC, 1 = MC, '.' = transparent.
  customBack?: string[];
  // Which bit represented the background yarn when Side B was drawn.
  customBackground?: '0' | '1';
}
export type Design = {
  id: string; name: string; width: number; height: number; gauge: Gauge;
  background: string; minCm: number; maxCm: number; layers: Layer[];
  layout?: Layout;
  triangle?: Triangle;
  chartEdits?: Cells;
  doubleKnit?: boolean;
  yarns?: Yarns;
};
export type Canvas = Pick<Design, 'width' | 'height' | 'gauge' | 'background' | 'layers' | 'triangle' | 'chartEdits'>;
export type Scarf = {
  format: 'colorwork-scarf'; version: 1 | 2 | 3 | 4 | 5 | 6 | 7; id: string; name: string; updatedAt: number;
  designs: Design[]; activeId: string;
  pdfOptions?: PdfOptions;
};

export function newProject(workspace: Workspace, name = workspace === 'free' ? 'Untitled canvas' : 'Untitled scarf'): Scarf {
  const layout = workspace === 'scarf' ? { ...defaultLayout } : undefined;
  const design: Design = {
    id: crypto.randomUUID(), name: 'Design A', width: 50, height: layout ? totalRows(layout) : 836, gauge: { ...defaultGauge }, layout,
    background: '#000000', minCm: 180, maxCm: 200, layers: [],
  };
  return { format: 'colorwork-scarf', version: workspace === 'triangle' ? 5 : layout ? 2 : 1, id: crypto.randomUUID(), name, updatedAt: Date.now(),
    designs: [workspace === 'triangle' ? shapeDesign(design,newTriangle(),design.gauge) : design], activeId: design.id };
}

export function sectionBackground(d: Design, key?: Panel) {
  return (key && key !== 'canvas' && d.layout?.backgrounds?.[key]) || d.background;
}

export function panelCanvas(d: Design, panel: Panel, upright = false): Canvas {
  if (!d.layout || panel === 'canvas') return d;
  const { stitches, rows } = d.gauge;
  const layers = d.layers.filter(l => l.section === panel);
  return { ...panelSize(d, panel, upright), background: sectionBackground(d, panel),
    gauge: panel === 'neck' && !upright ? { stitches: rows, rows: stitches } : d.gauge,
    layers: panel === 'neck' && upright ? layers.map(l => turnPlacement(l, d.width, false)) : layers };
}

export function positionInPanel(d: Design, l: Layer, panel: Panel, x: number, bottom: number, upright = false): Layer {
  const size = panelSize(d, panel, upright);
  return { ...l, section: panel === 'canvas' ? undefined : panel,
    x: Math.max(0, Math.min(Math.round(x), size.width - l.width)),
    bottom: Math.max(0, Math.min(Math.round(bottom), size.height - layerHeight(l))) };
}

export function currentDesign(project: Scarf) {
  return project.designs.find(d => d.id === project.activeId)!;
}

// Apply today's flat-knitting default to the working design only. Keep the
// original document intact for storage conflict checks and cloud comparisons.
export function projectForComposer(project: Scarf): Scarf {
  const design = currentDesign(project);
  const t = design.triangle;
  if (!t || t.alignTurn !== undefined || t.decrease || t.increase.every % 2 !== 0) return project;
  const aligned = shapeDesign(design, { ...t, alignTurn: true }, design.gauge);
  // A nearest-length search must not silently choose a different peak.
  if (aligned.width !== design.width || (aligned.height !== design.height && aligned.height !== design.height + 1)) return project;
  return updateDesign(project, aligned);
}

export function updateDesign(project: Scarf, design: Design) {
  // The version covers all designs, even when undoing or editing a different one.
  const version = project.version === 7 || design.layers.some(l=>l.protection) ? 7
    : project.version === 6 || design.chartEdits || design.layers.some(l=>l.copyEdits) ? 6
    : project.version === 5 || design.triangle ? 5
    : project.version === 4 || design.layers.some(l => l.repeat) ? 4
    : design.doubleKnit !== undefined || design.yarns ? 3 : project.version;
  return { ...project, version, designs: project.designs.map(d => d.id === design.id ? design : d) } satisfies Scarf;
}

export function duplicateDesign(project: Scarf, name: string) {
  const design = { ...currentDesign(project), id: crypto.randomUUID(), name };
  if (design.triangle) design.triangle = structuredClone(design.triangle);
  if (design.chartEdits) design.chartEdits = {...design.chartEdits};
  const groups = new Map<string, string>();
  design.layers = design.layers.map(layer => {
    const copy = { ...layer, id: crypto.randomUUID() };
    if (layer.copyEdits) copy.copyEdits = structuredClone(layer.copyEdits);
    if (layer.protection) copy.protection = structuredClone(layer.protection);
    if (layer.repeat) {
      copy.repeat = structuredClone(layer.repeat);
      const group = copy.repeat.group;
      if (group) {
        const id = groups.get(group.id) ?? crypto.randomUUID();
        groups.set(group.id, id);
        group.id = id;
      }
    }
    return copy;
  });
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

function recolorCells(cells:Cells|undefined,replace:(color:string)=>string) {
  return cells && Object.fromEntries(Object.entries(cells).map(([key,c])=>[key,replace(c)]));
}

function recolorLayer(layer: Layer, replace: (color: string) => string): Layer {
  if (layer.copyEdits) layer={...layer,copyEdits:Object.fromEntries(Object.entries(layer.copyEdits)
    .map(([key,e])=>[key,{...e,cells:recolorCells(e.cells,replace)!}]))};
  if (layer.protection?.kind==='color') layer={...layer,protection:{kind:'color',color:replace(layer.protection.color)}};
  const { width, height, rows, palette } = layer.edited ?? layer.source;
  if (layer.inverted && palette.length === 1) {
    const shown = palette[0].toUpperCase() === '#FFFFFF' ? '#000000' : '#FFFFFF';
    if (replace(shown) === shown && replace(palette[0]) === palette[0]) return layer;
    return { ...layer, edited: { width, height, rows, palette: [replace(palette[0]), replace(shown)] } };
  }
  const colors = palette.map(replace);
  if (colors.every((color, i) => color === palette[i])) return layer;
  return { ...layer, edited: { width, height, rows, palette: colors } };
}

// Custom backs use yarn codes relative to the original background. Re-anchor
// the code when only the ground changes so the drawing keeps its actual colors.
export function rebaseCustom(l: Layer): Layer {
  return l.customBackground ? { ...l, customBackground: l.customBackground === '1' ? '0' : '1' } : l;
}

export function changeSectionBackground(d: Design, key: Section, hex: string, swap = false, yarns = d.yarns): Design {
  const before = sectionBackground(d, key).toUpperCase(), after = hex.toUpperCase();
  if (!d.layout || before === after) return d;
  const backgrounds = { ...d.layout.backgrounds, [key]: after };
  if (after === d.background.toUpperCase()) delete backgrounds[key];
  const replace = (c: string) => c.toUpperCase() === before ? after : c.toUpperCase() === after ? before : c;
  const layers = d.layers.map(l => l.section !== key ? l : swap ? recolorLayer(l, replace) : rebaseCustom(l));
  return { ...d, layout: { ...d.layout, backgrounds }, layers, yarns };
}

function replaceBackgrounds(layout: Layout | undefined, replace: (c: string) => string) {
  if (!layout?.backgrounds) return layout;
  const backgrounds = { ...layout.backgrounds };
  for (const key of sectionKeys) if (backgrounds[key]) backgrounds[key] = replace(backgrounds[key]);
  return { ...layout, backgrounds };
}

// Change placement copies only. Swapping the two existing colors keeps the image visible.
export function changeBackground(d: Design, hex: string, match: boolean): Design {
  const before = d.background.toUpperCase(), background = hex.toUpperCase();
  if (before === background) return d;
  const replace = (color: string) => color.toUpperCase() === before ? background
    : color.toUpperCase() === background ? before : color;
  const layers = match ? d.layers.map(l => recolorLayer(l, replace)) : d.layers;
  const yarns = d.yarns && { mc: replace(d.yarns.mc), cc: replace(d.yarns.cc) };
  return { ...d, background, layers, yarns, chartEdits:match?recolorCells(d.chartEdits,replace):d.chartEdits, layout: replaceBackgrounds(d.layout, replace) };
}

// Editing a yarn swatch changes that yarn in the project, not its library motifs.
// Swapping the labels alone is a separate operation and leaves all colors intact.
export function changeYarn(d: Design, yarns: Yarns, key: keyof Yarns, hex: string, match: boolean): Design {
  const before = yarns[key].toUpperCase(), after = hex.toUpperCase();
  const next = { ...yarns, [key]: after };
  if (!validYarns(next) || before === after) return d;
  if (d.background.toUpperCase() === before) return changeBackground({ ...d, yarns }, after, match);
  const replace=(color:string)=>color.toUpperCase()===before?after:color;
  const layers = match ? d.layers.map(l => recolorLayer(l, replace)) : d.layers;
  return { ...d, yarns: next, layers, chartEdits:match?recolorCells(d.chartEdits,replace):d.chartEdits, layout: replaceBackgrounds(d.layout,replace) };
}

// Newly placed black-and-white artwork can use the project's two yarns immediately.
export function matchMonochrome(l: Layer, background: string, yarns?: Yarns) {
  if (!yarns || l.edited || !l.source.palette.every(c => ['#000000','#FFFFFF'].includes(c.toUpperCase()))) return l;
  const bg = background.toUpperCase();
  const other = (bg === yarns.mc.toUpperCase() ? yarns.cc : yarns.mc).toUpperCase();
  if (bg === '#000000' || bg === '#FFFFFF') return recolorLayer(l, c => c.toUpperCase() === bg ? c : other);
  return recolorLayer(l, c => c.toUpperCase() === '#000000' ? bg : other);
}

export function layerHeight(layer: Layer, width = layer.width) {
  const grid = layer.edited ?? layer.source;
  if (layer.rotatedSize?.width === width) return layer.rotatedSize.height;
  return Math.max(1, Math.round(layer.quarter ? width * grid.width / grid.height : width * grid.height / grid.width));
}

export function maxLayerWidth(layer: Layer) {
  const grid = layer.edited ?? layer.source;
  return Math.min(MAX_SIDE, Math.floor(MAX_SIDE * (layer.quarter ? grid.height / grid.width : grid.width / grid.height)));
}

// The overview stores the neck horizontally. The single-pane editor uses
// knitting coordinates. Never bake the current scale into the pinned source.
export function turnPlacement(l: Layer, stitches: number, clockwise: boolean): Layer {
  const height = layerHeight(l);
  // Crossing 0° or 180° toggles the half-turn. Mirroring exchanges the axes.
  const halfTurn = !!l.quarter === clockwise;
  const next: Layer = { ...l, width: height,
    x: clockwise ? l.bottom : stitches - l.bottom - height,
    bottom: clockwise ? stitches - l.x - l.width : l.x,
    quarter: !l.quarter, rotatedSize: undefined,
    turned: halfTurn === l.flipped ? l.turned : !l.turned };
  if (l.repeat) next.repeat = turnRepeat(l.repeat, clockwise);
  if (layerHeight(next) !== l.width) next.rotatedSize = { width: height, height: l.width };
  return next;
}

export function turnRows(rows: string[], clockwise: boolean) {
  return Array.from({ length: rows[0].length }, (_, x) =>
    rows.map((_, y) => clockwise ? rows[rows.length - 1 - y][x] : rows[y][rows[0].length - 1 - x]).join(''));
}

export function flipLayer(l: Layer, direction: FlipDirection): Layer {
  // The stored mirror is horizontal. Combining it with a half-turn flips vertically.
  return { ...l, flipped: !l.flipped, turned: direction === 'vertical' ? !l.turned : l.turned };
}

export function placedRows(l: Layer, source: string[]) {
  const h = layerHeight(l);
  if (!l.quarter) return transformRows(source, l.width, h, l.turned, l.flipped);
  return turnRows(transformRows(source, h, l.width, l.turned !== l.flipped, l.flipped), true);
}

export function layerBounds(d: Pick<Canvas, 'width' | 'height'>, l: Layer) {
  const height = layerHeight(l);
  const top = d.height - l.bottom - height;
  const right = d.width - l.x - l.width;
  // Partial tiles are expected for repeats. Keep the original overflow guard for single layers.
  let outside = Math.min(l.x, l.bottom, top, right) < 0;
  if (l.repeat) {
    const tile = { x: l.x, bottom: l.bottom, width: l.width, height };
    const view = { x: 0, bottom: 0, width: d.width, height: d.height };
    outside = placements(tile, l.repeat, view).next().done === true;
  }
  return { top, right, height, outside };
}

export function layerWarning(d: Pick<Canvas, 'width' | 'height'>, l: Layer) {
  const bounds = layerBounds(d, l);
  if (!bounds.outside) return '';
  if (l.repeat && !fitsUnit(l.repeat, l.width, bounds.height)) return 'Larger than the repeat unit';
  if (l.width > d.width) return `${l.width - d.width} stitches too wide`;
  if (bounds.height > d.height) return `${bounds.height - d.height} rows too tall`;
  return 'Outside the grid';
}

// Inspect the final silhouette, before any outlines are painted. The frame
// outside the grid is transparent, just like a cleared cell inside the grid.
export function outlineRows(rows: string[], code: string) {
  return rows.map((row, y) => {
    let result = '';
    for (let x = 0; x < row.length; x++) {
      const edge = x === 0 || y === 0 || x === row.length - 1 || y === rows.length - 1 ||
        row[x - 1] === CLEAR || row[x + 1] === CLEAR || rows[y - 1][x] === CLEAR || rows[y + 1][x] === CLEAR;
      result += edge && row[x] !== CLEAR ? code : row[x];
    }
    return result;
  });
}

export function transformLayer(layer: Layer, outline?: string): Grid {
  const grid = layer.edited ?? layer.source;
  const { width, inverted } = layer;
  const height = layerHeight(layer);
  const palette = grid.palette.slice();
  if (inverted) {
    if (palette.length === 1) palette[0] = palette[0].toUpperCase() === '#FFFFFF' ? '#000000' : '#FFFFFF';
    else [palette[0], palette[1]] = [palette[1], palette[0]];
  }
  let rows = placedRows(layer, grid.rows);
  if (outline && layer.backMode === 'Adaptive Outline') {
    let index = palette.findIndex(c => c.toUpperCase() === outline.toUpperCase());
    if (index < 0) {
      // A solid single-yarn motif may not have the contrast color in its palette.
      const used = new Set(rows.join(''));
      index = Array.from(CODES).findIndex(c => !used.has(c));
      if (index >= 0) palette[index] = outline;
    }
    if (index >= 0) rows = outlineRows(rows, CODES[index]);
  }
  return { width, height, palette, rows };
}

// Find the second yarn before counting the finished Side A cells for MC/CC.
export function contrastYarn(d: Design) {
  const background = d.background.toUpperCase();
  if (d.yarns) return d.yarns.mc.toUpperCase() === background ? d.yarns.cc : d.yarns.mc;
  for (const key of sectionKeys) {
    const other = sectionBackground(d, key).toUpperCase();
    if (other !== background) return other;
  }
  for (const l of d.layers) {
    if (!l.visible) continue;
    const grid = transformLayer(l);
    const used = new Set(grid.rows.join(''));
    const other = grid.palette.find((color, i) => used.has(CODES[i]) && color.toUpperCase() !== background);
    if (other) return other.toUpperCase();
  }
  return background === '#FFFFFF' ? '#000000' : '#FFFFFF';
}

export function frontOutline(d: Design, key?: Panel) {
  if (d.doubleKnit && d.layers.some(l => l.backMode === 'Adaptive Outline'))
    return sectionBackground(d, key).toUpperCase() === d.background.toUpperCase() ? contrastYarn(d) : d.background;
}

export function transformRows(source: string[], width: number, height: number, turned: boolean, flipped: boolean) {
  const sourceWidth = source[0].length;
  if (width === sourceWidth && height === source.length && !turned && !flipped) return source;
  // Sample cell centers from the pinned grid, never from a previous resize.
  return Array.from({ length: height }, (_, r) => {
    const y = Math.floor(((turned ? height - 1 - r : r) + .5) * source.length / height);
    let line = '';
    for (let c = 0; c < width; c++) {
      const x = Math.floor(((flipped !== turned ? width - 1 - c : c) + .5) * sourceWidth / width);
      line += source[y][x];
    }
    return line;
  });
}

export function composePanel(d: Design, panel: Panel) {
  return composeCanvas(panelCanvas(d, panel), frontOutline(d, panel));
}

export function compose(d: Design) {
  if (!d.layout) return composePanel(d, 'canvas');
  return assemble({
    left: composePanel(d, 'left'),
    neck: composePanel(d, 'neck'),
    right: composePanel(d, 'right'),
  });
}

// Shared by panel rendering, output and Knit. Clip in panel coordinates
// before indexing the top-to-bottom pixel rows of the transformed motif.
export function paintLayer(d: Pick<Canvas, 'width' | 'height' | 'triangle'>, layer: Layer, grid: Grid,
  put: (x: number, y: number, code: string) => void) {
  const tile = { x: layer.x, bottom: layer.bottom, width: grid.width, height: grid.height };
  const band = d.triangle && bandRange(d.triangle,d.height,layer.bandId);
  const view = { x: 0, bottom: band?.bottom ?? 0, width: d.width, height: band?.rows ?? d.height };
  for (const { x, bottom, edit } of copies(layer,tile,view)) {
    const top = d.height - bottom - grid.height;
    const right = Math.min(grid.width, d.width - x);
    const end = Math.min(grid.height, d.height - view.bottom - top);
    for (let r = Math.max(0, d.height - view.bottom - view.height - top); r < end; r++) {
      const row = grid.rows[r];
      for (let c = Math.max(0, -x); c < right; c++) {
        const pixel = edit?.cells[coords(c,grid.height-1-r)] ?? row[c];
        if (pixel !== CLEAR) put(x + c, top + r, pixel);
      }
    }
  }
}

export function repeatedGrid(d: Pick<Canvas, 'width' | 'height' | 'triangle'>, layer: Layer, grid: Grid): Grid {
  const rows = Array.from({ length: d.height }, () => Array<string>(d.width).fill(CLEAR));
  const palette = grid.palette.slice();
  paintLayer(d, layer, grid, (x, y, code) => {
    if (code.startsWith('#')) {
      let index = palette.indexOf(code);
      if (index===-1) index = palette.push(code)-1;
      if (index>=CODES.length) throw new Error('Too many colors for an indexed grid.');
      code = CODES[index];
    }
    rows[y][x] = code;
  });
  return { width: d.width, height: d.height, palette, rows: rows.map(row => row.join('')) };
}

export function hitLayer(d: Canvas, x: number, y: number, unmasked = false) {
  const bottom = d.height - y - 1;
  if (d.triangle && !unmasked) {
    const row = triangleRows(d.triangle,d.gauge)[bottom];
    if (!row || x < row.from || x >= row.to) return;
  }
  const hit = pickCopy(d,{x,bottom},undefined,false);
  if (hit) return d.layers.find(l=>l.id===hit.layerId);
}

export function paintChart(d:Canvas,put:(x:number,y:number,color:string)=>void) {
  if (!d.triangle || !d.chartEdits) return;
  const rows = triangleRows(d.triangle,d.gauge);
  for (const [key,color] of Object.entries(d.chartEdits)) {
    const [distance,bottom] = indices(key);
    const x = edgeX(d,distance);
    if (inBody(rows,x,bottom)) put(x,d.height-1-bottom,color===CLEAR?d.background:color);
  }
}

function composeCanvas(d: Canvas, outline?: string) {
  const result = Array.from({ length: d.height }, () => Array<string>(d.width).fill(d.background));
  const rows = d.triangle && triangleRows(d.triangle,d.gauge);
  for (const layer of d.layers) {
    if (!layer.visible) continue;
    const { outside } = layerBounds(d, layer);
    if (outside && !rows) throw new Error(`${layer.source.name} — ${layerWarning(d, layer)}. Move, resize or hide it first.`);
    const grid = transformLayer(layer, outline);
    paintLayer(d, layer, grid, (x, y, code) => {
      const row = rows?.[d.height-1-y];
      if (!row || (x >= row.from && x < row.to)) result[y][x] = code.startsWith('#') ? code : grid.palette[CODES.indexOf(code)];
    });
  }
  paintChart(d,(x,y,color)=>{result[y][x]=color;});
  rows?.forEach(({left,right},i) => {
    result[d.height-1-i].fill(CLEAR,0,left).fill(CLEAR,right);
  });
  return result;
}

export function splitPages(height: number, rows = PAGE_ROWS) {
  if (!Number.isInteger(rows) || rows < 1) throw new Error('Enter a positive number of rows per page.');
  return Array.from({ length: Math.ceil(height / rows) }, (_, i) => ({
    first: i * rows + 1, last: Math.min(height, (i + 1) * rows),
  }));
}

const integer = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;
const isId = (value: string) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const named = (value: string) => typeof value === 'string' && value.trim().length > 0;
const color = (value: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export function validYarns(y: Yarns) {
  return !!y && color(y.cc) && color(y.mc) && y.cc.toLowerCase() !== y.mc.toLowerCase();
}

export function validDesign(d: Design) {
  const { layout } = d;
  return named(d.name) && integer(d.width, 1, MAX_WIDTH) && integer(d.height, 1, MAX_ROWS) && validTriangle(d)
    && (layout === undefined || (!!layout && layout.type === 'scarf'
      && (layout.matchSides === undefined || typeof layout.matchSides === 'boolean')
      && (layout.backgrounds === undefined || (layout.backgrounds && typeof layout.backgrounds === 'object'
        && !Array.isArray(layout.backgrounds) && Object.entries(layout.backgrounds)
        .every(([k,v]) => sectionKeys.includes(k as Section) && color(v))))
      && (layout.swapFaces === undefined || (layout.swapFaces && typeof layout.swapFaces === 'object'
        && !Array.isArray(layout.swapFaces) && Object.entries(layout.swapFaces)
        .every(([k,v]) => sectionKeys.includes(k as Section) && typeof v === 'boolean')))
      && (!layout.matchSides || layout.left === layout.right)
      && sectionKeys.every(k => integer(layout[k], 1, MAX_ROWS)) && totalRows(layout) === d.height))
    && validGauge(d.gauge) && Number.isFinite(d.minCm) && d.minCm > 0 && Number.isFinite(d.maxCm)
    && d.maxCm >= d.minCm && color(d.background)
    && (d.doubleKnit === undefined || typeof d.doubleKnit === 'boolean')
    && (d.yarns === undefined || validYarns(d.yarns));
}

export function readScarf(input: unknown): Scarf {
  const p = input as Scarf;
  if (!p || p.format !== 'colorwork-scarf' || ![1, 2, 3, 4, 5, 6, 7].includes(p.version) || !isId(p.id) || !named(p.name)
    || !Number.isSafeInteger(p.updatedAt) || !Array.isArray(p.designs) || !p.designs.length)
    throw new Error('Choose a Colorwork Studio scarf JSON file.');
  const designIds = new Set<string>();
  for (const d of p.designs) {
    if (!d || !isId(d.id) || designIds.has(d.id) || !validDesign(d)
      || (p.version < 3 && ((p.version === 2) !== !!d.layout || d.doubleKnit !== undefined || d.yarns !== undefined))
      || (d.triangle && p.version < 5) || !Array.isArray(d.layers)) throw new Error('Invalid design.');
    designIds.add(d.id);
    if (d.chartEdits!==undefined && (p.version<6 || !d.triangle || !validChartEdits(d.chartEdits)))
      throw new Error('Invalid chart edits.');
    const ids = new Set<string>();
    const groups = new Map<string, PlacementRepeat>();
    const groupBands = new Map<string, string | undefined>();
    for (const l of d.layers) {
      // Moving a whole unit can put a member's origin beyond the panel, even after ungrouping.
      const limit = p.version >= 4 ? MAX_ROWS * (d.triangle ? 4 : 2) : 0;
      if (!l || !isId(l.id) || ids.has(l.id) || (d.layout ? !l.section || !sectionKeys.includes(l.section) : l.section !== undefined)
        || !integer(l.x, -(limit || MAX_SIDE), limit || (l.section === 'neck' ? MAX_ROWS : MAX_WIDTH))
        || !integer(l.bottom, -(limit || MAX_SIDE), limit || MAX_ROWS)
        || [l.visible, l.turned, l.flipped, l.inverted].some(v => typeof v !== 'boolean')) throw new Error('Invalid layer settings.');
      ids.add(l.id);
      if (l.copyEdits!==undefined && (p.version<6 || !d.triangle || !validCopyEdits(l.copyEdits)))
        throw new Error('Invalid copy edits.');
      if (l.protection!==undefined && (p.version<7 || !d.triangle || !validProtection(l.protection)))
        throw new Error('Invalid clipping protection.');
      if (l.bandId !== undefined && !d.triangle?.bands.some(b => b.id === l.bandId)) throw new Error('Invalid motif section.');
      if (l.repeat !== undefined && (p.version < 4 || !validRepeat(l.repeat, MAX_ROWS)))
        throw new Error('Invalid layer repeat.');
      if (l.repeat?.group) {
        const key = (l.section ?? 'canvas') + ':' + l.repeat.group.id;
        if (groupBands.has(key) && groupBands.get(key) !== l.bandId)
          throw new Error('Group spans multiple motif sections.');
        groupBands.set(key,l.bandId);
        const rule = groups.get(key);
        if (rule && !sameRepeat(rule, l.repeat)) throw new Error('Inconsistent repeat group.');
        groups.set(key, l.repeat);
      }
      if ((l.backMode !== undefined && (p.version < 3 || !backModes.includes(l.backMode)))
        || (l.backMode === 'Custom' && !l.customBack)) throw new Error('Invalid back mode.');
      if (l.customBackground !== undefined && (!l.customBack || !['0','1'].includes(l.customBackground)))
        throw new Error('Invalid custom background.');
      if (l.customBack !== undefined) {
        const rows = l.customBack;
        if (p.version < 3 || !Array.isArray(rows) || !rows.length || rows.length > MAX_SIDE
          || !rows.every(row => typeof row === 'string' && row.length <= MAX_SIDE && row.length === rows[0].length
            && /^[01.]+$/.test(row))) throw new Error('Invalid custom back.');
      }
      l.source = readMotif(l.source);
      if (l.edited !== undefined) {
        const validated = readMotif({ ...l.source, width: l.edited?.width, height: l.edited?.height, rows: l.edited?.rows, palette: l.edited?.palette });
        l.edited = { width: validated.width, height: validated.height, palette: validated.palette, rows: validated.rows };
      }
      if ((l.quarter !== undefined && typeof l.quarter !== 'boolean') ||
          (l.rotatedSize !== undefined && (!integer(l.rotatedSize?.width, 1, MAX_SIDE) || !integer(l.rotatedSize?.height, 1, MAX_SIDE))))
        throw new Error('Invalid rotation.');
      if (!integer(l.width, 1, l.rotatedSize?.width === l.width ? MAX_SIDE : maxLayerWidth(l))) throw new Error('Invalid layer size.');
      if (l.repeat && repeatHeight(l.repeat,l.width,layerHeight(l))+l.repeat.gapY<=0)
        throw new Error('Invalid row gap. Repeats must advance at least one row.');
    }
    // Early v3 used CC for the background except for white with black artwork.
    if (d.layers.some(l => l.customBack && l.customBackground === undefined)) {
      const bg = d.background.toUpperCase();
      const inverted = d.yarns ? d.yarns.mc.toUpperCase() === bg : bg === '#FFFFFF' &&
        !d.layers.some(l => {
          if (!l.visible) return false;
          const grid = transformLayer(l);
          const used = new Set(grid.rows.join(''));
          return grid.palette.some((c,i) => used.has(CODES[i]) && !['#000000','#FFFFFF'].includes(c.toUpperCase()));
        });
      for (const l of d.layers) if (l.customBack) l.customBackground ??= inverted ? '1' : '0';
    }
  }
  if (p.version >= 5 && !p.designs.some(d=>d.triangle)) throw new Error('Missing triangle design.');
  if (!designIds.has(p.activeId)) throw new Error('Missing active design.');
  return p;
}
