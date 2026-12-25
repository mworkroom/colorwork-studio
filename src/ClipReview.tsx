import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Dialog } from './MotifImport';
import { copyLabel } from './ArtworkEditor';
import { coords, type Protection } from './artworkEdits';
import { adjust, cellColor, checkClipping, initialAdjustment, type Adjustment, type ClipItem, type ClipReport } from './clipCheck';
import { transformLayer, frontOutline, layerHeight, type Design, type Layer, type Yarns } from './scarf';
import { repeatHeight } from './placementRepeat';
import { reverseDesign } from './doubleKnitting';
import { minRowGap } from './repeatEditing';
import { triangleSize } from './triangle';
import './clipReview.css';

type Props = {design:Design; selected:string|null; close:()=>void; apply:(d:Design)=>void; locate:(item:ClipItem)=>void; yarns?:Yarns; back:boolean};
const same = (a:Adjustment,b:Adjustment)=>a.start===b.start && a.dx===b.dx && a.dy===b.dy && a.gapX===b.gapX && a.gapY===b.gapY;
const signed = (n:number)=>n>0?'+'+n:String(n);

function options(d:Design,l:Layer) {
  const a=initialAdjustment(d,l);
  const list=[{label:'Original',a}];
  const add=(label:string,change:Partial<Adjustment>)=>list.push({label,a:{...a,...change}});
  for (const n of [1,2,3,-1]) add('Start '+(a.start+n),{start:a.start+n});
  for (const n of [1,2,3,-1,-2,-3]) add((n>0?'Right ':'Left ')+Math.abs(n),{dx:n});
  for (const n of [1,-1]) {
    add(n===1?'Up 1':'Down 1',{dy:n});
    if (l.repeat && l.repeat.axis!=='vertical' && a.gapX+n>=0) add('Col gap '+(a.gapX+n),{gapX:a.gapX+n});
    if (l.repeat && l.repeat.axis!=='horizontal' && a.gapY+n>=minRowGap(l)) add('Row gap '+(a.gapY+n),{gapY:a.gapY+n});
  }
  return list;
}

function ReviewGrid({design,layer,item,paint}:{design:Design;layer:Layer;item?:ClipItem;paint?:(cells:string[])=>void}) {
  const ref=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{cells:Set<string>;add:boolean;x:number;y:number} | null>(null);
  const [draft,setDraft]=useState<Set<string>>();
  const grid=useMemo(()=>transformLayer(layer,frontOutline(design,'canvas')),[design,layer]);
  const {width,height}=grid;
  const scale=Math.max(paint?10:1,Math.min(24,Math.floor(240/Math.max(width,height))));
  const cells=useMemo(()=>new Set(layer.protection?.kind==='area'?layer.protection.cells:[]),[layer.protection]);
  useLayoutEffect(()=>{
    const ctx=ref.current!.getContext('2d')!;
    function draw(x:number,y:number,color?:string,risk?:string) {
      const left=x*scale, top=(height-1-y)*scale;
      const picked=paint && (draft ?? cells).has(coords(x,y));
      ctx.fillStyle=picked?'#159b82':risk==='reserved'?'#f8ae42':risk?'#f14b62':color ?? design.background;
      ctx.fillRect(left,top,scale,scale);
      if (scale>=7) {
        ctx.strokeStyle='rgba(155,174,190,.43)';
        ctx.strokeRect(left+.5,top+.5,scale-1,scale-1);
        if (risk && scale>=12) {
          ctx.strokeStyle=risk==='reserved'?'#5f3b02':'white';
          ctx.beginPath();ctx.moveTo(left+scale*.27,top+scale*.73);ctx.lineTo(left+scale*.73,top+scale*.27);ctx.stroke();
        }
      }
    }
    if (item) checkClipping(design,layer.id,undefined,{item,mark:draw});
    else for (let y=0;y<height;y++) for (let x=0;x<width;x++) draw(x,y,cellColor(grid,x,y));
  },[design,layer,grid,item,draft,cells,paint,width,height,scale]);
  function mark(e:PointerEvent<HTMLCanvasElement>,start=false) {
    if (!paint) return;
    const rect=e.currentTarget.getBoundingClientRect();
    const x=Math.floor((e.clientX-rect.left)*width/rect.width);
    const y=height-1-Math.floor((e.clientY-rect.top)*height/rect.height);
    if (x<0 || x>=width || y<0 || y>=height) return;
    const key=coords(x,y);
    if (start) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current={cells:new Set(cells),add:!cells.has(key),x,y};
    }
    const stroke=drag.current;
    if (!stroke) return;
    const dx=x-stroke.x, dy=y-stroke.y, steps=Math.max(1,Math.abs(dx),Math.abs(dy));
    for (let i=1;i<=steps;i++) {
      const cell=coords(stroke.x+Math.round(dx*i/steps),stroke.y+Math.round(dy*i/steps));
      if (stroke.add) stroke.cells.add(cell); else stroke.cells.delete(cell);
    }
    stroke.x=x;stroke.y=y;
    setDraft(new Set(stroke.cells));
  }
  function stop() {drag.current=null;setDraft(undefined);}
  return <div className="clip-grid"><canvas ref={ref} width={width*scale} height={height*scale}
    aria-label={item?'Clipped cells':'Protected cells'} className={paint?'clip-paint':''}
    onPointerDown={e=>mark(e,true)} onPointerMove={e=>{if(drag.current)mark(e);}}
    onPointerUp={()=>{if(drag.current)paint?.([...drag.current.cells]);stop();}}
    onPointerCancel={stop} onLostPointerCapture={stop} /></div>;
}

