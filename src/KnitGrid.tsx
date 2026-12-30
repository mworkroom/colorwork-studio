import { memo, useLayoutEffect, useRef, useState } from 'react';
import { Glyph } from './glyphs';
import { colorAt, NO_STITCH, type Face, type KnitChart } from './knit';
import { readsFromRight, type GuideGroup } from './knitSequence';
import { knitRow } from './knitTriangle';
import { clamp, followRow, highlighters, maxZoom, rowLayout, snapMarker, type ViewOptions } from './knitView';

type GridProps = {
  chart:KnitChart; face:Face; active:number; choose:(row:number)=>void;
  view:ViewOptions; change:(patch:Partial<ViewOptions>)=>void; covered:number;
  group?:GuideGroup;
  recenter:number; scrollKey:string; reportScale:(scale:{cell:number;min:number})=>void;
};

// Keep the stitch drawing stable while the highlight, markers or viewport move.
const Stitches = memo(function Stitches({chart,y,cell,face}:{chart:KnitChart;y:number;cell:number;face:Face}) {
  const paths = new Map<string,string>();
  const marks = [];
  const {triangle,meta:{width,height}}=chart;
  const offset=height-1-y;
  const row=triangle && knitRow(triangle,width,offset);
  const back=face==='Side B';
  for (let x=0;x<width;x++) {
    const col=back ? width-1-x : x;
    const index=chart.grid[y][col];
    const change=row && col>=row.change && col<row.change+Math.abs(row.delta);
    const border=row && col>=row.left && col<row.right && (col<row.from || col>=row.to);
    const fill = change ? '#f6c270' : border ? '#42847a' : colorAt(chart,y,x,face) ?? (row?'#d5dce2':'#eef1f3');
    paths.set(fill,(paths.get(fill) ?? '')+'M'+x*cell+' 0h'+cell+'v'+cell+'h-'+cell+'Z');
    const kind = chart.symbols[y*chart.meta.width+x];
    if (kind) marks.push(<Glyph key={x} kind={chart.meta.yoke&&kind==='M1'?'M':kind} x={x*cell} size={cell}/>);
    if (row && change) marks.push(<path key={x} stroke="#422500" strokeWidth={Math.max(1,cell*.12)}
      d={'M'+(x+.2)*cell+' '+cell*.5+'h'+cell*.6+(row.delta>0?'m-'+cell*.3+' -'+cell*.3+'v'+cell*.6:'')}/>);
    if (!row && index === NO_STITCH) marks.push(<path key={x} stroke="#67757c" strokeWidth={1.6}
      d={'M'+(x+.29)*cell+' '+cell*.29+'l'+cell*.42+' '+cell*.42+'m0 -'+cell*.42+'l-'+cell*.42+' '+cell*.42}/>);
  }
  return <>
    {Array.from(paths,([fill,d]) => <path key={fill} fill={fill} d={d} stroke={cell>=8?'#828c9577':'none'}/>)}
    {marks}
    {row && row.edges.length>0 && <path stroke="#9954d5" strokeWidth={Math.min(2,cell/3)} strokeDasharray="4 2"
      d={row.edges.map(edge=>'M'+(back?width-edge:edge)*cell+' 0v'+cell).join('')}/>}
  </>;
});

