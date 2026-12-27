import { axisNumbers, SYMBOLS, type Chart, type PaletteEntry, type RepeatBox, type SymbolKind } from './model.ts';
import { CLEAR, CODES, type Motif } from './motif.ts';
import { compose, type Design, type Yarns } from './scarf.ts';
import { doubleChart, pairs } from './doubleKnitting.ts';
import { freezeTriangle, validKnitTriangle, type KnitTriangle } from './knitTriangle.ts';

export const directions = {round:'In the round', right:'Flat · start right', left:'Flat · start left'};
export type Direction = keyof typeof directions;
export const sources = {recolor:'Recolor', motif:'Motif editor', composer:'Projects'};
type Source = keyof typeof sources;
type Color = {hex:string; label:string};
export const NO_STITCH = -1;
export const TRANSPARENT = -2;
export type Face = 'Combined' | 'Side A' | 'Side B';

export function knitCount(n:number, double:boolean, short = false) {
  const unit = double ? (n === 1 ? 'pair' : 'pairs') : short ? 'sts' : (n === 1 ? 'stitch' : 'stitches');
  return n+' '+unit;
}

export type KnitMeta = {
  name:string; source:Source; sourceKey:string; sentAt:number; direction:Direction;
  width:number; height:number; first:number; step:number; preview:string[][];
  double:boolean; initialRow:number;
  yoke?:{repeats:number;direction:'top-down'|'bottom-up'};
};
export type KnitChart = {
  version:1|2; meta:KnitMeta; palette:Color[]; grid:number[][]; columns:number[];
  triangle?:KnitTriangle;
  symbols:Record<string,SymbolKind>; repeat:RepeatBox | null; yarns?:Yarns;
};
export type KnitEntry = {id:string; revision:number; meta:KnitMeta};
export type Position = {row:number; openedAt:number; chartRevision:number};
export type KnitItem = KnitEntry & {position?:Position; positionRevision:number};

function snapshot(source:Source, ids:string[], name:string, grid:number[][], palette:Color[], yarns?:Yarns):KnitChart {
  const height = grid.length, width = grid[0].length;
  const h = Math.min(32,height), w = Math.min(48,width);
  const preview = Array.from({length:h},(_,y) => {
    const line = grid[Math.floor((y+.5)*height/h)];
    return Array.from({length:w},(_,x) => palette[line[Math.floor((x+.5)*width/w)]]?.hex ?? '#E7EBEB');
  });
  const meta:KnitMeta = {
    source,sourceKey:JSON.stringify([source,...ids]),name,width,height,first:1,step:1,initialRow:1,
    preview,direction:source === 'composer' ? 'right' : 'round',sentAt:Date.now(),double:!!yarns,
  };
  return {version:1,meta,grid,palette,symbols:{},repeat:null,columns:axisNumbers(width,1,1),yarns};
}

export function fromRecolor(projectId:string, chart:Chart, colors:PaletteEntry[]) {
  const palette = colors.map(c => ({hex:c.color,label:c.label}));
  const ids = new Map(colors.map((c,i) => [c.id,i]));
  const fallback = new Map<string,number>();
  const symbols:KnitChart['symbols'] = {};
  const grid = chart.cells.map((line,y) => line.map((cell,x) => {
    if (cell.noStitch) return NO_STITCH;
    if (cell.symbol) symbols[y*chart.cols+x] = cell.symbol;
    const index = cell.groupId !== null ? ids.get(cell.groupId) : undefined;
    if (index !== undefined) return index;
    if (!fallback.has(cell.sourceColor)) {
      fallback.set(cell.sourceColor,palette.length);
      palette.push({hex:cell.sourceColor,label:cell.sourceColor});
    }
    return fallback.get(cell.sourceColor)!;
  }));
  const result = snapshot('recolor',[projectId,chart.id],chart.name,grid,palette);
  result.meta.first = result.meta.initialRow = axisNumbers(chart.rows,chart.rowStart,chart.rowStep)[chart.rows-1];
  result.meta.step = Math.abs(chart.rowStep) || 1;
  result.columns = axisNumbers(chart.cols,chart.colStart,chart.colStep);
  result.symbols = symbols;
  result.repeat = chart.repeat ? {...chart.repeat} : null;
  return result;
}

export function fromMotif(motif:Motif) {
  const palette = motif.palette.map((hex,i) => ({hex,label:CODES[i]}));
  const grid = motif.rows.map(row => Array.from(row,c => c === CLEAR ? TRANSPARENT : CODES.indexOf(c)));
  return snapshot('motif',[motif.id],motif.name,grid,palette);
}

