import { useMemo } from 'react';
import { bandRanges, inBand, triangleRows, triangleSize, type Mask } from './triangle';
import type { Canvas, Design, Layer } from './scarf';
import { placements } from './placementRepeat';
import { unitBox } from './repeatEditing';

function rect(x:number,y:number,w:number) {
  return w ? 'M'+x+' '+y+'h'+w+'v1h-'+w+'z' : '';
}

export function TriangleMask({design,mask,outsideOnly=false}: {design:Canvas; mask:Mask; outsideOnly?:boolean}) {
  const {triangle:t,gauge,width,height} = design;
  const paths = useMemo(()=>{
    if (!t || mask==='full') return;
    let outside='', border='', marks='', symbols='';
    for (const r of triangleRows(t,gauge)) {
      const y = height-r.row;
      outside += rect(0,y,r.left)+rect(r.right,y,width-r.right);
      border += rect(r.left,y,t.border)+rect(r.right-t.border,y,t.border);
      marks += rect(r.change,y,Math.abs(r.delta));
      for(let i=0;i<Math.abs(r.delta);i++) {
        const x = r.change+i;
        symbols += 'M'+(x+.2)+' '+(y+.5)+'h.6';
        if (r.delta>0) symbols += 'M'+(x+.5)+' '+(y+.2)+'v.6';
      }
    }
    return { outside, border, marks, symbols };
  },[t,gauge,width,height,mask]);
  if (!paths) return null;
  return <svg className="tri-mask" viewBox={'0 0 '+width+' '+height} preserveAspectRatio="none" aria-hidden="true">
    <path d={paths.outside} fill={mask==='gray'?'#d5dce2':'white'} />
    {!outsideOnly && <>
      <path d={paths.border} fill="#42847a" />
      <path d={paths.marks} fill="#f6c270" />
      <path d={paths.symbols} stroke="#422500" strokeWidth=".12" fill="none" />
    </>}
  </svg>;
}

export function SectionLines({design}: {design:Canvas}) {
  const {triangle:t,height,gauge} = design;
  if (!t) return null;
  const {bands,turn} = triangleSize(t,gauge);
  return <div className="tri-lines">
    {bands.slice(1).map(b=><div key={b.id} style={{bottom:b.bottom/height*100+'%'}} />)}
    <div className="tri-turn" style={{bottom:turn/height*100+'%'}} />
  </div>;
}

export function RowDetails({design,active,index,detail,mirrored}: {design:Design; active?:Layer; index:number; detail?:string; mirrored?:boolean}) {
  const t = design.triangle!;
  const rows = useMemo(()=>triangleRows(t,design.gauge),[t,design.gauge]);
  const r = rows[Math.max(0,Math.min(index-1,rows.length-1))];
  const band = bandRanges(t,design.height).find(b=>b.first<=r.row && b.last>=r.row)!;
  const unit = design.doubleKnit?'pairs':'sts';
  const column=(start:number,end:number)=>mirrored?start+1:design.width-end+1;
  const change=column(r.change,r.change+Math.abs(r.delta));
  let full=0, partial=0;
  const repeats = active?.repeat && inBand(design,active,r.row-1);
  if (repeats) {
    const tile = unitBox(design.layers,active);
    const view = {x:r.from,bottom:r.row-1,width:r.body,height:1};
    for (const p of placements(tile,active.repeat,view)) {
      if (p.x>=r.from && p.x+tile.width<=r.to) full++;
      else partial++;
    }
  }
  return <div className="tri-readout" aria-live="polite">
    <strong>Row {r.row} · {band.name} {r.row-band.bottom}</strong>
    {detail && <strong>{detail}</strong>}
    <span>{r.before} {r.delta ? (r.delta>0?'+ ':'− ')+Math.abs(r.delta) : 'plain'} → {r.after} {unit}</span>
    <span>Body {r.body}{r.body>0 && ' (cols '+column(r.from,r.to)+'–'+(column(r.from,r.to)+r.body-1)+')'}</span>
    {!!r.delta && <span>Change {change}{Math.abs(r.delta)>1?'–'+(change+Math.abs(r.delta)-1):''}</span>}
    <span>Border {r.border} · I-cord +{r.cord} sts</span>
    {repeats && <span>{full} full · {partial} partial</span>}
  </div>;
}