export function KnitGrid({chart,face,active,choose,view,change,covered,recenter,reportScale,scrollKey,group}:GridProps) {
  const {meta:{height,width,first,step},repeat} = chart;
  const ref = useRef<HTMLDivElement>(null);
  const [top,setTop] = useState(0);
  const [size,setSize] = useState({w:0,h:0});
  const label = (y:number) => first+(height-1-y)*step;
  const margin = Math.max(44,Math.max(String(first).length,String(label(0)).length)*10+12);
  const fit = Math.max(1,Math.floor((size.w-2*margin)/width));
  const min = Math.min(8,fit);
  const cell = view.zoom === 'auto' ? clamp(fit,18,44) :
    clamp(view.zoom === 'fit' ? fit : view.zoom,min,maxZoom);
  const span = width*cell+margin*2;
  const layout = rowLayout(size.h,covered,cell,height,view.fixed);
  const start = clamp(Math.floor((top-layout.top)/cell)-2,0,height);
  const end = clamp(Math.ceil((top+size.h-layout.top)/cell)+2,start,height);
  const stride = Math.ceil((Math.max(...chart.columns.map(n => String(n).length))*8.5+3)/cell);
  const combined = chart.meta.double && face === 'Combined';
  // Alternate labels have twice as much room on each side. Thin each side
  // independently when zoomed out so both directions remain visible.
  const lanes = combined && chart.meta.direction !== 'round' ? 2 : 1;
  const rowStride = Math.ceil(17/(cell*lanes));
  const last = useRef<{cell:number;w:number;left:number} | null>(null);
  const pinch = useRef<{distance:number;cell:number} | null>(null);
  const ignoreTap = useRef(0);
  const restored = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({w:el.clientWidth,h:el.clientHeight});
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  },[]);
  useLayoutEffect(() => {
    if (!size.w) return;
    const el = ref.current!;
    const prev = last.current;
    if (!prev) el.scrollLeft = el.scrollWidth;
    else if (prev.cell !== cell || prev.w !== size.w) {
      const oldSpan = prev.cell*width+margin*2;
      const center = oldSpan <= prev.w ? width/2 : (prev.left+prev.w/2-margin)/prev.cell;
      el.scrollLeft = margin+center*cell-size.w/2;
    }
    last.current = {cell,w:size.w,left:el.scrollLeft};
    reportScale({cell,min});
  },[cell,size.w,width,margin,min,reportScale]);
  const {anchor,safe,top:pad,bottom} = layout;
  useLayoutEffect(() => {
    const el = ref.current!;
    if (!size.h || !size.w) return;
    if (!restored.current) {
      restored.current = true;
      try {
        const saved = JSON.parse(localStorage.getItem(scrollKey) ?? 'null');
        if (saved && Number.isFinite(saved.left)) el.scrollLeft = saved.left;
        if (!view.fixed && saved?.active === active && Number.isFinite(saved.y)) {
          el.scrollTop = pad+active*cell-clamp(saved.y,0,safe-cell);
        }
      } catch { /* Default to the active row. */ }
    }
    el.scrollTop = followRow({anchor,safe,top:pad,bottom},active,cell,el.scrollTop,view.fixed);
    setTop(el.scrollTop);
  },[active,cell,anchor,safe,pad,bottom,view.fixed,recenter,size.h,size.w,scrollKey]);

  // Only pan when the new group would be outside the zoomed viewport.
  useLayoutEffect(() => {
    if (!group || !size.w) return;
    const el = ref.current!;
    const left = margin+group.left*cell;
    const right = margin+group.right*cell;
    if (left < el.scrollLeft+4 || right > el.scrollLeft+size.w-4)
      el.scrollLeft = (left+right-size.w)/2;
  },[group,cell,margin,size.w]);

  useLayoutEffect(() => {
    if (!size.h) return;
    const el = ref.current!;
    let timer:number | undefined;
    function saveScroll() {
      window.clearTimeout(timer);
      try {
        localStorage.setItem(scrollKey,JSON.stringify({active,left:el.scrollLeft,y:pad+active*cell-el.scrollTop}));
      } catch { /* Scrolling still works without device preferences. */ }
    }
    function schedule() {
      window.clearTimeout(timer);
      timer = window.setTimeout(saveScroll,150);
    }
    el.addEventListener('scroll',schedule);
    window.addEventListener('pagehide',saveScroll);
    document.addEventListener('visibilitychange',saveScroll);
    return () => {
      saveScroll();
      el.removeEventListener('scroll',schedule);
      window.removeEventListener('pagehide',saveScroll);
      document.removeEventListener('visibilitychange',saveScroll);
    };
  },[scrollKey,active,cell,pad,size.h]);

  useLayoutEffect(() => {
    const el = ref.current!;
    function zoom(e:TouchEvent) {
      if (!pinch.current || e.touches.length !== 2) return;
      e.preventDefault();
      const a = e.touches[0], b = e.touches[1];
      const distance = Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
      change({zoom:clamp(Math.round(pinch.current.cell*distance/pinch.current.distance),min,maxZoom)});
    }
    el.addEventListener('touchmove',zoom,{passive:false});
    return () => el.removeEventListener('touchmove',zoom);
  },[min,change]);

  const axis = <svg width={span} height={32} className="knit-axis">
    {(chart.triangle && face==='Side B' ? chart.columns.slice().reverse() : chart.columns).map((n,x) => (width-1-x)%stride === 0 &&
      <text key={x} x={margin+(x+.5)*cell} y={16}>{n}</text>)}
  </svg>;
  return <div ref={ref} className="knit-scroll"
    onTouchStart={e => {
      if (e.touches.length !== 2) return;
      const a = e.touches[0], b = e.touches[1];
      pinch.current = {cell,distance:Math.max(1,Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY))};
    }}
    onTouchEnd={() => {
      if (pinch.current) ignoreTap.current = Date.now()+350;
      pinch.current = null;
    }}
    onTouchCancel={() => { pinch.current = null; }}
    onScroll={e => {
      const el = e.currentTarget;
      if (last.current) last.current.left = el.scrollLeft;
      setTop(el.scrollTop);
    }}>
    <div className="knit-paper" style={{width:span,paddingTop:pad-32,paddingBottom:bottom-32}}>
      {axis}
      <div className="knit-grid" style={{height:height*cell}}>
        <svg width={span} height={(end-start)*cell} style={{position:'absolute',top:start*cell,overflow:'visible'}}>
          <rect width={span} height={(end-start)*cell} fill="white"/>
          {chart.grid.slice(start,end).map((_,i) => {
            const y = start+i;
            const offset = height-1-y;
            const fromRight = readsFromRight(chart.meta.direction,offset);
            const nearActive = (active-y)%lanes === 0 && Math.abs(active-y)*cell < 16;
            const numbered = y === active || (!nearActive && Math.floor(offset/lanes)%rowStride === 0);
            return <g key={y} transform={'translate(0,'+i*cell+')'}
              onClick={() => { if (Date.now()>=ignoreTap.current) choose(label(y)); }}>
              <rect width={span} height={cell} fill="transparent"/>
              <g transform={'translate('+margin+',0)'}><Stitches chart={chart} face={face} y={y} cell={cell}/></g>
              {active === y && <g className="knit-highlight" fill={highlighters[view.pen]}>
                <rect width={span} height={cell} fillOpacity=".38"/>
                <path d={'M0 0H'+span+'v1H0Z M0 '+(cell-1)+'H'+span+'v1H0Z'}/>
              </g>}
              {numbered && (!combined || !fromRight) && <text x={margin/2} y={cell/2}>{label(y)}</text>}
              {numbered && (!combined || fromRight) && <text x={span-margin/2} y={cell/2}>{label(y)}</text>}
            </g>;
          })}
          {chart.triangle && <g pointerEvents="none" transform={'translate('+margin+',0)'}>
            {chart.triangle.turn>=height-end && chart.triangle.turn<=height-start &&
              <path stroke="#2887d9" strokeWidth={2} d={'M0 '+(height-start-chart.triangle.turn)*cell+'h'+width*cell}/>}
            {chart.triangle.sections.map(({first},i)=>{
              const at=height-first+1-start;
              return i>0 && at>=0 && at<=end-start && <path key={first} stroke="#cd528c" strokeDasharray="7 4"
                strokeWidth={2} d={'M0 '+at*cell+'h'+width*cell}/>;
            })}
          </g>}
        </svg>
        {repeat && <div className="knit-repeat" style={{left:margin+repeat.left*cell,top:repeat.top*cell,
          width:(repeat.right-repeat.left+1)*cell,height:(repeat.bottom-repeat.top+1)*cell}}/>}
        {group && <div className="knit-group-lines" aria-hidden="true"
          style={{left:margin+group.left*cell,width:(group.right-group.left)*cell}}/>}
        {view.markers.map((edge,i) => <div key={i} className="knit-marker" style={{left:margin+edge*cell}}
          aria-label={'Marker '+(i+1)} role="img"
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={e => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const left = e.currentTarget.parentElement!.getBoundingClientRect().left;
            const next = snapMarker(view.markers,i,(e.clientX-left-margin)/cell,width);
            if (edge !== next[i]) change({markers:next});
          }}>
          <span>{i+1}</span>
        </div>)}
      </div>
      {axis}
    </div>
  </div>;
}