export function fromComposer(projectId:string, projectName:string, design:Design) {
  const name = projectName + ' · ' + design.name;
  function finish(grid:number[][],palette:Color[],yarns?:Yarns) {
    const copy=snapshot('composer',[projectId,design.id],name,grid,palette,yarns);
    if (design.triangle) {
      copy.version=2;
      copy.triangle=freezeTriangle(design);
    }
    return copy;
  }
  if (design.doubleKnit) {
    const {chart,yarns} = doubleChart(design);
    const palette = chart.palette.map((hex,i) => ({hex,label:pairs[i].front+' / '+pairs[i].back}));
    return finish(chart.rows.map(row => Array.from(row,c=>c===CLEAR ? NO_STITCH : Number(c))),palette,{...yarns});
  }
  const palette:Color[] = [];
  const ids = new Map<string,number>();
  const grid = compose(design).map(row => row.map(hex => {
    if (hex===CLEAR) return NO_STITCH;
    if (!ids.has(hex)) {
      ids.set(hex,palette.length);
      palette.push({hex,label:hex});
    }
    return ids.get(hex)!;
  }));
  return finish(grid,palette);
}

export function colorAt(chart:KnitChart, y:number, x:number, face:Face) {
  if (!chart.yarns || face === 'Combined') return chart.palette[chart.grid[y][x]]?.hex;
  const back = face === 'Side B';
  const pair = pairs[chart.grid[y][back ? chart.meta.width-1-x : x]];
  if (!pair) return undefined;
  return (back ? pair.back : pair.front) === 'MC' ? chart.yarns.mc : chart.yarns.cc;
}

export function includesRow(meta:KnitMeta, row:number) {
  const offset = (row-meta.first)/meta.step;
  return Number.isInteger(offset) && offset >= 0 && offset < meta.height;
}

export function currentRow({meta,position,revision}:KnitItem) {
  return position?.chartRevision === revision && includesRow(meta,position.row) ? position.row : meta.initialRow;
}

export function startRow(meta:KnitMeta, prior?:KnitItem) {
  const row = prior && currentRow(prior);
  return row !== undefined && includesRow(meta,row) ? row : meta.first;
}

const hex = (s:string) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
export function validMeta(m:KnitMeta) {
  return !!m && typeof m.name === 'string' && !!m.name.trim() && typeof m.sourceKey === 'string'
    && Object.hasOwn(sources,m.source) && Object.hasOwn(directions,m.direction)
    && (m.yoke===undefined || (m.yoke && m.source==='composer' && m.direction==='round' && !m.double
      && Number.isInteger(m.yoke.repeats) && m.yoke.repeats>0 && m.yoke.repeats<=1024
      && ['top-down','bottom-up'].includes(m.yoke.direction)))
    && Number.isSafeInteger(m.sentAt) && !isNaN(new Date(m.sentAt).getTime()) && typeof m.double === 'boolean'
    && Number.isSafeInteger(m.first) && Number.isSafeInteger(m.step) && m.step > 0
    && Number.isInteger(m.width) && m.width > 0 && m.width <= 512
    && Number.isInteger(m.height) && m.height > 0 && m.height <= 4096 && includesRow(m,m.initialRow)
    && Array.isArray(m.preview) && m.preview.length === Math.min(32,m.height)
    && m.preview.every(row => Array.isArray(row) && row.length === Math.min(48,m.width) && row.every(hex));
}

export function readKnit(data:unknown):KnitChart {
  const c = data as KnitChart;
  if ((c?.version !== 1 && c?.version !== 2) || !validMeta(c.meta)) throw new Error('Unsupported Knit chart.');
  const {width,height} = c.meta;
  const box = c.repeat;
  if(c.meta.yoke && (c.version!==1||!box||box.top!==0||box.left!==0||box.right!==width-1||box.bottom!==height-1))
    throw new Error('Invalid Yoke repeat.');
  if (!Array.isArray(c.palette) || !c.palette.every(p => p && hex(p.hex) && typeof p.label === 'string')
    || c.meta.double !== !!c.yarns || (c.yarns && (c.palette.length !== 4 || !hex(c.yarns.mc) || !hex(c.yarns.cc)))
    || !Array.isArray(c.grid) || c.grid.length !== height || !c.grid.every(row => Array.isArray(row) && row.length === width &&
      row.every(i => Number.isInteger(i) && i >= (c.version===2 ? NO_STITCH : c.yarns ? 0 : TRANSPARENT) && i < c.palette.length))
    || !Array.isArray(c.columns) || c.columns.length !== width || !c.columns.every(Number.isSafeInteger)
    || !c.symbols || !Object.entries(c.symbols).every(([k,v]) => Number.isInteger(+k) && +k>=0 && +k<width*height && SYMBOLS.includes(v))
    || (box !== null && (!box || ![box.left,box.right,box.top,box.bottom].every(Number.isInteger)
      || box.left<0 || box.left>box.right || box.right>=width || box.top<0 || box.top>box.bottom || box.bottom>=height)))
    throw new Error('Invalid Knit chart.');
  if (c.version===2) {
    if (!c.triangle || c.meta.source!=='composer' || c.meta.direction==='round'
      || c.meta.first!==1 || c.meta.step!==1 || box!==null || Object.keys(c.symbols).length
      || !validKnitTriangle(c.triangle,c.grid,width,NO_STITCH))
      throw new Error('Invalid triangle chart.');
  } else if (c.triangle!==undefined) {
    throw new Error('Invalid triangle chart.');
  }
  return c;
}
