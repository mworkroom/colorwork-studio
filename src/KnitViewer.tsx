import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog } from './MotifImport';
import { KnitGrid } from './KnitGrid';
import { KnitSequenceGuide } from './KnitSequenceGuide';
import { KnitRemoteDialog } from './KnitRemoteDialog';
import { loadRemoteKeys, remoteKey } from './knitRemote';
import { readsFromRight, sequence, type GuideGroup } from './knitSequence';
import { clamp, highlighters, markerDefaults, maxZoom, snapMarker, viewOptions, type ViewOptions } from './knitView';
import { directions, includesRow, knitCount, type Face, type KnitChart } from './knit';
import { deviceRow, type DeviceItem } from './knitOffline';
import { KnitConflict, type KnitShelf } from './knitShelf';
import { knitRow } from './knitTriangle';

function Shaping({chart,offset,face}:{chart:KnitChart;offset:number;face:Face}) {
  const t=chart.triangle!;
  const {width,double}=chart.meta;
  const {before,after,delta,body,period,full,leftPart,rightPart}=knitRow(t,width,offset);
  const parts=readsFromRight(chart.meta.direction,offset) ? [rightPart,leftPart] : [leftPart,rightPart];
  const edge=(t.fixed==='right') !== (face==='Side B') ? 'left' : 'right';
  let section=t.sections[0];
  for (const next of t.sections) {
    if (next.first>offset+1) break;
    section=next;
  }
  const action=delta>0?'Increase '+delta:delta<0?'Decrease '+(-delta):'Plain';
  const phase=offset+1===t.turn?'Turn after this row':offset===t.turn?'Return':null;
  return <div className="knit-shaping">
    <div>
      <span>{section.name} · {offset+2-section.first} · {offset%2?'WS':'RS'}</span>
      {phase && <strong>{phase}</strong>}
      <b>{action}{delta!==0 && ' on '+edge} · {delta!==0 && before+' → '}{knitCount(after,double,true)}</b>
    </div>
    <div>
      <span>Body {knitCount(body,double,true)}{period && body>0 && <>
        {full>0 && <> · {full} × {period.span}</>}
        {leftPart && rightPart ? ' · Ends '+parts.join(' + ') :
          leftPart+rightPart>0 && (full?' + '+(leftPart+rightPart):' · Partial')}
      </>}</span>
      {t.border>0 && <span>Border {t.border} per edge</span>}
      {t.cord>0 && <span>I-cord +{t.cord*2} sts</span>}
    </div>
  </div>;
}

type Props = {shelf:KnitShelf; item:DeviceItem; chart:KnitChart; close:()=>void};

