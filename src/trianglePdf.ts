import type { Painter, PdfDocument } from './scarfPdf.ts';
import type { PdfLayout } from './pdfLayout.ts';
import { copies, tileFor } from './artworkEdits.ts';
import { unitBox } from './repeatEditing.ts';

type Shape=NonNullable<PdfDocument['shape']>;
type Row=Shape['rows'][number];
const change='#F6C270', border='#42847A', repeat='#9965D7', partial='#EA496C', section='#125787', turn='#008DC4';

export function drawShaping(p:Painter,layout:PdfLayout,r:Row,y:number) {
  const {left,cell,rowHeight:h}=layout;
  const w=r.border/2;
  if (w) {
    p.rect(left+r.left*cell,y,w*cell,h,border);
    p.rect(left+(r.right-w)*cell,y,w*cell,h,border);
  }
  for(let i=0;i<Math.abs(r.delta);i++) {
    const x=left+(r.change+i)*cell;
    p.rect(x,y,cell,h,change);
    const stroke=Math.min(cell,h)*.135;
    p.line(x+.18*cell,y+h/2,x+.82*cell,y+h/2,'#422500',stroke);
    if(r.delta>0) p.line(x+cell/2,y+.18*h,x+cell/2,y+.82*h,'#422500',stroke);
  }
}

// Repeat identities stay in full-chart coordinates across both page breaks
// and the turn. Only the drawable part of a tile receives an outline.
export function drawTriangle(p:Painter,layout:PdfLayout,shape:Shape,first:number,last:number,begin:number,end:number) {
  const {left,cell,rowHeight:h,bottom,width,height}=layout;
  const {source:d,rows,bands,mirrored}=shape;
  const t=d.triangle!;
  const y=(n:number)=>bottom-(n-first+1)*h;
  const x=(col:number)=>left+col*cell;
  const lo=last-end+1,hi=last-begin;
  const weight=Math.min(1.1,Math.min(h,cell)*.14);
  const seen=new Set<string>();
  for(const layer of d.layers) {
    const rule=layer.repeat;
    if (!layer.visible || !rule) continue;
    const group=rule.group;
    const together=group && !d.layers.some(l=>l.repeat?.group?.id===group.id && l.copyEdits);
    if (together && seen.has(group.id)) continue;
    if (together) seen.add(group.id);
    const box=together ? unitBox(d.layers,layer) : tileFor(layer);
    const band=bands.find(b=>b.id===layer.bandId);
    const min=Math.max(lo,band?.first ?? 1), max=Math.min(hi,band?.last ?? d.height);
    if (max<min) continue;
    for (const pos of copies(layer,box,{x:0,bottom:min-1,width:d.width,height:max-min+1})) {
      const low=pos.bottom+1, high=pos.bottom+box.height;
      const start=mirrored ? d.width-pos.x-box.width : pos.x;
      const stop=start+box.width;
      for(let n=Math.max(low,min);n<=Math.min(high,max);n++) {
        const row=rows[n-1];
        const a=Math.max(row.from,start), b=Math.min(row.to,stop);
        if (a>=b) continue;
        const top=y(n);
        const clipped=a>start || b<stop || low<(band?.first ?? 1) || high>(band?.last ?? d.height);
        const color=clipped?partial:repeat;
        p.line(x(a),top,x(a),top+h,color,weight);
        p.line(x(b),top,x(b),top+h,color,weight);
        if(n===low || n===(band?.first ?? 1))
          p.line(x(a),top+h,x(b),top+h,color,weight);
        if(n===high || n===(band?.last ?? d.height))
          p.line(x(a),top,x(b),top,color,weight);
      }
    }
  }
  // Include boundaries on both sheets when they coincide with a printed edge.
  function boundary(n:number,color:string,dashed:boolean) {
    if (n<lo-1 || n>hi) return;
    const at=y(n);
    if (dashed) {
      for (let a=left;a<width-left;a+=8) p.line(a,at,Math.min(a+5,width-left),at,color,1.2);
    } else p.line(left,at,width-left,at,color,1.1);
  }
  boundary(shape.turn,turn,false);
  for (const b of bands.slice(1)) boundary(b.bottom,section,true);

  const size=width<480?7.5:9;
  const direction=mirrored?'Odd rows L to R  /  Even R to L':'Odd rows R to L  /  Even L to R';
  p.text(direction,20,height-41,size,'left',true);
  p.text('Turn after '+shape.turn+'   /   Border '+t.border+' each   /   I-cord +'+(t.cord*2)+' sts',width-20,height-41,size,'right');
  const key=[['No stitch','#E2E8EE'],['+/- Shape',change],['Border',border],['Repeat',repeat],['Partial',partial],['Section',section],['Turn',turn]];
  key.forEach(([name,color],i)=>{
    const start=20+i*(width-40)/key.length;
    p.rect(start,height-30,8,8,color);
    p.text(name,start+11,height-26,size);
  });
}
