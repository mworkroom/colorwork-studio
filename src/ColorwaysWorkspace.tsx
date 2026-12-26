import { useMemo, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { MotifCanvas } from './MotifCanvas';
import { downloadBlob, fileSafeName } from './storage';
import { yarnRows, type Slot, type YarnRow } from './yarn';
import { type Library } from './YarnLibrary';
import { Materials, YarnChart, YarnPanel } from './YarnChart';
import { height, limit, resizeRows, type Colorways, type Way } from './colorways';
import { ColorwayBands, NumberField } from './ColorwayBands';
import { ColorwayPreview } from './ColorwayPreview';
import { ColorwayShape } from './ColorwayShape';
import { garmentSize, type Garment } from './garment';
import './colorways.css';
import './yarn.css';

type Save = (project:Colorways)=>void;
type Edit = {project:Colorways; selection:number[]; extra:number};

function RepeatPanel({p,way,change,update,draft}:{
  p:Colorways;way:Way;change:(w:Way)=>void;update:Save;draft:(rows:string[]|null)=>void;
}) {
  const [code,setCode] = useState('1');
  const [repeats,setRepeats] = useState(false);
  const width=p.pattern[0].length, rows=p.pattern.length;
  const grid={width,height:rows,rows:p.pattern,palette:[way.bands[0].mc,way.bands[0].cc]};
  const size=(n:number,period:number)=>repeats?Number((n/period).toFixed(3)):n;
  function setHeight(n:number) {
    const total = repeats?Math.round(n*rows):n;
    if(total<height(way) && !confirm('Trim this colorway to '+total+' rows?')) return;
    change(resizeRows(way,total));
  }
  return <div className="cw-settings">
    <div className="cw-between"><strong>Size</strong>
      <div className="segmented">{['Sts & rows','Repeats'].map((s,i)=><button key={s}
        className={repeats===!!i?'active':''} onClick={()=>setRepeats(!!i)}>{s}</button>)}</div></div>
    <div className="cw-fields" key={String(repeats)}>
      <NumberField label={repeats?'Across':'Stitches'} value={size(way.width,width)} max={repeats?Math.floor(limit/width):limit}
        onChange={n=>change({...way,width:repeats?n*width:n})}/>
      <NumberField label={repeats?'Down':'Total rows'} value={size(height(way),rows)} max={repeats?Math.floor(limit/rows):limit} onChange={setHeight}/>
    </div>
    <strong>Shared repeat · {width} × {rows}</strong>
    <div className="cw-between">
      <div className="segmented">{['MC','CC'].map((s,i)=><button key={s} className={code===String(i)?'active':''}
        onClick={()=>setCode(String(i))}><i style={{background:grid.palette[i]}}/>{s}</button>)}</div>
      <small>Draw with band 1 colors</small>
    </div>
    <div className="cw-draw">
      <MotifCanvas grid={grid} code={code} tool="pencil" ratio={1} guides selection={null} select={()=>{}}
        onDraft={draft} change={pattern=>update({...p,pattern})}/>
    </div>
    <div className="cw-fields">
      {(['startX','startY','stagger'] as const).map((k,i)=><NumberField key={k} min={-limit}
        label={['Start X','Start Y','Stagger'][i]} value={p[k]} onChange={v=>update({...p,[k]:v})}/>)}
    </div>
    <small>Offsets start at 0 in the top left. Stagger shifts each repeat down the fabric by the specified stitches to the right.</small>
    <div className="cw-fields">
      {(['stitches','rows'] as const).map((k,i)=><NumberField key={k} decimal max={999}
        label={i?'Rows / 10 cm':'Stitches / 10 cm'} value={p.gauge[k]} onChange={v=>update({...p,gauge:{...p.gauge,[k]:v}})}/>)}
    </div>
  </div>;
}

function Editor({p,save,editRepeat,library}:{p:Colorways;save:Save;editRepeat:boolean;library:Library}) {
  const [panel,setPanel] = useState(editRepeat?'Repeat & size':'Bands');
  const [range,setRange] = useState([0,0]);
  const [draft,setDraft] = useState<string[]|null>(null);
  const [shapeDraft,setShapeDraft]=useState<{way:Way;garment:Garment}>();
  const [compare,setCompare] = useState<number>();
  const [flat,setFlat] = useState(false);
  const [zoom,setZoom] = useState(1);
  const [view,setView]=useState<'fabric'|'chart'|'materials'>('fabric');
  const [extra,setExtra]=useState(-1);
  const [slot,setSlot]=useState<Slot>();
  const past = useRef<Edit[]>([]);
  const future = useRef<Edit[]>([]);
  const {active,ways} = p;
  const way=ways[active];
  const selection=range.map(n=>Math.min(way.bands.length-1,n));
  const rows=useMemo(()=>yarnRows(way),[way]);
  const current=rows.find(r=>r.index===selection[0]&&r.extra===extra)??rows.find(r=>r.index===selection[0])!;
  function select({index,extra}:Pick<YarnRow,'index'|'extra'>,slot?:Slot) {
    setRange([index,index]);setExtra(extra);setSlot(slot);setPanel('Yarn');
  }
  const navigation={way,rows,current,select};
  const other=compare===undefined || compare===active ? undefined : ways[compare];
  function update(next:Colorways) {
    if(next.ways.some(w=>height(w)>limit)) {alert('Use at most '+limit+' rows per colorway.');return;}
    past.current=[...past.current.slice(-49),{project:p,selection,extra}];
    future.current=[];
    save(next);
  }
  function history(from:Edit[],to:Edit[]) {
    const next=from.pop();
    if(!next) return;
    to.push({project:p,selection,extra});
    if(next.project.ways.length!==ways.length || next.project.active!==active) setCompare(undefined);
    setRange(next.selection);setExtra(panel==='Yarn'?next.extra:-1);
    save(next.project);
  }
  function change(next:Way) {
    update({...p,ways:ways.map((w,i)=>i===active?next:w)});
  }
  function duplicate() {
    update({...p,active:ways.length,ways:[...ways,{...structuredClone(way),name:way.name+' copy'}]});
    setCompare(active);setExtra(-1);
  }
  function remove() {
    if(!confirm('Remove “'+way.name+'” from this project?')) return;
    update({...p,active:0,ways:ways.filter((_,i)=>i!==active)});
    setCompare(undefined);setRange([0,0]);setExtra(-1);
  }
  const shown=shapeDraft?.way===way?{...way,garment:shapeDraft.garment}:way;
  const ratio=p.gauge.stitches/p.gauge.rows;
  const size=garmentSize(shown,height(shown),ratio);
  const second=other?garmentSize(other,height(other),ratio):size;
  const preview={project:draft?{...p,pattern:draft}:p,flat,zoom,
    maxBands:Math.max(way.bands.length,other?.bands.length??0),
    maxRows:Math.max(size.rows,second.rows),maxWidth:Math.max(size.width,second.width)};
  return <div className="cw-layout">
    <main className="cw-main">
      <div className="cw-tools">
        <input className="cw-title" aria-label="Project name" placeholder="Untitled project" value={p.name}
          onChange={e=>update({...p,name:e.target.value})}/>
        <button disabled={!past.current.length} onClick={()=>history(past.current,future.current)}>Undo</button>
        <button disabled={!future.current.length} onClick={()=>history(future.current,past.current)}>Redo</button>
        <div className="segmented">
          {(['top-down','bottom-up'] as const).map((dir,i)=><button key={dir} className={view==='fabric'&&!flat&&p.direction===dir?'active':''}
            onClick={()=>{setView('fabric');setFlat(false);if(p.direction!==dir)update({...p,direction:dir});}}>{i?'V Bottom-up':'∧ Top-down'}</button>)}
          <button className={view==='fabric'&&flat?'active':''} onClick={()=>{setView('fabric');setFlat(true);}}>Grid</button>
        </div>
        <div className="segmented">
          <button className={view==='chart'?'active':''} onClick={()=>{setView('chart');select(current);}}>Yarn Chart</button>
          <button className={view==='materials'?'active':''} onClick={()=>{setView('materials');select(current);}}>Materials</button>
        </div>
      </div>
      <div className="cw-tools">
        <label>Edit<select aria-label="Edit colorway" value={active} onChange={e=>{
          const next=Number(e.target.value);
          if(compare===next)setCompare(active);
          save({...p,active:next});setRange([0,0]);setExtra(-1);
        }}>{ways.map((w,i)=><option key={i} value={i}>{w.name||'Untitled'}</option>)}</select></label>
        <button onClick={duplicate}>+ Duplicate</button>
        {view==='fabric'?<><label>Compare<select aria-label="Compare with" value={other?compare:''} disabled={ways.length===1}
          onChange={e=>setCompare(e.target.value===''?undefined:Number(e.target.value))}>
          <option value="">Off</option>
          {ways.map((w,i)=>i!==active&&<option key={i} value={i}>{w.name||'Untitled'}</option>)}
        </select></label>
        <div className="cw-zoom">
          <button disabled={zoom<=.5} aria-label="Zoom out fabric" onClick={()=>setZoom(zoom/1.5)}>−</button>
          <button onClick={()=>setZoom(1)}>Fit</button>
          <button disabled={zoom>=6} aria-label="Zoom in fabric" onClick={()=>setZoom(zoom*1.5)}>+</button>
        </div></>:<small>{view==='chart'?'Blank cells follow the band above. Select a number to see the full mix.':'Yarns and unassigned colors by band and role.'}</small>}
      </div>
      {view==='chart'?<YarnChart {...navigation}/>:view==='materials'?<Materials way={way} rows={rows}/>:<div className="cw-preview">
        <ColorwayPreview {...preview} way={shown} selection={selection}
          pick={(i,extend)=>{
            if(panel==='Yarn')return select({index:i,extra:-1});
            setPanel('Bands');setRange(extend?[Math.min(selection[0],i),Math.max(selection[0],i)]:[i,i]);
          }}/>
        {other && <ColorwayPreview {...preview} way={other}/>}
      </div>}
    </main>
    <aside className="cw-side">
      <div className="cw-between"><input aria-label="Colorway name" className="cw-title" placeholder="Colorway name"
        value={way.name} onChange={e=>change({...way,name:e.target.value})}/>
        <button onClick={remove} disabled={ways.length===1}>Remove colorway</button></div>
      <div className="segmented cw-panels">{['Bands','Yarn','Repeat & size','Shape'].map(s=>
        <button key={s} className={panel===s?'active':''} onClick={()=>{
          if(s==='Yarn')select(current);
          else {setPanel(s);setExtra(-1);setView('fabric');}
        }}>{s}</button>)}</div>
      {panel==='Bands'?<ColorwayBands key={active} way={way} library={library} selection={selection} select={setRange} change={change}/>:
        panel==='Shape'?<ColorwayShape key={active} way={way} library={library} draft={shown} size={size} rowsPer10={p.gauge.rows}
          preview={garment=>setShapeDraft(garment?{way,garment}:undefined)} change={change}/>:
        panel==='Yarn'?<YarnPanel {...navigation} library={library} change={change} slot={slot} close={()=>setSlot(undefined)}/>:
        <RepeatPanel p={p} way={way} change={change} update={update} draft={setDraft}/>}
    </aside>
  </div>;
}

export default function ColorwaysWorkspace({current,save,library,actions}:{
  current:Colorways;save:Save;library:Library;actions:React.ReactNode
}) {
  return <div className="cw">
    <StudioHeader projects>
      <div className="header-actions">
        {actions}
        <button className="header-link" onClick={()=>downloadBlob(
          new Blob([JSON.stringify(current)],{type:'application/json'}),fileSafeName(current.name)+'.colorways.json'
        )}>Download JSON</button>
      </div>
    </StudioHeader>
    <Editor key={current.id} p={current} save={save} library={library} editRepeat={current.pattern.every(row=>!row.includes('1'))}/>
  </div>;
}