function ProtectionControls({design,layer,change}:{design:Design;layer:Layer;change:(p?:Protection)=>void}) {
  const p=layer.protection;
  const colors=new Set(transformLayer(layer,frontOutline(design,'canvas')).palette);
  for (const e of Object.values(layer.copyEdits ?? {})) for (const c of Object.values(e.cells)) if (c.startsWith('#')) colors.add(c);
  if (p?.kind==='color') colors.add(p.color);
  return <>
    <label>Protect<select value={p?.kind ?? 'auto'} onChange={e=>{
      const v=e.target.value;
      change(v==='color'?{kind:'color',color:[...colors][0]}:v==='area'?{kind:'area',cells:[]}:v==='ignore'?{kind:'ignore'}:undefined);
    }}>
      <option value="auto">Motif colors</option><option value="color">One color</option>
      <option value="area">Mark cells</option><option value="ignore">Skip this layer</option>
    </select></label>
    {!p && <p>Skip transparent cells and the scarf background.</p>}
    {p?.kind==='color' && <div className="ae-colors">{[...colors].map(color=>
      <button key={color} aria-label={'Protect '+color} title={color} aria-pressed={p.color===color}
        style={{background:color}} onClick={()=>change({kind:'color',color})} />)}</div>}
    {p?.kind==='area' && <>
      <p>Click or drag to toggle cells on every copy. Transparent cells are skipped.</p>
      <ReviewGrid design={design} layer={layer} paint={cells=>change({kind:'area',cells})} />
      <div className="motif-heading"><span>{p.cells.length} marked</span><button className="motif-link" onClick={()=>change({kind:'area',cells:[]})}>Clear</button></div>
    </>}
  </>;
}

function Field({label,value,onChange,min=-4096,max=4096}:{label:string;value:number;onChange:(n:number)=>void;min?:number;max?:number}) {
  return <label>{label}<input type="number" min={min} max={max} value={Number.isNaN(value)?'':value}
    onChange={e=>onChange(e.target.valueAsNumber)} /></label>;
}

function sample(d:Design,l:Layer,a:Adjustment,base:ClipReport,yarns?:Yarns) {
  try {
    const design=adjust(d,l.id,a);
    const face=yarns?reverseDesign(design,yarns):design;
    return {design,face,report:checkClipping(face,l.id,base)};
  } catch(error) {return {error:(error as Error).message};}
}

function totals({cut,fresh,reserved,margin}:ClipReport) {
  return {cut,fresh,reserved,margin};
}
function Metrics({report:r}:{report:ReturnType<typeof totals>}) {
  return <>
    <strong className={r.cut?'clip-loss':''}>{r.cut}</strong>
    <span className={r.fresh?'clip-loss':''}>{r.fresh?'+'+r.fresh:'—'}</span>
    <span className={r.reserved?'clip-gold':''}>{r.reserved}</span>
    <span>{r.margin ?? '—'}</span>
  </>;
}

