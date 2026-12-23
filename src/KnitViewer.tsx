import { useLayoutEffect, useRef, useState } from 'react';
import { Glyph } from './glyphs';
import { colorAt, currentRow, directions, NO_STITCH, type Face, type KnitChart, type KnitItem } from './knit';
import { KnitConflict, type KnitApi } from './knitApi';

type Props = {api:KnitApi; item:KnitItem; chart:KnitChart; close:()=>void};

export function KnitViewer({api,item,chart,close}:Props) {
  const {meta} = chart;
  const [face,setFace] = useState<Face>('Combined');
  const [row,setRow] = useState(currentRow(item));
  const [status,setStatus] = useState<'saved'|'saving'|'failed'|'conflict'>('saved');
  const saved = useRef(item);
  const latest = useRef(row);
  const writing = useRef(false);
  const offset = (row-meta.first)/meta.step;
  const fromRight = meta.direction === 'round' || (meta.direction === 'right') === (offset%2 === 0);

  // Keep taps responsive and send only the latest requested row after each write.
  async function move(next:number) {
    if (status === 'conflict') return;
    latest.current = next;
    setRow(next);
    if (writing.current) return;
    writing.current = true;
    setStatus('saving');
    try {
      while (latest.current !== currentRow(saved.current)) {
        saved.current = await api.move(saved.current,{row:latest.current,openedAt:Date.now(),chartRevision:item.revision});
      }
      setStatus('saved');
    } catch (e) {
      setStatus(e instanceof KnitConflict ? 'conflict' : 'failed');
    } finally { writing.current = false; }
  }
  return <main className="knit-view">
    <div className="knit-controls">
      <button className="secondary-button" disabled={status === 'saving'} onClick={close}>‹ All charts</button>
      <div className="knit-title"><h1>{meta.name}</h1>{directions[meta.direction]} · {meta.width} stitches</div>
      {chart.yarns && <select aria-label="Knitting side" value={face} onChange={e => setFace(e.target.value as Face)}>
        <option>Combined</option><option>Side A</option><option>Side B</option>
      </select>}
      <div className="knit-step">
        <button className="secondary-button" onClick={() => move(row-meta.step)} disabled={!offset || status === 'conflict'}>Previous</button>
        <strong aria-live="polite">{fromRight ? '←' : '→'} Row {row}
          <small>{status === 'saving' ? 'Saving row…' : (offset+1)+' of '+meta.height+' rows'}</small>
        </strong>
        <button className="primary-button" onClick={() => move(row+meta.step)} disabled={offset === meta.height-1 || status === 'conflict'}>Next</button>
      </div>
    </div>
    {status === 'failed' && <p role="alert">Row not saved. <button className="secondary-button" onClick={() => move(row)}>Retry</button></p>}
    {status === 'conflict' && <p role="alert">Row not saved. The chart or position changed on another device. Reopen the chart to continue.</p>}
    <Grid chart={chart} face={face} active={meta.height-1-offset} choose={move}/>
  </main>;
}

// A full-length scarf can have a million cells. Only draw rows in or near the viewport.
function Grid({chart,face,active,choose}:{chart:KnitChart;face:Face;active:number;choose:(row:number)=>void}) {
  const {meta:{height,width,first,step},repeat} = chart;
  const ref = useRef<HTMLDivElement>(null);
  const [top,setTop] = useState(0);
  const [size,setSize] = useState({w:0,h:0});
  const label = (y:number) => first+(height-1-y)*step;
  const margin = Math.max(48,Math.max(String(first).length,String(label(0)).length)*10+12);
  const cell = Math.max(18,Math.min(44,Math.floor((size.w-24-2*margin)/width)));
  const span = width*cell+margin*2;
  const start = Math.max(0,Math.floor(top/cell)-3);
  const end = Math.min(height,Math.ceil((top+size.h)/cell)+2);
  const stride = Math.ceil((Math.max(...chart.columns.map(n => String(n).length))*8.5+3)/cell);

  useLayoutEffect(() => {
    const el = ref.current!;
    const measure = () => setSize({w:el.clientWidth,h:el.clientHeight});
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.scrollLeft = el.scrollWidth;
    return () => observer.disconnect();
  },[]);
  useLayoutEffect(() => {
    const el = ref.current!;
    const y = (active+1)*cell;
    if (y < el.scrollTop+cell || y+2*cell > el.scrollTop+el.clientHeight)
      el.scrollTop = y - (el.clientHeight-cell)/2;
    setTop(el.scrollTop);
  },[active,cell,size.h]);

  const axis = <svg width={span} height={cell} className="knit-axis">
    {chart.columns.map((n,x) => (width-1-x)%stride === 0 &&
      <text key={x} x={margin+(x+.5)*cell} y={cell/2}>{n}</text>)}
  </svg>;
  return <div ref={ref} className="knit-scroll" onScroll={e => setTop(e.currentTarget.scrollTop)}>
    <div style={{width:span,margin:'auto'}}>
      {axis}
      <div style={{height:height*cell,position:'relative'}}>
        <svg width={span} height={Math.max(0,end-start)*cell} style={{position:'absolute',top:start*cell}}>
          {chart.grid.slice(start,end).map((line,i) => {
            const y = start+i;
            return <g key={y} transform={'translate(0,'+i*cell+')'} onClick={() => choose(label(y))}>
              <rect width={span} height={cell} fill={active === y ? '#ffdf69' : '#fff'}/>
              <text x={margin/2} y={cell/2}>{label(y)}</text>
              <text x={span-margin/2} y={cell/2}>{label(y)}</text>
              {line.map((index,x) => {
                const left = margin+x*cell;
                const kind = chart.symbols[y*width+x];
                return <g key={x}>
                  <rect x={left} width={cell} height={cell} fill={colorAt(chart,y,x,face) ?? '#eef1f3'} stroke="#828c9577"/>
                  {index === NO_STITCH && <text x={left+cell/2} y={cell/2}>×</text>}
                  {kind && <Glyph kind={kind} x={left} size={cell}/>}
                </g>;
              })}
              {active === y && <rect x={margin} width={width*cell} y={1} height={cell-2} fill="#ffdf6940" stroke="#e7ac00" strokeWidth={2}/>}
            </g>;
          })}
          {repeat && <rect x={margin+repeat.left*cell} y={(repeat.top-start)*cell}
            width={(repeat.right-repeat.left+1)*cell} height={(repeat.bottom-repeat.top+1)*cell}
            pointerEvents="none" fill="none" stroke="#e43d58" strokeWidth={3}/>}
        </svg>
      </div>
      {axis}
    </div>
  </div>;
}
