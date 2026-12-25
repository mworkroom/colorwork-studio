import type { Design } from './scarf.ts';
import { unitBox } from './repeatEditing.ts';
import { placements } from './placementRepeat.ts';
import { copyBox, indices } from './artworkEdits.ts';
import { MAX_ROWS, MAX_WIDTH, rowGeometry, triangleRows, triangleSize } from './triangle.ts';

type Period = { span:number; phase:number };
type FrozenRow = { after:number; delta:number; period?:Period };
export type KnitTriangle = {
  fixed:'left'|'right'; border:number; cord:number; turn:number;
  sections:{ first:number; name:string }[];
  rows:FrozenRow[]; // cast-on first, unlike the top-down color grid
};

// A displaced copy or competing alignments make the marker positions ambiguous.
// The chart is already painted, so this affects only the repeat guide.
export function freezeTriangle(d:Design):KnitTriangle {
  const t=d.triangle!;
  const {turn,bands}=triangleSize(t,d.gauge);
  const rows:FrozenRow[]=triangleRows(t,d.gauge).map(({after,delta})=>({after,delta}));
  const periods:(Period|null|undefined)[]=[];
  const groups=new Set<string>();
  for (const layer of d.layers) {
    const rule=layer.repeat;
    if (!layer.visible || !rule || rule.axis==='vertical') continue;
    const band=bands.find(b=>b.id===layer.bandId);
    const lo=band?.bottom ?? 0, hi=band?.last ?? d.height;
    if (rule.turns) {
      for (let i=lo;i<hi;i++) periods[i]=null;
      continue;
    }
    // A moved copy only disrupts the rows it left or now occupies.
    for (const [key,{dx,dy}] of Object.entries(layer.copyEdits ?? {})) {
      if (!dx && !dy) continue;
      const [row,col]=indices(key);
      const moved=copyBox(layer,{row,col});
      if (!moved) continue;
      for (const bottom of [moved.bottom-dy,moved.bottom]) {
        for (let i=Math.max(lo,bottom);i<Math.min(hi,bottom+moved.height);i++) periods[i]=null;
      }
    }
    if (rule.group) {
      if (groups.has(rule.group.id)) continue;
      groups.add(rule.group.id);
    }
    const tile=unitBox(d.layers,layer);
    const span=tile.width+rule.gapX;
    // Exactly one origin per horizontal period. Include negative vertical
    // copies and any overlapping staggered bands in the agreement check.
    for (const p of placements(tile,rule,{x:0,bottom:lo,width:span,height:hi-lo})) {
      if (p.x<0) continue;
      const phase=p.x;
      for (let i=Math.max(lo,p.bottom);i<Math.min(hi,p.bottom+tile.height);i++) {
        const prev=periods[i];
        if (prev===undefined) periods[i]={span,phase};
        else if (prev && (prev.span!==span || prev.phase!==phase)) periods[i]=null;
      }
    }
  }
  periods.forEach((period,i)=>{if (period) rows[i].period=period;});
  return {fixed:t.fixed,border:t.border,cord:t.cord,turn,rows,sections:bands.map(({first,name})=>({first,name}))};
}

export function knitRow(t:KnitTriangle,width:number,offset:number) {
  const {after,delta,period}=t.rows[offset];
  const bounds=rowGeometry(t,width,after,delta);
  const edges:number[]=[];
  let full=0, leftPart=0, rightPart=0;
  if (period) {
    const {span,phase}=period;
    const first=phase+Math.ceil((bounds.from-phase)/span)*span;
    full=Math.max(0,Math.floor((bounds.to-first)/span));
    leftPart=Math.min(bounds.body,first-bounds.from);
    rightPart=bounds.body-leftPart-full*span;
    for (let edge=first;edge<bounds.to;edge+=span) if (edge>bounds.from) edges.push(edge);
  }
  return {...bounds,period,edges,full,leftPart,rightPart};
}

const whole=(n:number,min:number,max:number)=>Number.isInteger(n) && n>=min && n<=max;
export function validKnitTriangle(t:KnitTriangle,grid:number[][],width:number,noStitch:number) {
  const height=grid.length;
  if (!t || width>MAX_WIDTH || !['left','right'].includes(t.fixed) || !whole(t.turn,1,height-1)
    || !whole(t.border,0,MAX_WIDTH/2) || !whole(t.cord,0,MAX_WIDTH)
    || !Array.isArray(t.sections) || !t.sections.length || t.sections.length>height
    || !t.sections.every((s,i)=>s && typeof s.name==='string' && s.name.trim() &&
      (i===0 ? s.first===1 : whole(s.first,t.sections[i-1].first+1,height)))
    || !Array.isArray(t.rows) || t.rows.length!==height) return false;
  return t.rows.every((r,i)=>{
    if (!r || !whole(r.after,1,width) || !whole(r.delta,i<t.turn?0:-width,i<t.turn?width:0)
      || !whole(r.after-r.delta,1,width) || (i>0 && r.after-r.delta!==t.rows[i-1].after)
      || (i===t.turn-1 && r.after!==width)) return false;
    const p=r.period;
    if (p!==undefined && (!p || !whole(p.span,1,3*MAX_ROWS) || !whole(p.phase,0,p.span-1))) return false;
    const b=rowGeometry(t,width,r.after,r.delta);
    return b.body>=0 && grid[height-1-i].every((v,x)=>
      x<b.left || x>=b.right ? v===noStitch : v>=0);
  });
}
