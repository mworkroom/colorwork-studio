import { CLEAR, CODES, type Grid } from './motif.ts';
import { compose, contrastYarn, layerBounds, layerHeight, outlineRows, placedRows, sectionBackground, transformLayer, transformRows, turnRows, validDesign, validYarns, type Design, type Layer, type Yarns } from './scarf.ts';
import { panelSize, sectionKeys } from './workspace.ts';
import { mirrorRepeat } from './placementRepeat.ts';
import { coords, indices, type Cells, type CopyEdits } from './artworkEdits.ts';
import { triangleRows } from './triangle.ts';

// Codes index this single key on screen, in PDFs and when decoding a stitch pair.
export const pairs = [
  { color: '#000000', front: 'MC', back: 'CC' },
  { color: '#FFFFFF', front: 'CC', back: 'MC' },
  { color: '#ED999F', front: 'CC', back: 'CC' },
  { color: '#708336', front: 'MC', back: 'MC' },
] as const;

export function instructions(index: number, side: 'A' | 'B') {
  const { front, back } = pairs[index];
  return side === 'A' ? `K ${front}, P ${back}` : `K ${back}, P ${front}`;
}

// Use the actual yarns unless they would make two chart symbols hard to distinguish.
export function chartPalette(yarns: Yarns) {
  const colors = [yarns.mc, yarns.cc, pairs[2].color, pairs[3].color];
  const rgb = colors.map(hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)));
  if (rgb.some((a,i) => rgb.slice(i+1).some(b => Math.hypot(...a.map((v,j) => v-b[j])) < 70)))
    return pairs.map(pair => pair.color);
  return colors;
}

export function inferYarns(d: Design, front?: string[][]): Yarns {
  const background = d.background.toUpperCase();
  let contrast = '';
  // The settings dialog may contain an incomplete size or a layer beyond the edge.
  if (!front && d.layers.length && validDesign(d) &&
      (d.triangle || !d.layers.some(l => l.visible && layerBounds(panelSize(d, l.section ?? 'canvas'), l).outside)))
    front = compose(d);
  if (front) {
    let base = 0, other = 0;
    for (const row of front) for (const cell of row) {
      if (cell === CLEAR) continue;
      const color = cell.toUpperCase();
      if (color === background) base++;
      else {
        if (!other) contrast = color;
        if (color === contrast) other++;
      }
    }
    if (other) return other > base ? { mc: contrast, cc: background } : { mc: background, cc: contrast };
  }
  // Keep the other yarn available even when it is covered on Side A.
  return { mc: background, cc: contrastYarn(d) };
}

function yarnCode(color: string, yarns: Yarns, name: string) {
  if (color.toUpperCase() === yarns.cc.toUpperCase()) return '0';
  if (color.toUpperCase() === yarns.mc.toUpperCase()) return '1';
  throw new Error(`${name} uses ${color}. Match it to MC or CC in Settings or edit its colors.`);
}

export function yarnRows(grid: Grid, yarns: Yarns, name: string) {
  const yarnByCode = new Map<string, string>([[CLEAR, CLEAR]]);
  return grid.rows.map(line => {
    let row = '';
    for (const code of line) {
      if (!yarnByCode.has(code)) yarnByCode.set(code, yarnCode(grid.palette[CODES.indexOf(code)], yarns, name));
      row += yarnByCode.get(code);
    }
    return row;
  });
}

function swap(rows: string[]) {
  return rows.map(row => row.replace(/[01]/g, bit => bit === '1' ? '0' : '1'));
}

// Rotation, reflection and yarn swaps are their own inverses. Saving in the
// original orientation keeps the custom face attached during later edits.
export function customRows(layer: Layer, source: string[]) {
  const rows = placedRows(layer, source);
  return layer.inverted ? swap(rows) : rows;
}

export function storeCustomRows(layer: Layer, drawn: string[]) {
  if (!layer.quarter) return customRows(layer, drawn);
  const rows = transformRows(turnRows(drawn, false), layerHeight(layer), layer.width, layer.turned !== layer.flipped, layer.flipped);
  return layer.inverted ? swap(rows) : rows;
}

export function backGrid(l: Layer, yarns: Yarns, background: string, upright = false): Grid {
  const mode = l.backMode ?? 'Standard';
  let rows: string[];
  if (mode === 'Custom' && l.customBack) {
    rows = customRows(l, l.customBack);
    // An area change or a manual role swap must not invert an existing drawing.
    if (l.customBackground !== undefined && l.customBackground !== yarnCode(background, yarns, 'Background'))
      rows = swap(rows);
  } else {
    rows = yarnRows(transformLayer(l), yarns, l.source.name);
    // The back background is the other yarn, so its outline uses the front background.
    if (mode === 'Adaptive Outline') rows = outlineRows(rows, yarnCode(background, yarns, 'Background'));
    else if (mode !== 'Identical') rows = swap(rows);
    // Turning the neck for knitting exchanges the axes of the reflection.
    if (mode === 'Standard') rows = l.section === 'neck' && !upright
      ? rows.reverse() : rows.map(line => [...line].reverse().join(''));
  }
  return { rows, width: l.width, height: layerHeight(l), palette: [yarns.cc, yarns.mc] };
}

function otherYarn(color:string, yarns:Yarns) {
  if (color.toUpperCase()===yarns.mc.toUpperCase()) return yarns.cc;
  if (color.toUpperCase()===yarns.cc.toUpperCase()) return yarns.mc;
  return color;
}

