import { useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { Dialog } from './MotifImport';
import { MotifCanvas } from './MotifCanvas';
import { useDocuments } from './motifStorage';
import { COLORWAYS, downloadBlob, fileSafeName } from './storage';
import { height, limit, readColorways, resizeRows, type Colorways, type Way } from './colorways';
import { ColorwayBands, NumberField } from './ColorwayBands';
import { ColorwayPreview } from './ColorwayPreview';
import { ColorwaysStart } from './ColorwaysStart';
import type { Motif } from './motif';
import './colorways.css';

type Save = (project:Colorways)=>void;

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

function Editor({p,save,editRepeat}:{p:Colorways;save:Save;editRepeat:boolean}) {
  const [panel,setPanel] = useState(editRepeat?'Repeat & size':'Bands');
  const [range,setRange] = useState([0,0]);
  const [draft,setDraft] = useState<string[]|null>(null);
  const [compare,setCompare] = useState<number>();
  const [flat,setFlat] = useState(false);
  const [zoom,setZoom] = useState(1);
  const past = useRef<Colorways[]>([]);
  const future = useRef<Colorways[]>([]);
  const {active,ways} = p;
  const way=ways[active];
  const selection=range.map(n=>Math.min(way.bands.length-1,n));
  const other=compare===undefined || compare===active ? undefined : ways[compare];
  function update(next:Colorways) {
    if(next.ways.some(w=>height(w)>limit)) {alert('Use at most '+limit+' rows per colorway.');return;}
    past.current=[...past.current.slice(-49),p];
    future.current=[];
    save(next);
  }
  function history(from:Colorways[],to:Colorways[]) {
    const next=from.pop();
    if(!next) return;
    to.push(p);
    if(next.ways.length!==ways.length || next.active!==active) {
      setCompare(undefined);
      setRange([0,0]);
    }
    save(next);
  }
  function change(next:Way) {
    update({...p,ways:ways.map((w,i)=>i===active?next:w)});
  }
  function duplicate() {
    update({...p,active:ways.length,ways:[...ways,{...structuredClone(way),name:way.name+' copy'}]});
    setCompare(active);
  }
  function remove() {
    if(!confirm('Remove “'+way.name+'” from this project?')) return;
    update({...p,active:0,ways:ways.filter((_,i)=>i!==active)});
    setCompare(undefined);setRange([0,0]);
  }
  const preview={project:draft?{...p,pattern:draft}:p,flat,zoom,
    maxBands:Math.max(way.bands.length,other?.bands.length??0),
    maxRows:Math.max(height(way),other?height(other):0),maxWidth:Math.max(way.width,other?.width??0)};
  return <div className="cw-layout">
    <main className="cw-main">
      <div className="cw-tools">
        <input className="cw-title" aria-label="Project name" placeholder="Untitled project" value={p.name}
          onChange={e=>update({...p,name:e.target.value})}/>
        <button disabled={!past.current.length} onClick={()=>history(past.current,future.current)}>Undo</button>
        <button disabled={!future.current.length} onClick={()=>history(future.current,past.current)}>Redo</button>
        <div className="segmented">
          {(['top-down','bottom-up'] as const).map((dir,i)=><button key={dir} className={!flat&&p.direction===dir?'active':''}
            onClick={()=>{setFlat(false);if(p.direction!==dir)update({...p,direction:dir});}}>{i?'V Bottom-up':'∧ Top-down'}</button>)}
          <button className={flat?'active':''} onClick={()=>setFlat(true)}>Grid</button>
        </div>
      </div>
      <div className="cw-tools">
        <label>Edit<select aria-label="Edit colorway" value={active} onChange={e=>{
          const next=Number(e.target.value);
          if(compare===next)setCompare(active);
          save({...p,active:next});setRange([0,0]);
        }}>{ways.map((w,i)=><option key={i} value={i}>{w.name||'Untitled'}</option>)}</select></label>
        <button onClick={duplicate}>+ Duplicate</button>
        <label>Compare<select aria-label="Compare with" value={other?compare:''} disabled={ways.length===1}
          onChange={e=>setCompare(e.target.value===''?undefined:Number(e.target.value))}>
          <option value="">Off</option>
          {ways.map((w,i)=>i!==active&&<option key={i} value={i}>{w.name||'Untitled'}</option>)}
        </select></label>
        <div className="cw-zoom">
          <button disabled={zoom<=.5} aria-label="Zoom out fabric" onClick={()=>setZoom(zoom/1.5)}>−</button>
          <button onClick={()=>setZoom(1)}>Fit</button>
          <button disabled={zoom>=6} aria-label="Zoom in fabric" onClick={()=>setZoom(zoom*1.5)}>+</button>
        </div>
      </div>
      <div className="cw-preview">
        <ColorwayPreview {...preview} way={way} selection={selection}
          pick={(i,extend)=>{setPanel('Bands');setRange(extend?[Math.min(selection[0],i),Math.max(selection[0],i)]:[i,i]);}}/>
        {other && <ColorwayPreview {...preview} way={other}/>}
      </div>
    </main>
    <aside className="cw-side">
      <div className="cw-between"><input aria-label="Colorway name" className="cw-title" placeholder="Colorway name"
        value={way.name} onChange={e=>change({...way,name:e.target.value})}/>
        <button onClick={remove} disabled={ways.length===1}>Remove</button></div>
      <div className="segmented">{['Bands','Repeat & size'].map(s=>
        <button key={s} className={panel===s?'active':''} onClick={()=>setPanel(s)}>{s}</button>)}</div>
      {panel==='Bands'?<ColorwayBands key={active} way={way} selection={selection} select={setRange} change={change}/>:
        <RepeatPanel p={p} way={way} change={change} update={update} draft={setDraft}/>}
    </aside>
  </div>;
}

export default function ColorwaysWorkspace({motifs}:{motifs:Motif[]}) {
  const docs=useDocuments(COLORWAYS,'colorwork-current-colorways',readColorways);
  const {current,save}=docs;
  const [creating,setCreating]=useState(false);
  const file=useRef<HTMLInputElement>(null);
  const start=(p:Colorways)=>{save(p);setCreating(false);};
  return <div className="cw">
    <StudioHeader colorways>
      <div className="cw-actions">
        {current&&<select aria-label="Open project" value={current.id} onChange={e=>docs.open(docs.items.find(p=>p.id===e.target.value)!)}>
          {docs.items.map(p=><option value={p.id} key={p.id}>{p.name||'Untitled project'}</option>)}</select>}
        <button disabled={docs.loading} onClick={()=>setCreating(true)}>+ New</button>
        <button disabled={docs.loading} onClick={()=>file.current?.click()}>Import</button>
        <input hidden ref={file} type="file" accept=".json,application/json" onChange={async e=>{
          const f=e.target.files?.[0];e.target.value='';
          if(!f)return;
          try {const data=readColorways(JSON.parse(await f.text()));start({...data,id:crypto.randomUUID(),name:data.name+' (import)'});}
          catch {alert('Choose a valid .colorways.json project.');}
        }}/>
        {current&&<>
          <button onClick={()=>downloadBlob(new Blob([JSON.stringify(current)],{type:'application/json'}),fileSafeName(current.name)+'.colorways.json')}>JSON</button>
          <button aria-label="Delete project" title="Delete project" onClick={()=>{
            if(confirm('Delete project “'+current.name+'” and all its colorways?')) void docs.remove(current.id).catch(()=>alert('Could not delete this project.'));
          }}>×</button>
        </>}
      </div>
    </StudioHeader>
    {(docs.failed||docs.status.startsWith('Some')||docs.status.startsWith('Browser')) && <p role="alert">{docs.status}</p>}
    {docs.loading ? <p role="status">Opening Colorways…</p>:current?
      <Editor key={current.id} p={current} save={save} editRepeat={current.pattern.every(row=>!row.includes('1'))}/>:
      <main className="cw-welcome"><h1>Colorways</h1><p>Draw a repeat or use a saved motif or chart.</p>
        <ColorwaysStart motifs={motifs} create={start}/></main>}
    {creating&&<Dialog title="New Colorways project" close={()=>setCreating(false)}>
      <ColorwaysStart motifs={motifs} create={start}/></Dialog>}
  </div>;
}
