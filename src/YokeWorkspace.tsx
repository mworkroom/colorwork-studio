import { useMemo, useRef, useState, type ReactNode } from 'react';
import { StudioHeader } from './StudioHeader';
import { downloadBlob, fileSafeName } from './storage';
import { Dialog } from './MotifImport';
import { NumberField } from './ColorwayBands';
import { SendToKnit } from './SendToKnit';
import { axisNumbers, type RepeatBox } from './model';
import { colorLookup, fromYoke, topDownCopy, whole, yokeRows, type Yoke, type YokeRows } from './yoke';
import { YokePreview } from './YokePreview';
import { YokeChart } from './YokeChart';
import './yoke.css';

type EditorProps={p:Yoke;data:YokeRows;update:(p:Yoke)=>void};
function Repeat({p,data,update,close}:EditorProps&{close:()=>void}){
  const [box,setBox]=useState(data.box);
  const cols=axisNumbers(p.chart.cols,p.chart.colStart,p.chart.colStep);
  const rows=data.rows.map(r=>r.source);
  return <Dialog title="One repeat" close={close}>
    <form className="cw-start" onSubmit={e=>{e.preventDefault();update({...p,chart:{...p.chart,repeat:box}});close();}}>
      <span>Choose the printed numbers in finished view, with the neck at the top. Both ends are included.</span>
      {([['left','right'],['top','bottom']] as const).map((pair,i)=><div className="cw-fields" key={i}>
        {pair.map((key:keyof RepeatBox)=><label key={key}>{key[0].toUpperCase()+key.slice(1)+(i?' row':' column')}
          <select value={box[key]} onChange={e=>setBox({...box,[key]:+e.target.value})}>
            {(i?rows:cols).map((n,j)=><option key={j} value={j}>{n}</option>)}
          </select></label>)}
      </div>)}
      <div className="cw-fields"><button className="secondary-button" type="button" onClick={()=>setBox(whole(p.chart))}>Whole chart</button>
        <button className="primary-button" disabled={box.left>box.right||box.top>box.bottom}>Confirm repeat</button></div>
    </form>
  </Dialog>;
}

function GaugeForm({p,update,close}:Omit<EditorProps,'data'>&{close:()=>void}){
  const [error,setError]=useState('');
  return <Dialog title="Gauge per 10 cm" close={close}><form className="cw-start" onSubmit={e=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const get=(s:string)=>({stitches:Number(f.get(s+'stitches')),rows:Number(f.get(s+'rows'))});
    const a=get('patternGauge'),b=get('gauge');
    if([a,b].some(g=>!!g.stitches!==!!g.rows)){setError('Enter both values or leave the pair blank.');return;}
    update({...p,patternGauge:a.rows?a:undefined,gauge:b.rows?b:undefined});close();
  }}>
    {(['patternGauge','gauge'] as const).map((key,i)=><div key={key} className="cw-fields">
      {(['stitches','rows'] as const).map(k=><label key={k}>{i?'My':'Pattern'} {k}
        <input name={key+k} type="number" min={1} max={999} step="any" defaultValue={p[key]?.[k]}/></label>)}
    </div>)}
    <span>Gauge changes preview proportions only. Choose your pattern size and repeats yourself.</span>
    {error&&<span role="alert">{error}</span>}
    <button className="primary-button">Save gauge</button>
  </form></Dialog>;
}

