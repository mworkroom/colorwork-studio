import { CLEAR, CODES, type Grid } from './motif.ts';
import { copies, coords, copyBox, copyKey, edgeX, indices, tileFor, type CopyId, type Protection } from './artworkEdits.ts';
import { frontOutline, transformLayer, type Design, type Layer } from './scarf.ts';
import { bandRange, MAX_ROWS, shapeDesign, triangleRows, triangleSize } from './triangle.ts';
import { editPlacement, members, minRowGap, movePlacement, setRepeat } from './repeatEditing.ts';

export type Adjustment = {start:number; dx:number; dy:number; gapX:number; gapY:number};
export function initialAdjustment(d:Design,layer:Layer):Adjustment {
  return {start:d.triangle!.start,dx:0,dy:0,gapX:layer.repeat?.gapX ?? 0,gapY:layer.repeat?.gapY ?? 0};
}

// Each option starts from the same original. A nearest fit previously accepted
// by the user can be retained, but never silently replaced by a different size.
export function adjust(d:Design,layerId:string,a:Adjustment):Design {
  if (!d.triangle || !Object.values(a).every(Number.isInteger)) throw new Error('Enter whole numbers.');
  let next=d;
  if (a.start!==d.triangle.start) {
    const t={...d.triangle,start:a.start,end:d.triangle.decrease ? d.triangle.end : a.start};
    const size=triangleSize(t,d.gauge);
    const same=t.size==='width'?size.width===d.width:t.size==='length'?size.height===d.height:
      size.rising===triangleSize(d.triangle,d.gauge).rising;
    if (!same) throw new Error('This start count changes the locked size.');
    next=shapeDesign(d,t,d.gauge);
  }
  const l=next.layers.find(v=>v.id===layerId);
  if (!l) throw new Error('Choose a layer.');
  const moved=movePlacement(next,l,a.dx,a.dy);
  if (moved.x-l.x!==a.dx || moved.bottom-l.bottom!==a.dy) throw new Error('The origin would leave the chart.');
  let layers=editPlacement(next.layers,moved);
  const rule=l.repeat;
  const limit=rule?.group?MAX_ROWS:2*MAX_ROWS;
  if (a.gapY<minRowGap(l)) throw new Error('Row gap must be at least '+minRowGap(l)+' so repeats advance by one row or more.');
  if (a.gapX<0 || Math.max(a.gapX,a.gapY)>limit) throw new Error('Check the repeat gaps.');
  if (rule && (a.gapX!==rule.gapX || a.gapY!==rule.gapY)) {
    layers=setRepeat(layers,members(layers,moved),{...rule,gapX:a.gapX,gapY:a.gapY});
  }
  return {...next,layers};
}

export type Risk = 'edge'|'section'|'reserved';
export type ClipItem = {
  id:CopyId; key:string; name:string; x:number; bottom:number; width:number; height:number;
  edge:number; section:number; reserved:number; fresh:number; first:number; last:number;
  focusX:number; focusRow:number; hidden:boolean;
};
export type ClipReport = {
  cut:number; edge:number; section:number; reserved:number; fresh:number; checked:number;
  margin:number|null; items:ClipItem[]; fixed:number; hidden:number;
  // The reference only needs indices, not a pixel grid per repeat.
  visible:Set<string>; losses:Map<string,Set<number>>;
};

const keyFor=(id:CopyId)=>id.layerId+':'+copyKey(id);
export function cellColor(grid:Grid,x:number,y:number,override?:string) {
  const code=override ?? grid.rows[grid.height-1-y][x];
  return code===CLEAR ? undefined : code.startsWith('#') ? code : grid.palette[CODES.indexOf(code)];
}
function protectedCell(p:Protection|undefined,bg:string,area:Set<string>|undefined,color:string|undefined,x:number,y:number) {
  if (!color || p?.kind==='ignore') return false;
  if (p?.kind==='area') return area!.has(coords(x,y));
  return p?.kind==='color' ? color.toUpperCase()===p.color.toUpperCase() : color.toUpperCase()!==bg;
}

type Mark=(x:number,y:number,color:string|undefined,risk?:Risk)=>void;