// A reflected lattice reverses the column index even for shifted rows.
// Local colors follow the same orientation and yarn rule as the motif.
function backEdits(l:Layer,yarns:Yarns) {
  const mode=l.backMode ?? 'Standard';
  const local=(key:string)=>{
    if (mode!=='Standard') return key;
    const [x,y]=indices(key);
    return coords(l.width-1-x,y);
  };
  const color=(c:string)=>mode==='Standard' || mode==='Readable' ? otherYarn(c,yarns) : c;
  const p=l.protection;
  const protection=p?.kind==='area' ? {...p,cells:p.cells.map(local)}
    : p?.kind==='color' ? {...p,color:color(p.color)} : p;
  if (!l.copyEdits) return {protection};
  const copyEdits:CopyEdits={};
  for (const [key,edit] of Object.entries(l.copyEdits)) {
    const [row,col]=indices(key);
    const cells:Cells={};
    // A custom drawing is independent, but its tile still moves with Side A.
    if (mode!=='Custom') for (const [k,c] of Object.entries(edit.cells)) cells[local(k)]=color(c);
    copyEdits[coords(row,-col)]={dx:-edit.dx,dy:edit.dy,cells};
  }
  return {copyEdits,protection};
}

function backLayer(d: Design, l: Layer, yarns: Yarns): Layer {
  if (!l.visible) return l;
  const size = panelSize(d, l.section ?? 'canvas');
  const edited = backGrid(l, yarns, sectionBackground(d, l.section));
  const neck = l.section === 'neck';
  return { ...l, edited, quarter: false, rotatedSize: undefined, turned: false, flipped: false, inverted: false,
    ...(d.triangle && {...backEdits(l,yarns),backMode:undefined}),
    ...(l.repeat && { repeat: mirrorRepeat(l.repeat, neck) }),
    x: neck ? l.x : size.width - l.x - l.width,
    bottom: neck ? size.height - l.bottom - edited.height : l.bottom };
}

export function reverseDesign(d:Design,yarns:Yarns):Design {
  if (!validYarns(yarns)) throw new Error('Choose two distinct yarn colors.');
  const opposite = (color: string) => yarnCode(color, yarns, 'Background') === '0' ? yarns.mc : yarns.cc;
  const background = opposite(d.background);
  const layout = d.layout && { ...d.layout, backgrounds: Object.fromEntries(
    sectionKeys.map(key => [key, opposite(sectionBackground(d, key))])) };
  // Back layers already contain their finished pixels. Do not apply front effects again.
  const triangle:Design['triangle']=d.triangle && {...d.triangle,fixed:d.triangle.fixed==='right'?'left':'right'};
  // Fixed edits use distance from the fixed edge, so their keys do not move.
  const chartEdits=d.chartEdits && Object.fromEntries(Object.entries(d.chartEdits).map(([k,c])=>[k,otherYarn(c,yarns)]));
  return { ...d, doubleKnit: !!triangle, background, layout, triangle, chartEdits,
    layers: d.layers.map(l => backLayer(d, l, yarns)) };
}

export function doubleChart(d: Design, override?: Yarns) {
  const front = compose({ ...d, doubleKnit: true, yarns: override ?? d.yarns });
  const yarns = override ?? d.yarns ?? inferYarns(d, front);
  const backDesign=reverseDesign(d,yarns);
  const {layout}=backDesign;
  const back = compose(backDesign);
  const limits=d.triangle && triangleRows(d.triangle,d.gauge);
  const counts = [0, 0, 0, 0];
  const rows = front.map((line, r) => {
    const n = d.height - r;
    const section = !layout || n <= layout.left ? 'left' : n <= layout.left + layout.neck ? 'neck' : 'right';
    // Swap entire outside views before pairing. Swapping just the two yarns
    // at a stitch would mirror lettering and put off-centre motifs on the wrong side.
    const reverse = layout?.swapFaces?.[section];
    const [faceA, faceB] = reverse ? [back[r], line] : [line, back[r]];
    let row = '';
    const bounds=limits?.[n-1];
    for (let x = 0; x < d.width; x++) {
      if (bounds && (x<bounds.left || x>=bounds.right)) { row+=CLEAR; continue; }
      const a = yarnCode(faceA[x], yarns, 'Front');
      // Both faces are viewed from outside. Pair physical stitches only here.
      const b = yarnCode(faceB[d.width - 1 - x], yarns, 'Back');
      const index = a === '1' ? (b === '0' ? 0 : 3) : (b === '1' ? 1 : 2);
      if (!bounds || (x>=bounds.from && x<bounds.to)) counts[index]++;
      row += index;
    }
    return row;
  });
  const chart: Grid = { width: d.width, height: d.height, palette: chartPalette(yarns), rows };
  return { backDesign, chart, counts, yarns };
}

// Convert the placement's local rows to physical PDF rows for chart navigation.
export function knittingRange(d: Design, layer: Layer) {
  const { layout } = d;
  if (layout && layer.section === 'neck') return { first: layout.left + layer.x + 1, last: layout.left + layer.x + layer.width };
  const h = layerHeight(layer);
  const last = layer.section === 'right' ? d.height - layer.bottom : layer.bottom + h;
  return { first: last - h + 1, last };
}
