import { CLEAR, MAX_SIDE } from './motif.ts';
import { placements, placementAt, type PlacementBox } from './placementRepeat.ts';
import { layerHeight, transformLayer, type Canvas, type Design, type Layer } from './scarf.ts';
import { bandRange, inBand, MAX_ROWS, MAX_WIDTH, triangleRows } from './triangle.ts';

export type Cells = Record<string,string>;
export type CopyEdit = { dx:number; dy:number; cells:Cells };
export type CopyEdits = Record<string,CopyEdit>;
export type CopyId = { layerId:string; row:number; col:number };
export type Cell = { x:number; bottom:number };
export type Brush = 'move' | 'paint' | 'erase' | 'restore';
export type Mode = 'layout' | 'copy' | 'chart';
export type RowLimits = ReturnType<typeof triangleRows>;

export const coords = (a:number,b:number)=>a+','+b;
export const indices = (key:string)=>key.split(',').map(Number);
export const copyKey = (id:Pick<CopyId,'row'|'col'>)=>coords(id.row,id.col);
const offsetLimit = MAX_ROWS*4;
const integer = (n:number)=>Number.isInteger(n) && Math.abs(n)<=offsetLimit;
const record = (v:unknown)=>!!v && typeof v==='object' && !Array.isArray(v);
function validCells(cells:Cells,w:number,h:number) {
  return record(cells) && Object.entries(cells).every(([k,c])=>{
    const [x,y] = indices(k);
    return k===coords(x,y) && integer(x) && integer(y) && x>=0 && x<w && y>=0 && y<h &&
      typeof c==='string' && (c===CLEAR || /^#[\da-f]{6}$/i.test(c));
  });
}
export const validChartEdits = (cells:Cells)=>validCells(cells,MAX_WIDTH,MAX_ROWS);
export type Protection = {kind:'color'; color:string} | {kind:'area'; cells:string[]} | {kind:'ignore'};
export function validProtection(p:Protection) {
  if (!p || typeof p!=='object' || Array.isArray(p)) return false;
  if (p.kind==='color') return typeof p.color==='string' && /^#[\da-f]{6}$/i.test(p.color);
  if (p.kind==='ignore') return true;
  return p.kind==='area' && Array.isArray(p.cells) && p.cells.length<=MAX_SIDE*MAX_SIDE &&
    new Set(p.cells).size===p.cells.length && p.cells.every(k=>{
      if (typeof k!=='string') return false;
      const [x,y]=indices(k);
      return k===coords(x,y) && [x,y].every(v=>Number.isInteger(v) && v>=0 && v<MAX_SIDE);
    });
}

export function validCopyEdits(edits:CopyEdits) {
  return record(edits) && Object.entries(edits).every(([k,v])=>{
    const [row,col] = indices(k);
    // Long diagonals can have very large column indices at the visible edge.
    return k===coords(row,col) && [row,col].every(n=>Number.isInteger(n) && Math.abs(n)<=1_000_000_000) &&
      record(v) && integer(v.dx) && integer(v.dy) && validCells(v.cells,MAX_SIDE,MAX_SIDE);
  });
}

export function tileFor(l:Layer):PlacementBox {
  return { x:l.x,bottom:l.bottom,width:l.width,height:layerHeight(l) };
}
export function copyBox(l:Layer,id:Pick<CopyId,'row'|'col'>) {
  const tile = tileFor(l);
  const p = placementAt(tile,l.repeat,id.row,id.col);
  if (!p) return;
  const edit = l.copyEdits?.[copyKey(id)];
  return {...tile,x:p.x+(edit?.dx ?? 0),bottom:p.bottom+(edit?.dy ?? 0)};
}

// Modified copies take precedence over ordinary neighbours in the same layer.
// A transparent cell reveals whatever was already drawn underneath.
export function* copies(l:Layer,tile:PlacementBox,view:PlacementBox):
  Generator<Cell & {row:number;col:number;edit?:CopyEdit}> {
  const edits = l.copyEdits;
  if (!edits || !l.repeat) {
    yield* placements(tile,l.repeat,view);
    return;
  }
  for (const p of placements(tile,l.repeat,view)) {
    if (!edits[copyKey(p)]) yield p;
  }
  for (const [key,edit] of Object.entries(edits)) {
    const [row,col] = indices(key);
    const p = placementAt(tile,l.repeat,row,col);
    if (!p) continue;
    const x = p.x+edit.dx, bottom = p.bottom+edit.dy;
    if (x<view.x+view.width && x+tile.width>view.x && bottom<view.bottom+view.height && bottom+tile.height>view.bottom)
      yield {x,bottom,row,col,edit};
  }
}

export function pickCopy(d:Canvas,cell:Cell,preferred?:string,onlyRepeats=true) {
  const {x,bottom} = cell;
  let fallback:CopyId | undefined;
  const layers = d.layers.slice().reverse();
  if (preferred) layers.sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));
  for (const l of layers) {
    if (!l.visible || (onlyRepeats && !l.repeat) || !inBand(d,l,bottom)) continue;
    const tile = tileFor(l);
    let hit:CopyId | undefined;
    let grid:ReturnType<typeof transformLayer> | undefined;
    for (const p of copies(l,tile,{x,bottom,width:1,height:1})) {
      const id = {layerId:l.id,row:p.row,col:p.col};
      if (onlyRepeats) fallback ??= id;
      const color = p.edit?.cells[coords(x-p.x,bottom-p.bottom)] ??
        (grid ??= transformLayer(l)).rows[tile.height-1-(bottom-p.bottom)][x-p.x];
      if (color!==CLEAR) hit = id;
    }
    if (hit) return hit;
  }
  return fallback;
}