export function KnitViewer({shelf,item,chart,close}:Props) {
  const sync = useSyncExternalStore(shelf.subscribe,shelf.snapshot);
  const local = sync.cached.get(item.id);
  const {meta} = chart;
  const key = 'colorwork-studio:knit-view:v1:'+item.id;
  const [view,setView] = useState(() => {
    try { return viewOptions(JSON.parse(localStorage.getItem(key) ?? 'null'),meta.width); }
    catch { return viewOptions(null,meta.width); }
  });
  const change = useCallback((patch:Partial<ViewOptions>) => setView(v => ({...v,...patch})),[]);
  useEffect(() => {
    try { localStorage.setItem(key,JSON.stringify(view)); } catch { /* Still usable for this session. */ }
  },[key,view]);
  const [settings,setSettings] = useState<'view'|'remote'|null>(null);
  const [keys,setKeys] = useState(loadRemoteKeys);
  const nextMarker = useRef<(()=>void)|null>(null);
  const [recenter,setRecenter] = useState(0);
  const [scale,setScale] = useState({cell:24,min:8});
  const [size,setSize] = useState({height:0,dock:0});
  const stage = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const drag = useRef({y:0,lift:0});
  const [face,setFace] = useState<Face>('Combined');
  const [row,setRow] = useState(deviceRow(item));
  const [status,setStatus] = useState<'saved'|'saving'|'failed'|'conflict'>('saved');
  const saved = useRef(item);
  const latest = useRef(row);
  const writing = useRef(false);
  const offset = (row-meta.first)/meta.step;
  const fromRight = readsFromRight(meta.direction,offset) !== (!!chart.triangle && face==='Side B');
  const guide = useMemo(() => view.collapsed || face !== 'Combined' ? null :
    sequence(chart,offset,view.markerInterval,view.doubleGuide),
    [chart,offset,view.collapsed,view.markerInterval,view.doubleGuide,face]);
  const [selectedGroup,setSelectedGroup] = useState<GuideGroup>();
  // A new row or guide starts at its own first group, even before the strip mounts.
  const group = selectedGroup && guide?.groups[selectedGroup.number-1] === selectedGroup
    ? selectedGroup : guide?.groups[0];

  const blocked = status === 'conflict' || sync.conflicts.has(item.id) ||
    !local || local.revision !== item.revision || (status === 'saved' && local.ticket !== saved.current.ticket);
  const move = useCallback(async (next:number) => {
    if (blocked || !includesRow(meta,next)) return;
    if (latest.current === next) setRecenter(n => n+1);
    latest.current = next;
    setRow(next);
    if (writing.current) return;
    writing.current = true;
    setStatus('saving');
    try {
      while (latest.current !== deviceRow(saved.current)) {
        saved.current = await shelf.move(saved.current,latest.current);
      }
      setStatus('saved');
    } catch (e) {
      setStatus(e instanceof KnitConflict ? 'conflict' : 'failed');
    } finally { writing.current = false; }
  },[shelf,meta,blocked]);

  useEffect(() => {
    if (settings) return;
    function remote(e:KeyboardEvent) {
      if (e.defaultPrevented || document.querySelector('dialog[open]') ||
          (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]'))) return;
      const key = remoteKey(e);
      if (key !== keys.marker && key !== keys.previous && key !== keys.next) return;
      e.preventDefault();
      if (e.repeat) return;
      if (key === keys.marker) nextMarker.current?.();
      else void move(latest.current+(key === keys.next ? meta.step : -meta.step));
    }
    window.addEventListener('keydown',remote);
    return () => window.removeEventListener('keydown',remote);
  },[settings,keys,meta.step,move]);

  useLayoutEffect(() => {
    const measure = () => setSize({height:stage.current!.clientHeight,dock:dock.current!.offsetHeight});
    const observer = new ResizeObserver(measure);
    observer.observe(stage.current!);
    observer.observe(dock.current!);
    measure();
    return () => observer.disconnect();
  },[]);
  // Leave the column numbers visible above the guide even on the first row.
  const baseCover = size.dock+14+36;
  const lift = view.collapsed ? 0 : clamp(Math.round(view.lift*size.height),0,Math.max(0,size.height-baseCover-scale.cell-36));
  const zoom = (factor:number) => change({zoom:clamp(factor>1 ? Math.ceil(scale.cell*factor) : Math.floor(scale.cell*factor),scale.min,maxZoom)});
  const moveDock = (delta:number) => change({lift:clamp(view.lift+delta/size.height,0,.48)});
  return <main className="knit-view">
    <div className="knit-controls">
      <button className="secondary-button knit-back" disabled={status === 'saving'} onClick={close} aria-label="All charts">
        <span aria-hidden="true">‹</span> All charts
      </button>
      <div className="knit-title"><h1 title={meta.name}>{meta.name}</h1>
        <span>{directions[meta.direction]} · {meta.yoke?'Yoke · '+meta.yoke.direction:knitCount(meta.width,meta.double)}</span>
      </div>
      <span className="knit-connection" role="status" data-warn={!sync.online || sync.failed || !sync.shell}>
        {status === 'saving' ? 'Saving…' : status === 'failed' ? 'Not saved' : blocked ? 'Check row' :
          !sync.online ? 'Offline · Saved locally' : local?.pending ? sync.failed ? 'Sync pending' : 'Syncing…' :
          sync.shell ? 'Available offline' : 'Online only'}
      </span>
      {chart.yarns && <select aria-label="Knitting side" value={face}
        onChange={e => { setFace(e.target.value as Face); e.currentTarget.blur(); }}>
        <option>Combined</option><option>Side A</option><option>Side B</option>
      </select>}
      <div className="knit-zoom">
        <button aria-label="Zoom out" disabled={scale.cell <= scale.min} onClick={() => zoom(.8)}>−</button>
        <button aria-label="Fit width" title="Fit width" onClick={() => change({zoom:'fit'})}>Fit</button>
        <button aria-label="Zoom in" disabled={scale.cell >= maxZoom} onClick={() => zoom(1.25)}>+</button>
      </div>
      <button className="secondary-button knit-settings" onClick={() => setSettings('view')} aria-haspopup="dialog">
        <i style={{background:highlighters[view.pen]}}/> View
      </button>
    </div>
    {status === 'failed' && <p role="alert">Row not saved on this device. <button className="secondary-button" onClick={() => move(row)}>Retry</button></p>}
    {sync.failed && local?.pending && !blocked && sync.online && <p role="alert">Row saved locally. Sync will retry.
      <button className="secondary-button" onClick={shelf.refresh}>Retry</button></p>}
    {blocked && <p role="alert">The chart or saved row changed. Go to All charts to review it.</p>}
    <div className="knit-stage" ref={stage}>
      <KnitGrid chart={chart} face={face} active={meta.height-1-offset} choose={move} view={view}
        scrollKey={key+':scroll:'+item.revision} group={group}
        change={change} covered={lift+baseCover} recenter={recenter} reportScale={setScale}/>
      <div className="knit-dock" ref={dock} style={{bottom:lift+14}} data-collapsed={view.collapsed} data-guide={!!guide}>
        {!view.collapsed && <div className="knit-grip" role="slider" tabIndex={0} aria-label="Guide height"
          aria-orientation="vertical" aria-valuemin={0} aria-valuemax={48} aria-valuenow={Math.round(view.lift*100)}
          onPointerDown={e => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = {y:e.clientY,lift:lift/size.height};
          }}
          onPointerMove={e => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              change({lift:clamp(drag.current.lift+(drag.current.y-e.clientY)/size.height,0,.48)});
          }}
          onKeyDown={e => {
            if (Object.values(keys).includes(e.key)) return;
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              moveDock(e.key === 'ArrowUp' ? 20 : -20);
            }
          }}/>}
        <div className="knit-step">
          <button aria-label="Previous" onClick={() => move(row-meta.step)} disabled={!offset || blocked}>
            <span aria-hidden="true">‹</span> Previous
          </button>
          <button className="knit-current" title="Show current row" onClick={() => setRecenter(n => n+1)}>
            <strong aria-live="polite"><span>{fromRight ? '←' : '→'}</span> Row {row}
              {meta.first === 1 && meta.step === 1 ? <small> / {meta.height}</small> : <small> ({offset+1} of {meta.height})</small>}
            </strong>
          </button>
          <button aria-label="Next" onClick={() => move(row+meta.step)} disabled={offset === meta.height-1 || blocked}>
            Next <span aria-hidden="true">›</span>
          </button>
        </div>
        {guide && <KnitSequenceGuide guide={guide} offset={offset} nextMarker={nextMarker} repeats={meta.yoke?.repeats??view.repeats} fixed={!!meta.yoke}
          onGroup={setSelectedGroup} setRepeats={repeats => change({repeats})}/>}
        {chart.triangle && !view.collapsed && <Shaping chart={chart} offset={offset} face={face}/>}
      </div>
    </div>
    {settings === 'remote' && <KnitRemoteDialog keys={keys} close={() => setSettings('view')}
      save={value => { setKeys(value); setSettings('view'); }}/>}
    {settings === 'view' && <Dialog title="Chart view" close={() => setSettings(null)}>
      <div className="knit-options knit-chart-options">
        <section><h3>Row movement</h3>
          <div className="knit-choices">
            <button aria-pressed={!view.fixed} onClick={() => change({fixed:false})}>Move highlight</button>
            <button aria-pressed={view.fixed} onClick={() => change({fixed:true})}>Move chart</button>
          </div>
          <p>{view.fixed ? 'Keep the highlight in place and scroll the chart each row.' : 'Scroll only when the row would move out of view.'}</p>
        </section>
        <section><h3>Highlighter</h3>
          <div className="knit-pens">{Object.entries(highlighters).map(([pen,color]) =>
            <button key={pen} style={{background:color}} aria-label={pen} title={pen} aria-pressed={view.pen === pen}
              onClick={() => change({pen:pen as ViewOptions['pen']})}>{view.pen === pen && '✓'}</button>)}</div>
        </section>
        <section><h3>Vertical markers</h3>
          <div className="knit-choices">
            {[0,1,2].map(n => <button key={n} aria-pressed={view.markers.length === n}
              onClick={() => change({markers:markerDefaults(meta.width,null,n)})}>{n}</button>)}
            {chart.repeat && <button onClick={() => change({markers:markerDefaults(meta.width,chart.repeat,2)})}>Use repeat</button>}
          </div>
          {view.markers.map((edge,i) => <div className="knit-fine" key={i}>
            <span>Marker {i+1} · {edge} from left</span>
            {[-1,1].map(delta => {
              const markers = snapMarker(view.markers,i,edge+delta,meta.width);
              return <button key={delta} disabled={markers[i] === edge} aria-label={'Move marker '+(i+1)+(delta<0?' left':' right')}
                onClick={() => change({markers})}>{delta<0?'←':'→'}</button>;
            })}
          </div>)}
          <p>Drag a line between columns. Markers do not change the color sequence.</p>
          {chart.triangle && <p>Purple dashes separate repeats. Blue marks the turn and pink dashes separate sections. Gold shows shaping and green shows borders.</p>}
        </section>
        <section className="knit-guide-options"><h3>Row guide</h3>
          <div className="knit-choices">
            <button aria-pressed={!view.collapsed} onClick={() => change({collapsed:false})}>Floating</button>
            <button aria-pressed={view.collapsed} onClick={() => change({collapsed:true})}>Compact</button>
            <button onClick={() => change({lift:0,collapsed:false})}>Reset height</button>
          </div>
          <p>{view.collapsed ? 'Compact hides the color sequence. Choose Floating to see it.' :
            'Drag the guide up or down. Tap the row number to find your place.'}</p>
          <h3>Marker interval</h3>
          <div className="knit-choices" role="group" aria-label="Marker interval">
            {([0,5,10] as const).map(n => <button key={n} aria-pressed={view.markerInterval === n}
              onClick={() => change({markerInterval:n})}>{n ? n+' '+(meta.double ? 'pairs' : 'stitches') : 'Off'}</button>)}
          </div>
          <p>Gold lines count from the right, even on return rows.</p>
          {meta.double && <>
            <h3>Double knitting guide</h3>
            <div className="knit-choices" role="group" aria-label="Double knitting guide">
              {(['Combined','Auto','Expanded'] as const).map(mode => <button key={mode}
                aria-pressed={view.doubleGuide === mode} onClick={() => change({doubleGuide:mode})}>{mode}</button>)}
            </div>
            <p>{view.doubleGuide === 'Auto' ? 'If any pair uses the same yarn twice, the whole row shows knit and purl colors side by side. Other rows show counts.' :
              view.doubleGuide === 'Expanded' ? 'Each pair shows the knit color on the left and the purl color on the right.' :
              'Show counts in chart colors. MC and CC swap on return rows.'}</p>
          </>}
        </section>
        <div className="knit-options-actions">
          <button className="secondary-button" aria-haspopup="dialog" onClick={() => setSettings('remote')}>Remote keys</button>
          <button className="primary-button" onClick={() => setSettings(null)}>Done</button>
        </div>
      </div>
    </Dialog>}
  </main>;
}