// Use the pre-mask motif, after scaling, flips and copy edits. Work from
// protected cells, not rectangular bounds. Ignore repeats entirely beyond
// the fabric unless explicitly placed, edited, or lost from the baseline.
export function checkClipping(d:Design,focusId:string,base?:ClipReport,detail?:{item:ClipItem;mark:Mark}):ClipReport {
  const t=d.triangle!;
  const rows=triangleRows(t,d.gauge);
  const outline=frontOutline(d,'canvas');
  const report:ClipReport={cut:0,edge:0,section:0,reserved:0,fresh:0,checked:0,margin:null,
    items:[],fixed:0,hidden:0,visible:new Set(),losses:new Map()};
  const missing=base && !detail ? new Set(base.visible) : undefined;
  const bg=d.background.toUpperCase();
  const fixed=d.chartEdits;
  if (!detail) for (const [key,color] of Object.entries(fixed ?? {})) {
    if (color===CLEAR || color.toUpperCase()===bg) continue;
    const [distance,y]=indices(key), x=edgeX(d,distance);
    const r=rows[y];
    if (!r || x<r.from || x>=r.to) report.fixed++;
  }
  for (const l of d.layers) {
    if (!l.visible || l.protection?.kind==='ignore' || (detail && l.id!==detail.item.id.layerId)) continue;
    const grid=transformLayer(l,outline);
    const band=bandRange(t,d.height,l.bandId);
    const view={x:0,bottom:band?.bottom ?? 0,width:d.width,height:band?.rows ?? d.height};
    const tile=tileFor(l), {width,height}=tile;
    const area=l.protection?.kind==='area'?new Set(l.protection.cells):undefined;
    const source=Array.from({length:height},(_,y)=>Array.from({length:width},(_,x)=>{
      const c=cellColor(grid,x,y);
      return protectedCell(l.protection,bg,area,c,x,y) ? c : undefined;
    }));
    const visited=new Set<string>();
    function inspect(id:CopyId,x:number,bottom:number) {
      const key=keyFor(id);
      const edit=l.repeat && l.copyEdits?.[copyKey(id)];
      const anchor=!id.row && !id.col;
      if (edit || anchor) visited.add(key);
      missing?.delete(key);
      let margin=Infinity, inside=0, total=0, intersects=false;
      let item:ClipItem|undefined;
      let losses:Set<number>|undefined;
      const previous=base?.losses.get(key);
      for (let j=0;j<height;j++) {
        const b=bottom+j, r=rows[b];
        const outOfBand=band && (b<band.bottom || b>=band.last);
        for (let i=0;i<width;i++) {
          const col=x+i;
          const override=edit?.cells[coords(i,j)];
          const c=cellColor(grid,i,j,override);
          const onShape=!outOfBand && r && col>=r.left && col<r.right;
          // A copy can still be present even if its entire protected area
          // (for example a single eye) has crossed the edge.
          if (onShape && c && c.toUpperCase()!==bg) intersects=true;
          // A fixed stitch replaces the motif on the chart. Check it once,
          // independently, even when a later resize hides that stitch.
          const pin=fixed?.[coords(edgeX(d,col),b)];
          if (pin!==undefined && !outOfBand) {
            detail?.mark(i,j,pin===CLEAR?d.background:pin);
            continue;
          }
          if (!(override===undefined ? source[j][i] : protectedCell(l.protection,bg,area,c,i,j))) {
            detail?.mark(i,j,c);
            continue;
          }
          const risk:Risk|undefined=outOfBand?'section':!onShape?'edge':
            col<r.from || col>=r.to?'reserved':undefined;
          detail?.mark(i,j,c,risk);
          total++;
          if (risk!=='edge' && risk!=='section') inside++;
          if (!outOfBand && r) margin=Math.min(margin,edgeX(d,col));
          if (!risk) continue;
          item ??= {id,key,name:l.source.name,x,bottom,width,height,edge:0,section:0,reserved:0,fresh:0,
            first:b+1,last:b+1,focusX:col,focusRow:b+1,hidden:false};
          item[risk]++;
          item.last=b+1;
          if (risk!=='reserved') {
            const index=j*width+i;
            if (base && !previous?.has(index)) item.fresh++;
            if (!base) (losses ??= new Set()).add(index);
          }
        }
      }
      if (!total || (!inside && !intersects && !anchor && !edit && !base?.visible.has(key))) return;
      if (inside && !base) report.visible.add(key);
      if (l.id===focusId && margin!==Infinity) report.margin=Math.min(report.margin ?? Infinity,margin);
      report.checked++;
      if (!item) return;
      item.hidden=!inside;
      if (!inside) report.hidden++;
      if (losses) report.losses.set(key,losses);
      report.edge+=item.edge;
      report.section+=item.section;
      report.reserved+=item.reserved;
      report.fresh+=item.fresh;
      report.items.push(item);
    }
    function inspectById(id:CopyId) {
      const pos=l.repeat?copyBox(l,id):tile;
      if (pos) inspect(id,pos.x,pos.bottom);
    }
    if (detail) {
      inspectById(detail.item.id);
      continue;
    }
    for (const p of copies(l,tile,view)) inspect({layerId:l.id,row:p.row,col:p.col},p.x,p.bottom);
    const consider=(row:number,col:number)=>{
      const id={layerId:l.id,row,col};
      if (!visited.has(keyFor(id))) inspectById(id);
    };
    consider(0,0);
    if (l.repeat) for (const k of Object.keys(l.copyEdits ?? {})) {
      const [row,col]=indices(k);
      consider(row,col);
    }
    // A suggestion cannot win simply by pushing a previous repeat offscreen.
    if (missing) for (const key of missing) if (key.startsWith(l.id+':')) {
      const [row,col]=indices(key.slice(l.id.length+1));
      inspectById({layerId:l.id,row,col});
    }
  }
  report.cut=report.edge+report.section;
  report.items.sort((a,b)=>b.fresh-a.fresh || b.edge+b.section-a.edge-a.section || a.first-b.first || a.x-b.x);
  return report;
}