// Chart coordinates count from the fixed edge. The conversion is its own inverse.
export function edgeX(d:Pick<Canvas,'width'|'triangle'>,x:number) {
  return d.triangle?.fixed==='right' ? d.width-1-x : x;
}
export function inBody(rows:RowLimits, x:number, bottom:number) {
  const row = rows[bottom];
  return !!row && x>=row.from && x<row.to;
}

function replaceCopy(l:Layer,id:CopyId,edit?:CopyEdit) {
  const edits = {...l.copyEdits};
  if (edit && (edit.dx || edit.dy || Object.keys(edit.cells).length)) edits[copyKey(id)] = edit;
  else delete edits[copyKey(id)];
  return {...l,copyEdits:Object.keys(edits).length?edits:undefined};
}
export function resetCopy(d:Design,id:CopyId) {
  return {...d,layers:d.layers.map(l=>l.id===id.layerId ? replaceCopy(l,id) : l)};
}

export function moveCopy(d:Design,id:CopyId,dx:number,dy:number,group=false):Design {
  const layer = d.layers.find(l=>l.id===id.layerId);
  if (!layer || !copyBox(layer,id) || (!dx && !dy)) return d;
  const groupId = group && layer.repeat?.group?.id;
  const members = d.layers.filter(l=>l===layer || (groupId && groupId===l.repeat?.group?.id));
  for (const l of members) {
    const old = l.copyEdits?.[copyKey(id)];
    if (!integer((old?.dx ?? 0)+dx) || !integer((old?.dy ?? 0)+dy)) return d;
  }
  const layers = d.layers.map(l=>{
    if (l!==layer && (!groupId || groupId!==l.repeat?.group?.id)) return l;
    const edit = l.copyEdits?.[copyKey(id)] ?? {dx:0,dy:0,cells:{}};
    return replaceCopy(l,id,{...edit,dx:edit.dx+dx,dy:edit.dy+dy});
  });
  return {...d,layers};
}

// One pointer stroke is one immutable change, including any interpolated cells.
export function paintCells(d:Design,id:CopyId | undefined,points:Cell[],color:string | undefined,rows:RowLimits,full=false):Design {
  const layer = id && d.layers.find(l=>l.id===id.layerId);
  const box = id && layer && copyBox(layer,id);
  if (id && (!layer?.visible || !box)) return d;
  const edit = id && layer?.copyEdits?.[copyKey(id)];
  const cells = {...(id ? edit?.cells : d.chartEdits)};
  let changed = false;
  const band = d.triangle && bandRange(d.triangle,d.height,layer?.bandId);
  for (const {x,bottom} of points) {
    if (x<0 || x>=d.width || bottom<0 || bottom>=d.height) continue;
    if (!(id && full) && !inBody(rows,x,bottom)) continue;
    if (band && (bottom<band.bottom || bottom>=band.last)) continue;
    if (box && (x<box.x || x>=box.x+box.width || bottom<box.bottom || bottom>=box.bottom+box.height)) continue;
    const key = box ? coords(x-box.x,bottom-box.bottom) : coords(edgeX(d,x),bottom);
    if (color===cells[key]) continue;
    if (color===undefined) delete cells[key]; else cells[key]=color;
    changed = true;
  }
  if (!changed) return d;
  if (!id) return {...d,chartEdits:Object.keys(cells).length?cells:undefined};
  return {...d,layers:d.layers.map(l=>l===layer ? replaceCopy(l,id,{dx:edit?.dx ?? 0,dy:edit?.dy ?? 0,cells}) : l)};
}

export function editStatus(d:Design,rows:RowLimits) {
  const fixed = Object.keys(d.chartEdits ?? {});
  const hidden = fixed.filter(k=>{
    const [distance,bottom] = indices(k);
    return !inBody(rows,edgeX(d,distance),bottom);
  }).length;
  const items = d.layers.flatMap(l=>Object.entries(l.copyEdits ?? {}).map(([key,edit])=>{
    const [row,col] = indices(key);
    const id = {layerId:l.id,row,col};
    const box = copyBox(l,id);
    const band = d.triangle && bandRange(d.triangle,d.height,l.bandId);
    const cells = Object.keys(edit.cells);
    let visible = false, clipped = 0;
    if (box && l.visible) {
      const start = Math.max(band?.bottom ?? 0,box.bottom);
      const end = Math.min(band?.last ?? d.height,box.bottom+box.height);
      for (let y=start;y<end;y++) {
        if (Math.max(box.x,rows[y].from)<Math.min(box.x+box.width,rows[y].to)) {visible=true;break;}
      }
      for (const k of cells) {
        const [x,y] = indices(k);
        const b = y+box.bottom;
        if (x>=box.width || y>=box.height || b<start || b>=end || !inBody(rows,x+box.x,b)) clipped++;
      }
    }
    return {id,box,name:l.source.name,visible,clipped,count:cells.length};
  }));
  return {fixed:fixed.length,hidden,items};
}
