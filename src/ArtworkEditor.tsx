import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CLEAR, CODES, type Grid } from './motif';
import { paintChart, paintLayer, type Canvas, type Design, type Layer, type Yarns } from './scarf';
import { triangleRows } from './triangle';
import {
  copyBox, copyKey, editStatus, inBody, moveCopy, paintCells, pickCopy, resetCopy,
  type Brush, type Cell, type CopyId, type Mode,
} from './artworkEdits';
import './artworkEditor.css';

// Custom strokes can introduce more colors than a motif's indexed palette.
export function EditPixels({design,layer,grid}:{design:Canvas;layer?:Layer;grid?:Grid}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const {width,height,triangle,chartEdits,gauge} = design;
  useLayoutEffect(()=>{
    const ctx = canvas.current!.getContext('2d')!;
    const image = ctx.createImageData(width,height);
    const colors = new Map<string,number>();
    function put(x:number,y:number,code:string) {
      let rgb = colors.get(code);
      if (rgb===undefined) {
        const color = code.startsWith('#') ? code : grid!.palette[CODES.indexOf(code)];
        rgb = parseInt(color.slice(1),16);
        colors.set(code,rgb);
      }
      const i = 4*(x+y*width);
      image.data[i]=rgb>>16; image.data[i+1]=(rgb>>8)&255;
      image.data[i+2]=rgb&255; image.data[i+3]=255;
    }
    if (layer && grid) paintLayer(design,layer,grid,put);
    else paintChart(design,put);
    ctx.putImageData(image,0,0);
  },[width,height,triangle,chartEdits,gauge,design.background,layer,grid]);
  return <canvas className="motif-pixels" ref={canvas} width={width} height={height} />;
}

type Stroke = {
  start:Cell; last:Cell; base:Design; next:Design; id?:CopyId; tool:Brush; full:boolean;
};
export type ArtworkEditor = ReturnType<typeof useArtworkEditor>;
const cellCount = (n:number)=>n+(n===1?' cell':' cells');
export function copyLabel({row,col}:CopyId) {
  if (!row && !col) return 'Base copy';
  return [col && Math.abs(col)+(col<0?' left':' right'),row && Math.abs(row)+(row<0?' down':' up')].filter(Boolean).join(' · ');
}