function Issues({design,report,locate,original}:{design:Design;report:ClipReport;locate:Props['locate'];original:boolean}) {
  const [key,setKey]=useState('');
  const [limit,more]=useState(60);
  const item=report.items.find(i=>i.key===key) ?? report.items[0];
  const layer=item && design.layers.find(l=>l.id===item.id.layerId);
  return <section className="clip-issues">
    <h3>Inspect copies</h3>
    <p>{report.checked} checked · {report.edge} outside shape · {report.section} outside section</p>
    {!!report.hidden && <p className="clip-loss">All protected cells cut in {report.hidden} {report.hidden===1?'copy':'copies'}</p>}
    {!!report.fixed && <p className="clip-loss">{report.fixed} fixed chart cells outside the body</p>}
    {item && layer ? <>
      <div className="clip-copy-list">{report.items.slice(0,limit).map(i=>
        <button key={i.key} aria-pressed={i.key===item.key} onClick={()=>setKey(i.key)}>
          <strong>{i.name} · {copyLabel(i.id)}</strong>
          <span>{i.first===i.last?'Row '+i.first:'Rows '+i.first+'–'+i.last} · {i.edge+i.section} cut · {i.reserved} reserved</span>
          {!!i.fresh && <span className="clip-loss">+{i.fresh} new cuts</span>}
        </button>)}
      {report.items.length>limit && <button onClick={()=>more(limit+60)}>Show more</button>}</div>
      <ReviewGrid design={design} layer={layer} item={item} />
      <div className="clip-key"><span>Cut</span><span>Shaping / border</span></div>
      {original ? <button className="secondary-button" onClick={()=>locate(item)}>Zoom &amp; edit</button> :
        <p>Apply to edit this placement on the chart.</p>}
    </> : <p className="clip-clear">{report.checked?'No protected motif cells clipped or reserved.':'No protected motif cells found.'}</p>}
  </section>;
}

