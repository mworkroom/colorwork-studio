import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { Dialog } from './MotifImport';
import { Glyph } from './glyphs';
import { knitCount } from './knit';
import { nextMarkerLeft } from './knitRemote';
import { yarnInk, type Sequence } from './knitSequence';
import { validRepeats } from './knitView';

type MarkerControl = {nextMarker:Ref<()=>void>};

function YarnStrip({runs,nextMarker}:Pick<Sequence,'runs'> & MarkerControl) {
  const frame = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [edges,setEdges] = useState({left:false,right:false,inset:0});
  const tile = runs.some(r => r.count >= 100) ? 68 : 54;
  const gap = 6, button = 42;
  useImperativeHandle(nextMarker,() => () => {
    const el = track.current!;
    const left = nextMarkerLeft(runs,el.scrollLeft,tile+gap);
    if (left === null) return;
    // Even the last short group can reach the left edge without widening the dock.
    el.style.setProperty('--marker-stop',left+'px');
    el.scrollLeft = left;
  },[runs,tile]);
  function measure() {
    const el = track.current;
    if (!el || !frame.current) return;
    const width = frame.current.clientWidth;
    const overflow = runs.length*(tile+gap)-gap > width;
    // Keep a two-digit count from looking like a single stitch at either edge.
    const available = width-2*(button+gap);
    const inset = overflow ? ((available+gap)%(tile+gap))/2 : 0;
    setEdges({
      left:overflow && el.scrollLeft>1,
      right:overflow && el.scrollLeft+available-inset*2<el.scrollWidth-1,
      inset,
    });
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(frame.current!);
    measure();
    return () => observer.disconnect();
  },[]);
  function page(direction:number) {
    const el = track.current!;
    el.scrollBy({left:direction*(el.clientWidth+gap),behavior:'smooth'});
  }
  const scroll = edges.left || edges.right;
  return <div className="knit-strip" ref={frame} style={{paddingInline:edges.inset,gap}}>
    {scroll && <button style={{width:button}} aria-label="Earlier colors" disabled={!edges.left} onClick={() => page(-1)}>‹</button>}
    <div className="knit-track" ref={track} onScroll={measure}>
      <ol aria-label="Knitting order" style={{gap}}>
        {runs.map(({color,count,symbol,boundary,marker},i) => {
          const ink = yarnInk(color);
          return <li key={i} data-boundary={boundary} data-marker={marker} style={{width:tile,backgroundColor:color,color:ink}}
            aria-label={(marker?'Marker · ':'')+(boundary?'Repeat boundary · ':'')+color+' · '+(symbol ?? count)}>
            {symbol==='M'?'M':symbol ? <><Glyph kind={symbol} size={24} stroke={ink} halo={false}/><span>{symbol}</span></> : count}
          </li>;
        })}
      </ol>
    </div>
    {scroll && <button style={{width:button}} aria-label="Later colors" disabled={!edges.right} onClick={() => page(1)}>›</button>}
  </div>;
}

function RepeatDialog({repeats,guide,save,close}:{
  repeats:number; guide:Sequence; save:(value:number)=>void; close:()=>void;
}) {
  const {stitches,double} = guide;
  const [draft,setDraft] = useState(String(repeats));
  const n = Number(draft);
  const valid = /^\d+$/.test(draft) && validRepeats(n);
  return <Dialog title="Repeat count" close={close}>
    <form className="knit-repeat-form" onSubmit={e => { e.preventDefault(); if (valid) save(n); }}>
      <label htmlFor="knit-repeat-count">How many times is this section repeated?</label>
      <div>
        <button className="secondary-button" type="button" aria-label="One fewer repeat" disabled={!valid || n===1} onClick={() => setDraft(String(n-1))}>−</button>
        <input id="knit-repeat-count" type="text" inputMode="numeric" value={draft}
          onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value.trim())}/>
        <button className="secondary-button" type="button" aria-label="One more repeat" disabled={!valid || !validRepeats(n+1)} onClick={() => setDraft(String(n+1))}>+</button>
      </div>
      <output>{valid ? knitCount(stitches,double,true)+' × '+n+' = '+knitCount(stitches*n,double,true) : 'Enter a positive whole number.'}</output>
      <footer>
        <button className="secondary-button" type="button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={!valid}>Apply</button>
      </footer>
    </form>
  </Dialog>;
}

type Props = MarkerControl & {guide:Sequence; offset:number; repeats:number; setRepeats:(value:number)=>void;fixed?:boolean};

export function KnitSequenceGuide({guide,offset,repeats,setRepeats,fixed,nextMarker}:Props) {
  const [editing,setEditing] = useState(false);
  const {runs,inBox,stitches,double} = guide;
  const count = knitCount(stitches,double,true);
  return <>
    {runs.length ? <YarnStrip key={offset+'-'+runs.length+'-'+runs.some(r=>r.marker)} runs={runs} nextMarker={nextMarker}/> : <div className="knit-no-stitches">{guide.row?'No body stitches':'No stitches'}</div>}
    {!guide.row && <div className="knit-totals">
      {fixed?<span>Repeat · {count} × {repeats} = <b>{knitCount(stitches*repeats,double,true)}</b></span>:
        inBox ? <button aria-label="Edit repeat count" onClick={() => setEditing(true)} aria-haspopup="dialog">
        Repeat · {count} × {repeats} = <b>{knitCount(stitches*repeats,double,true)}</b>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4"/>
        </svg>
      </button> : <span>Full row · <b>{count}</b></span>}
    </div>}
    {editing && <RepeatDialog guide={guide} repeats={repeats} close={() => setEditing(false)}
      save={value => { setRepeats(value); setEditing(false); }}/>}
  </>;
}