export function useArtworkEditor(design:Design, selected:string|null, select:(id:string|null)=>void, commit:(d:Design)=>void, yarns?:Yarns) {
  const [mode,setMode] = useState<Mode>('layout');
  const [tool,setTool] = useState<Brush>('move');
  const [picked,setColor] = useState('#ffe099');
  // A new stroke must not introduce a third yarn and disable the paired chart.
  const color=yarns ? [yarns.mc,yarns.cc].find(c=>c.toUpperCase()===picked.toUpperCase()) ??
    (design.background.toUpperCase()===yarns.mc.toUpperCase()?yarns.cc:yarns.mc) : picked;
  const [target,setTarget] = useState<CopyId>();
  const [group,setGroup] = useState(false);
  const [draft,preview] = useState<Design>();
  const [hint,setHint] = useState('');
  const stroke = useRef<Stroke | null>(null);
  const rows = useMemo(()=>design.triangle ? triangleRows(design.triangle,design.gauge) : [],[design.triangle,design.gauge]);
  const status = useMemo(()=>editStatus(design,rows),[design,rows]);
  const current = target?.layerId===selected ? target : undefined;
  const layer = current && (draft ?? design).layers.find(l=>l.id===current.layerId);
  const box = current && layer?.visible ? copyBox(layer,current) : undefined;

  function cancel() {
    stroke.current=null;
    preview(undefined);
  }
  function choose(next:Mode) {
    cancel(); setMode(next); setHint(''); setTarget(undefined); setGroup(false);
    setTool(next==='copy'?'move':'paint');
  }
  function pick(id?:CopyId) {
    setTarget(id); setHint(''); setGroup(false);
    if (id) select(id.layerId);
  }
  function nudge(dx:number,dy:number) {
    if (!current || !box) return;
    const d = moveCopy(design,current,dx,dy,group);
    if (d!==design) commit(d);
  }
  function draw(cell:Cell) {
    const s = stroke.current;
    if (!s || s.base!==design) return;
    const dx = cell.x-s.last.x, dy = cell.bottom-s.last.bottom;
    if (s.tool==='move' && s.id) {
      s.next = moveCopy(s.base,s.id,cell.x-s.start.x,cell.bottom-s.start.bottom,group);
    } else {
      const points = [];
      const count = Math.max(Math.abs(dx),Math.abs(dy),1);
      for (let i=1;i<=count;i++) points.push({
        x:s.last.x+Math.round(dx*i/count),bottom:s.last.bottom+Math.round(dy*i/count),
      });
      s.next = paintCells(s.next,s.id,points,s.tool==='erase'?CLEAR:s.tool==='restore'?undefined:color,rows,s.full);
    }
    s.last = cell;
    preview(s.next);
  }
  function start(cell:Cell,full:boolean) {
    if (stroke.current || mode==='layout') return;
    const copy = mode==='copy';
    if (!inBody(rows,cell.x,cell.bottom) && !(full && copy)) {
      setHint(copy ? 'Choose Full pattern to edit a masked copy.' : 'Choose a body stitch. Borders and shaping are reserved.');
      return;
    }
    let id = copy ? current : undefined;
    if (copy && (tool==='move' || !box)) {
      id = pickCopy(design,cell,selected ?? undefined);
      if (!id) { setHint('Choose a repeating motif on the chart.'); return; }
      if (!current || current.layerId!==id.layerId || copyKey(current)!==copyKey(id)) pick(id);
      if (tool!=='move') return;
    }
    if (copy && tool!=='move' && box && (cell.x<box.x || cell.x>=box.x+box.width ||
        cell.bottom<box.bottom || cell.bottom>=box.bottom+box.height)) {
      setHint('Use Move to select another copy.');
      return;
    }
    setHint('');
    stroke.current={start:cell,last:cell,base:design,next:design,id,tool,full};
    if (tool!=='move') draw(cell);
  }
  function finish(cell:Cell) {
    const s = stroke.current;
    if (s && s.base===design) {
      if (cell.x!==s.last.x || cell.bottom!==s.last.bottom) draw(cell);
      if (s.next!==design) commit(s.next);
    }
    cancel();
  }
  return {mode,choose,tool,setTool,color,setColor,yarns,group,setGroup,current,pick,layer,box,
    hint,setHint,status,nudge,start,draw,finish,cancel,draft:stroke.current?.base===design ? draft : undefined};
}

export function EditBar({editor:e}:{editor:ArtworkEditor}) {
  return <div className="ae-bar">
    <div className="sc-group" role="group" aria-label="Edit target">
      {(['layout','copy','chart'] as const).map((mode,i)=><button key={mode}
        aria-pressed={e.mode===mode} onClick={()=>e.choose(mode)}>{['Layout','One copy','Chart'][i]}</button>)}
    </div>
    {e.mode==='layout' ? <span>Move layers and repeat groups</span> :
      <div className="sc-group ae-tools" role="group" aria-label="Editing tools">
        {(['move','paint','erase','restore'] as const).map((tool,i)=>tool==='move' && e.mode==='chart' ? null :
          <button key={tool} aria-pressed={e.tool===tool} onClick={()=>{e.setHint('');e.setTool(tool);}}>
            {['Move','Paint','Erase','Restore'][i]}</button>)}
        {e.yarns ? <div className="ae-colors">{(['mc','cc'] as const).map(role=>{
          const c=e.yarns![role];
          return (
          <button key={role} title={role.toUpperCase()+' '+c} aria-label={'Paint '+role.toUpperCase()}
            aria-pressed={e.color===c} style={{background:c}} onClick={()=>{e.setColor(c);e.setTool('paint');e.setHint('');}} />);
        })}</div>
          : <input type="color" aria-label="Paint color" value={e.color} onChange={event=>{e.setColor(event.target.value);e.setTool('paint');}} />}
      </div>}
    {e.hint && <span className="ae-hint" role="status">{e.hint}</span>}
  </div>;
}

