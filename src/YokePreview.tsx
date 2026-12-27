import { useEffect, useMemo, useRef, useState } from 'react';
import { colorLookup, type Yoke, type YokeRows } from './yoke';

const views={'1/4':Math.PI/4,'1/3':Math.PI/3,Full:Math.PI};
type View=keyof typeof views;

// Fit the visible arc to the available width. On a front view the center
// of the circle sits above the canvas, just beyond the neckline.
function frameFor(p:Yoke,active:YokeRows['active'],view:View,width:number){
  const half=views[view],full=view==='Full';
  const neck=(active[0]?.total??0)/(2*Math.PI);
  const gauge=p.gauge??p.patternGauge;
  const depth=active.length*(gauge?gauge.stitches/gauge.rows:.77);
  const outer=(width/2-2)/(full?1:Math.sin(half));
  const inner=outer*Math.min(.74,Math.max(.2,neck/(neck+depth||1)));
  const centerY=full?width/2:2-inner*Math.cos(half);
  return {half,outer,inner,centerY,width,height:Math.ceil(centerY+outer+2)};
}

// Sample the circular fabric by row and angle. Each course has its own
// stitch pitch, so absent chart cells take no space around the neck.
function draw(canvas:HTMLCanvasElement,p:Yoke,active:YokeRows['active'],topDown:boolean,frame:ReturnType<typeof frameFor>) {
  const {half,outer,inner,centerY,width,height}=frame;
  const ctx=canvas.getContext('2d')!;
  const img=ctx.createImageData(width,height), pixels=img.data;
  const color=colorLookup(p);
  const rings=active.map(r=>r.real.map(x=>parseInt(color(p.chart.cells[r.y][x]).slice(1),16)));
  const step=(outer-inner)/rings.length;
  for(let i=0;i<height;i++){
    const y=i+.5-centerY;
    for(let j=0;j<width;j++){
      const x=j+.5-width/2,r=Math.sqrt(x*x+y*y);
      if(r<inner||r>=outer)continue;
      const theta=Math.atan2(x,y);
      if(Math.abs(theta)>half)continue;
      const pos=(r-inner)/step, row=Math.floor(pos),ring=rings[row];
      if(!ring?.length)continue;
      const angle=(.5+theta/(2*Math.PI))*p.repeats;
      // Both sides of a boundary must use the same pitch, even when the
      // next course has more stitches. Otherwise the two zigzags overlap.
      const pitch=pos-row<.5?rings[row-1]?.length||ring.length:ring.length;
      const side=Math.abs(2*(angle*pitch%1)-1);
      // Bend the color boundary itself, so the V remains visible where
      // different colors interlock. At a shaping round resample by angle.
      const course=pos-(.5-side)*(topDown?-1:1);
      const adjacent=rings[Math.floor(course)];
      const yarn=adjacent?.length?adjacent:ring;
      const rgb=yarn[Math.floor(angle*yarn.length)%yarn.length];
      const ends=Math.min(1,Math.min(side,1-side)*10);
      const t=course-Math.floor(course);
      const shade=.6+.4*Math.sqrt(4*t*(1-t)*ends);
      const shine=Math.max(0,(shade-.86)*106);
      const k=4*(i*width+j);
      pixels[k]=(rgb>>16)*shade+shine;
      pixels[k+1]=((rgb>>8)&255)*shade+shine;
      pixels[k+2]=(rgb&255)*shade+shine;
      pixels[k+3]=255;
    }
  }
  ctx.putImageData(img,0,0);
}

export function YokePreview({p,data}:{p:Yoke;data:YokeRows}){
  const [top,setTop]=useState(p.direction==='top-down');
  const [view,setView]=useState<View>('1/3');
  const [zoom,setZoom]=useState(1);
  const width=zoom>1?1800:1200;
  const frame=useMemo(()=>frameFor(p,data.active,view,width),[p,data.active,view,width]);
  const ref=useRef<HTMLCanvasElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=scroll.current!;
    el.scrollTo((el.scrollWidth-el.clientWidth)/2,0);
  },[zoom,view]);
  useEffect(()=>{
    const id=requestAnimationFrame(()=>draw(ref.current!,p,data.active,top,frame));
    return ()=>cancelAnimationFrame(id);
  },[p,data.active,top,frame]);
  return <section className="yk-fabric">
    <div className="cw-between">
      <div className="segmented" aria-label="Stitch preview">{['V Bottom-up','∧ Top-down'].map((name,i)=>
        <button key={name} className={top===!!i?'active':''} aria-pressed={top===!!i} onClick={()=>setTop(!!i)}>{name}</button>)}</div>
      <div className="segmented" role="group" aria-label="Visible circumference">{(Object.keys(views) as View[]).map(key=>
        <button key={key} className={view===key?'active':''} aria-pressed={view===key} onClick={()=>setView(key)}>{key}</button>)}</div>
      <select aria-label="Preview zoom" value={zoom} onChange={e=>setZoom(+e.target.value)}>
        {[1,1.5,2,3,4].map(z=><option key={z} value={z}>{z===1?'Fit':z*100+'%'}</option>)}
      </select>
    </div>
    <div className="yk-scroll yk-circle" ref={scroll}>
      <canvas width={width} height={frame.height} ref={ref} aria-label={view+' yoke preview'}
        style={{width:'min('+zoom*100+'cqw, '+zoom*100*width/frame.height+'cqh)'}}/>
    </div>
    <div className="yk-note">{p.repeats} repeats around · {data.active.length} rounds</div>
  </section>;
}