function Details({p,data,update}:EditorProps){
  const [dialog,setDialog]=useState<'repeat'|'gauge'>();
  const {box,active,issues}=data;
  const close=()=>setDialog(undefined);
  const measures=[p.patternGauge,p.gauge];
  const neck=active[0]?.total,body=active.at(-1)?.total;
  return <aside className="yk-details">
    <div className="cw-between"><strong>One repeat</strong><button onClick={()=>setDialog('repeat')}>{p.chart.repeat?'Edit repeat':'Set repeat'}</button></div>
    <div className="yk-note">{p.chart.repeat?(box.right-box.left+1)+' columns · '+active.length+' rounds':'Confirm the repeat before converting or sending.'}</div>
    <div className="cw-fields"><NumberField label="Repeats" value={p.repeats} max={1024} onChange={n=>update({...p,repeats:n})}/>
      <label>Size<input value={p.size} placeholder="Optional" onChange={e=>update({...p,size:e.target.value})}/></label></div>
    <div className="yk-stats">
      <label>Rib cast-on<input type="number" min={1} max={999999} placeholder="Optional" aria-label="Rib cast-on"
        key={p.castOn} defaultValue={p.castOn} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
        onBlur={e=>{
          const el=e.currentTarget,n=el.value?el.valueAsNumber:undefined;
          if(el.validity.valid&&n!==p.castOn)update({...p,castOn:n});
          else el.value=String(p.castOn??'');
        }}/></label>
      <div>Neck pattern <b>{neck??'–'} sts</b></div>
      <div>Body edge <b>{body??'–'} sts</b></div>
    </div>
    <div className="cw-between"><strong>Gauge / 10 cm</strong><button onClick={()=>setDialog('gauge')}>Edit</button></div>
    {measures.map((g,i)=><div className="cw-between yk-note" key={i}><span>{i?'Mine':'Pattern'}</span>
      <span>{g?g.stitches+' sts × '+g.rows+' rows':'—'}</span></div>)}
    <div className="yk-checks">
      <strong>{!active.length?'Include at least one round':issues.length?'Check '+issues.length+' round'+(issues.length===1?'':'s'):'Round counts match'}</strong>
      {issues.map(r=><button key={r.y} onClick={()=>{
        const row=document.getElementById('yk-row-'+r.y);
        (row?.querySelector('.review:enabled')??row)?.scrollIntoView({block:'center',inline:'nearest'});
      }}>
        Rd {r.number} · {r.issue}</button>)}
    </div>
    <div className="yk-note">Src = original row. Uncheck to skip it. Rd = knitting round. Sts = stitches around.</div>
    <div className="yk-note">M adds one stitch in its cell color. Check orange cells with Paint → Confirm or edit the mark.</div>
    {dialog==='repeat'&&<Repeat p={p} data={data} update={update} close={close}/>}
    {dialog==='gauge'&&<GaugeForm p={p} update={update} close={close}/>}
  </aside>;
}

export function YokeWorkspace({p,save,actions}:{p:Yoke;save:(p:Yoke)=>void;actions:ReactNode}){
  const past=useRef<Yoke[]>([]),future=useRef<Yoke[]>([]);
  const data=useMemo(()=>yokeRows(p),[p]);
  const color=useMemo(()=>colorLookup(p),[p.palette]);
  const ready=!!p.chart.repeat&&!!data.active.length;
  const top=p.direction==='top-down';
  function update(next:Yoke,continuing=false){
    if(!continuing)past.current=[...past.current.slice(-49),p];
    future.current=[];save(next);
  }
  function history(redo:boolean){
    const [from,to]=redo?[future,past]:[past,future];
    const next=from.current.pop();
    if(next){to.current.push(p);save(next);}
  }
  return <div className="cw yk">
    <StudioHeader projects><div className="header-actions">{actions}
      <button className="header-link" onClick={()=>downloadBlob(new Blob([JSON.stringify(p)],{type:'application/json'}),fileSafeName(p.name)+'.yoke.json')}>Download JSON</button>
    </div></StudioHeader>
    <div className="cw-tools yk-tools">
      <strong>Yoke · {top?'Top-down':'Bottom-up'}</strong>
      <input className="cw-title" aria-label="Project name" value={p.name} placeholder="Project name" onChange={e=>update({...p,name:e.target.value})}/>
      <button disabled={!past.current.length} onClick={()=>history(false)}>Undo</button>
      <button disabled={!future.current.length} onClick={()=>history(true)}>Redo</button>
      {!top&&<button disabled={!ready} onClick={()=>save(topDownCopy(p))}>Make top-down copy</button>}
      <SendToKnit make={ready&&!data.issues.length?()=>fromYoke(p):null}/>
    </div>
    <main className="yk-layout">
      <YokeChart p={p} data={data} update={update} color={color}/>
      <YokePreview p={p} data={data}/>
      <Details p={p} data={data} update={update}/>
    </main>
  </div>;
}