export function EditTools({design,editor:e,apply}:{design:Design;editor:ArtworkEditor;apply:(d:Design)=>void}) {
  const copy = e.mode==='copy';
  const colors = new Set(e.yarns ? [e.yarns.mc,e.yarns.cc] : [design.background,...design.layers.flatMap(l=>(l.edited ?? l.source).palette)]);
  if (design.yarns) { colors.add(design.yarns.mc); colors.add(design.yarns.cc); }
  const edit = e.current && e.layer?.copyEdits?.[copyKey(e.current)];
  return <section className="ae-panel">
    <h2>{copy?'One copy':'Fixed chart'}</h2>
    <p>{copy?'Select a repeat with Move. Drag or use the arrow keys. Paint stays with this copy.':
      'Paint stays at the same row and distance from the '+design.triangle!.fixed+' edge.'}</p>
    <strong>Pick a color</strong>
    <div className="ae-colors">{Array.from(colors).map(c=><button key={c} style={{background:c}}
      title={c} aria-label={'Paint '+c} aria-pressed={c.toLowerCase()===e.color.toLowerCase()}
      onClick={()=>{e.setColor(c);e.setTool('paint');e.setHint('');}} />)}</div>
    <p>Erase {copy?'reveals the layer below.':'uses the scarf background.'} Restore removes a local edit.</p>
    {copy && e.layer && e.current && <>
      <strong>{e.layer.source.name} · {copyLabel(e.current)}</strong>
      <p>Offset {edit?.dx ?? 0} across · {edit?.dy ?? 0} up</p>
      {e.layer.repeat?.group && <label className="motif-check"><input type="checkbox" checked={e.group}
        onChange={ev=>e.setGroup(ev.target.checked)} />Move group together</label>}
      <div className="sc-group ae-nudge">{[[-1,0],[0,1],[0,-1],[1,0]].map(([x,y],i)=>
        <button key={i} disabled={!e.box} aria-label={'Move copy '+['left','up','down','right'][i]}
          onClick={()=>e.nudge(x,y)}>{['←','↑','↓','→'][i]}</button>)}</div>
      <button className="secondary-button" disabled={!edit} onClick={()=>apply(resetCopy(design,e.current!))}>Reset this copy</button>
    </>}
    {!copy && <button className="secondary-button" disabled={!e.status.fixed}
      onClick={()=>apply({...design,chartEdits:undefined})}>Reset chart edits</button>}
    <button className="motif-link" onClick={()=>e.choose('layout')}>Back to layout</button>
  </section>;
}

export function EditList({editor:e,locate}:{editor:ArtworkEditor;locate:(row:number,x:number)=>void}) {
  const {fixed,hidden,items} = e.status;
  if (!items.length && !fixed) return null;
  return <section className="ae-list">
    <div className="motif-heading"><strong>Local edits</strong>
      <button className="motif-link" onClick={()=>e.choose('chart')}>Chart · {fixed}</button>
    </div>
    {!!hidden && <p className="ae-alert">{cellCount(hidden)} hidden by shape</p>}
    {items.map(({id,box,name,visible,clipped,count})=><button key={id.layerId+':'+copyKey(id)} onClick={()=>{
      e.choose('copy'); e.pick(id);
      if (box) locate(box.bottom+box.height/2,box.x+box.width/2);
    }}>
      <strong>{name} · {copyLabel(id)}</strong>
      <span className={!visible || clipped?'ae-alert':''}>{!visible?'Hidden':clipped?cellCount(clipped)+' hidden':count?cellCount(count):'Moved'}</span>
    </button>)}
  </section>;
}