export function ClipReview({design,selected,apply,close,locate,yarns,back}:Props) {
  const [inspectBack,setBack]=useState(back);
  const reverse=inspectBack?yarns:undefined;
  const visible=design.layers.filter(l=>l.visible);
  const [id,setId]=useState(()=>visible.find(l=>l.id===selected)?.id ?? visible[visible.length-1].id);
  const [source,setSource]=useState(design);
  const layer=source.layers.find(l=>l.id===id)!;
  const [choice,setChoice]=useState<Adjustment>(()=>initialAdjustment(design,layer));
  const [checked,setChecked]=useState<Record<string,ReturnType<typeof totals>>>({});
  const t=design.triangle!;
  const original=same(choice,initialAdjustment(source,layer));
  const face=useMemo(()=>reverse?reverseDesign(source,reverse):source,[source,reverse]);
  const base=useMemo(()=>checkClipping(face,id),[face,id]);
  const current=useMemo(()=>original?{design:source,face,report:base}:sample(source,layer,choice,base,reverse),[source,layer,choice,base,original,face,reverse]);
  // Overlapping copies can make each chart cell part of several motifs.
  const passes=visible.reduce((sum,l)=>{
    if (!l.repeat || l.repeat.axis==='horizontal' || l.repeat.gapY>=0) return sum+1;
    const height=repeatHeight(l.repeat,l.width,layerHeight(l));
    return sum+height/(height+l.repeat.gapY);
  },0);
  const automatic=source.width*source.height*passes<140000;
  const list=useMemo(()=>{
    return options(source,layer).map(({label,a},i)=>{
      if (!i) return {label,a,stats:base};
      if (!automatic) return {label,a};
      const r=sample(source,layer,a,base,reverse).report;
      return {label,a,stats:r && totals(r),invalid:!r};
    });
  },[source,layer,base,automatic,reverse]);
  function select(next:Adjustment) {
    if (!automatic && current.report) {
      const previous=list.find(v=>same(choice,v.a));
      if (previous) setChecked({...checked,[previous.label]:totals(current.report)});
    }
    setChoice(next);
  }
  const chosen=current.design;
  const size=chosen && triangleSize(chosen.triangle!,chosen.gauge);
  const patch=(fields:Partial<Adjustment>)=>select({...choice,...fields});
  const changes=source.layers.some((l,i)=>design.layers[i].protection!==l.protection);
  const locked=t.size==='length'?'Length · '+design.height+' rows':t.size==='width'?'Width · '+design.width:'Repeats · '+t.target+' × '+t.unit+' + '+t.remainder;
  return <Dialog title="Check clipping" close={close}>
    <div className="clip-body">
      <section className="clip-controls">
        {yarns && <div role="group" aria-label="Inspect clipping on" className="sc-group">
          {[false,true].map(b=><button key={String(b)} aria-pressed={inspectBack===b}
            onClick={()=>{setBack(b);setChecked({});}}>Side {b?'B':'A'}</button>)}
        </div>}
        <h3>{yarns?'Side A protection':'Protection'}</h3>
        <label>Layer<select value={id} onChange={e=>{
          const next=source.layers.find(l=>l.id===e.target.value)!;
          setId(next.id);setChecked({});setChoice(initialAdjustment(source,next));
        }}>{visible.map((l,i)=><option key={l.id} value={l.id}>{i+1}. {l.source.name}</option>)}</select></label>
        <ProtectionControls design={source} layer={layer} change={protection=>{
          setChecked({});
          setSource({...source,layers:source.layers.map(l=>l===layer?{...l,protection}:l)});
        }} />
        <h3>{yarns?'Side A placement':'Custom placement'}</h3>
        <Field label="Start count" min={1} max={256} value={choice.start} onChange={start=>patch({start})} />
        <div className="clip-pair">
          <Field label="Right (+)" value={choice.dx} onChange={dx=>patch({dx})} />
          <Field label="Up (+)" value={choice.dy} onChange={dy=>patch({dy})} />
          {layer.repeat && layer.repeat.axis!=='vertical' && <Field label="Column gap" min={0} max={8192} value={choice.gapX} onChange={gapX=>patch({gapX})} />}
          {layer.repeat && layer.repeat.axis!=='horizontal' && <Field label="Row gap" min={minRowGap(layer)} max={layer.repeat.group?4096:8192} value={choice.gapY} onChange={gapY=>patch({gapY})} />}
        </div>
        <p>Offsets and spacing affect {layer.repeat?.group?'the entire group':'this layer'}. Negative offsets move left or down.
          {layer.repeat && layer.repeat.axis!=='horizontal' && ' A negative row gap overlaps repeats.'}
          {reverse && ' Zoom & edit opens the matching copy on Side A.'}</p>
      </section>
      <section className="clip-compare">
        <div className="motif-heading"><h3>Compare placements</h3><span>{locked}</span></div>
        <div className="clip-table">
          <div className="clip-line"><strong>Option</strong><span>Cut</span><span>New</span><span>Reserved</span><span>Margin</span></div>
          {list.map(v=>{
            const active=same(choice,v.a);
            const stats=active?current.report:v.stats ?? checked[v.label];
            return <button key={v.label} className="clip-line" aria-pressed={active}
              disabled={'invalid' in v && v.invalid} onClick={()=>select(v.a)}>
              <span>{v.label}</span>{stats?<Metrics report={stats}/>:<span className="clip-wide">{'invalid' in v && v.invalid?'Unavailable':'Check'}</span>}
            </button>;
          })}
          {!list.some(v=>same(choice,v.a)) && current.report && <div className="clip-line clip-custom"><strong>Custom</strong><Metrics report={current.report}/></div>}
        </div>
        {chosen && size && current.report ? <div className="clip-result" aria-live="polite">
          <strong>{base.cut} → {current.report.cut} cut · {current.report.fresh} new · {current.report.reserved} reserved</strong>
          <span>{size.width} {design.doubleKnit?'pairs':'sts'} ({signed(size.width-design.width)}) × {size.height} rows ({signed(size.height-design.height)})</span>
          <span>{size.peakCm.toFixed(1)} × {size.length.toFixed(1)} cm · Turn after {size.turn}</span>
        </div> : <p role="alert" className="error-text">{current.error}</p>}
        <p>{reverse && 'Side B results. Moving right on A moves left on B. '}Cut counts cells beyond the shape or section across all visible layers. Reserved counts shaping and border cells separately. Margin is the nearest protected cell on this layer from the {face.triangle!.fixed} edge.</p>
      </section>
      {current.face && current.report && <Issues key={[id,inspectBack,choice.start,choice.dx,choice.dy,choice.gapX,choice.gapY].join(':')}
        design={current.face} report={current.report} locate={item=>locate(reverse?
          {...item,id:{...item.id,col:-item.id.col},focusX:design.width-1-item.focusX}:item)} original={original && !changes} />}
    </div>
    <footer className="clip-footer">
      {changes && <span>Protection changes pending</span>}
      <button className="secondary-button" onClick={close}>Cancel</button>
      <button className="primary-button" disabled={!chosen || (original && !changes)}
        onClick={()=>chosen && apply(chosen)}>{original && changes?'Save protection':'Apply selected'}</button>
    </footer>
  </Dialog>;
}
