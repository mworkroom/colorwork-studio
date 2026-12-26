import { memo, useLayoutEffect, useRef, useState } from 'react';
import { fabricColors, height, spans, type Colorways, type Way } from './colorways';
import { stitchRaster } from './fabric';

const Swatch = memo(function Swatch({ project, way, unit, flat }:{
  project:Colorways; way:Way; unit:number; flat:boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const {width,height,colorAt} = fabricColors(project,way);
    const target = document.createElement('canvas');
    if (flat) {
      target.width = width;
      target.height = height;
      const ctx = target.getContext('2d')!;
      for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
        ctx.fillStyle = colorAt(x,y);
        ctx.fillRect(x,y,1,1);
      }
    } else {
      // Pad with the end rows so the first and last bands do not bleed into one another.
      const tile = stitchRaster(width,height+2,project.direction,unit*2,
        (x,y) => colorAt(x,Math.max(0,Math.min(height-1,y-1))));
      const pitch = tile.width / width;
      target.width = tile.width;
      target.height = pitch * height;
      target.getContext('2d')!.putImageData(new ImageData(tile.pixels,tile.width,tile.height),0,-pitch);
    }
    const sheet = canvas.current!;
    sheet.width = flat ? way.width : Math.min(3072,way.width*target.width/width);
    sheet.height = target.height;
    const ctx = sheet.getContext('2d')!;
    const pattern = ctx.createPattern(target,'repeat-x')!;
    pattern.setTransform(new DOMMatrix().scale(sheet.width*width/(way.width*target.width),1));
    ctx.fillStyle = pattern;
    ctx.fillRect(0,0,sheet.width,sheet.height);
  },[project,way,unit,flat]);
  return <canvas ref={canvas} aria-hidden="true" style={{imageRendering:flat?'pixelated':'auto'}}/>;
});

type Props = {
  project:Colorways; way:Way; flat:boolean; zoom:number; maxRows:number; maxWidth:number; maxBands:number;
  selection?:number[]; pick?:(index:number, extend:boolean)=>void;
};

export function ColorwayPreview({project,way,flat,zoom,maxRows,maxWidth,maxBands,selection,pick}:Props) {
  const area = useRef<HTMLDivElement>(null);
  const [size,setSize] = useState({width:400,height:500});
  useLayoutEffect(()=>{
    const observer = new ResizeObserver(([{contentRect}])=>{
      if (contentRect.width && contentRect.height) setSize(contentRect);
    });
    observer.observe(area.current!);
    return ()=>observer.disconnect();
  },[]);
  const {stitches,rows} = project.gauge;
  const ratio = stitches / rows;
  const fit = Math.min((size.width-78)/maxWidth,(size.height-30)/(maxRows*ratio));
  const unit = Math.max(.0001,fit)*zoom;
  const total = height(way);
  const rowHeight = unit*ratio;
  const ranges = spans(way);
  // Both pieces start at the same height. Keep a single number column;
  // spread crowded labels into the margin and connect them to their rows.
  const spacing = Math.min(21,Math.max(18,(size.height-30)/maxBands));
  const space = Math.max(maxRows*rowHeight,maxBands*spacing);
  const top = (space-maxRows*rowHeight)/2;
  const centers = ranges.map(({start,end})=>(start+end)*rowHeight/2);
  const marks = centers.slice();
  let prev = -top-spacing/2;
  for (let i=0;i<marks.length;i++) {
    const latest = space-top-(marks.length-i-.5)*spacing;
    prev = marks[i] = Math.min(latest,Math.max(prev+spacing,centers[i]));
  }
  const first = selection?.[0], last = selection?.[1];
  const start = first===undefined ? undefined : Math.min(marks[first]-spacing/2,ranges[first].start*rowHeight);
  const end = last===undefined ? undefined : Math.max(marks[last]+spacing/2,ranges[last].end*rowHeight);
  useLayoutEffect(()=>{
    const view = area.current!;
    if(start===undefined || end===undefined || view.scrollHeight<=view.clientHeight) return;
    // Scroll inside the fabric only. Moving a band should not move the page
    // or the controls under the pointer, even on a narrow screen.
    const origin = view.querySelector('.cw-cloth')!.getBoundingClientRect().top - view.getBoundingClientRect().top;
    if(origin+start < 0 || end-start > view.clientHeight)
      view.scrollTop += origin+start;
    else if(origin+end > view.clientHeight)
      view.scrollTop += origin+end-view.clientHeight;
  },[start,end,top,size.height]);
  return <section className="cw-piece">
    <header><strong>{way.name || 'Untitled'}</strong>
      <span>{way.width} sts × {total} rows · {(way.width*10/stitches).toFixed(1)} × {(total*10/rows).toFixed(1)} cm</span>
    </header>
    <div className="cw-scroll" ref={area}>
      <div className="cw-paper" style={{paddingTop:top+14,minHeight:space+28}}>
        <div className="cw-cloth" style={{width:unit*way.width,height:rowHeight*total}}>
          <Swatch project={project} way={way} unit={unit} flat={flat}/>
          {ranges.map(({start,end},i) => {
            const active = selection && i >= selection[0] && i <= selection[1];
            const delta = marks[i]-centers[i];
            const label = <>
              <span className="cw-index" style={{top:marks[i]-start*rowHeight,lineHeight:(spacing-1)+'px'}}>{i+1}</span>
              {Math.abs(delta)>1 && <svg aria-hidden="true" width="20" height="1">
                <line x1="0" y1={delta} x2="20" y2="0" stroke="#92a3ae"/>
              </svg>}
            </>;
            const style = {top:start*rowHeight,height:(end-start)*rowHeight};
            return pick ? <button key={i} className="cw-stripe" style={style} aria-pressed={!!active}
              aria-label={'Band '+(i+1)} title={'Band '+(i+1)+' · rows '+(start+1)+'–'+end}
              onClick={e=>pick(i,e.shiftKey)}>{label}</button> :
              <div className="cw-stripe" style={style} key={i}>{label}</div>;
          })}
        </div>
      </div>
    </div>
  </section>;
}
