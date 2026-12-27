import { useEffect, useRef, useState } from 'react';
import { axisNumbers, type Cell } from './model';
import { yarnInk } from './knitSequence';
import type { Yoke, YokeRows } from './yoke';

const tools=['Paint','No stitch','M','K2tog','SSK','Clear mark','Confirm'] as const;
type Tool=typeof tools[number];

export function YokeChart({p,data,update,color}:{
  p:Yoke;data:YokeRows;update:(p:Yoke,continuing?:boolean)=>void;color:(c:Cell)=>string;
}){
  const [tool,setTool]=useState<Tool>('Paint');
  const [selected,select]=useState(0);
  const [knit,setKnit]=useState(false);
  const [zoom,setZoom]=useState(()=>window.innerWidth<=460?24:30);
  const {chart:c,palette}=p,{box}=data;
  const ink=palette[selected]??palette[0];
  const cols=axisNumbers(c.cols,c.colStart,c.colStep);
  const reverse=knit&&p.direction==='top-down';
  const rows=reverse?[...data.rows].reverse():data.rows;
  const stroke=useRef<'start'|'drawing'|null>(null);
  useEffect(()=>{
    const stop=()=>{stroke.current=null;};
    window.addEventListener('mouseup',stop);
    window.addEventListener('blur',stop);
    return ()=>{window.removeEventListener('mouseup',stop);window.removeEventListener('blur',stop);};
  },[]);
  function edit(y:number,x:number){
    const cell=c.cells[y][x];
    const next={...cell,uncertain:false};
    if(tool==='Paint'&&ink){next.groupId=ink.id;next.noStitch=false;}
    if(tool==='No stitch'){next.noStitch=true;next.symbol=null;}
    if(tool==='Clear mark')next.symbol=null;
    if(tool==='M'||tool==='K2tog'||tool==='SSK'){
      next.noStitch=false;
      next.symbol=tool==='M'?'M1':tool;
    }
    if(next.groupId===cell.groupId&&next.noStitch===cell.noStitch&&next.symbol===cell.symbol&&!cell.uncertain)return;
    const cells=c.cells.slice();cells[y]=cells[y].slice();cells[y][x]=next;
    update({...p,chart:{...c,cells}},stroke.current==='drawing');
    if(stroke.current)stroke.current='drawing';
  }
  return <section className="yk-chart">
    <div className="cw-between">
      <div className="segmented">{['Finished','Row 1 below'].map((s,i)=>
        <button key={s} className={knit===!!i?'active':''} onClick={()=>setKnit(!!i)}>{s}</button>)}</div>
      <select aria-label="Cell size" value={zoom} onChange={e=>setZoom(+e.target.value)}>
        {[24,30,38,46].map(n=><option key={n} value={n}>{n} px</option>)}
      </select>
    </div>
    <div className="yk-paint">
      <select aria-label="Chart tool" value={tool} onChange={e=>setTool(e.target.value as Tool)}>
        {tools.map(t=><option key={t}>{t}</option>)}
      </select>
      <div className="yk-inks">
        {palette.map((entry,i)=><button key={entry.id} title={entry.label+' '+entry.color} aria-label={'Paint '+entry.label}
          aria-pressed={ink===entry} style={{background:entry.color,color:yarnInk(entry.color)}}
          onClick={()=>{select(i);setTool('Paint');}}>{entry.label.slice(0,2)}</button>)}
      </div>
      {ink&&<input type="color" aria-label="Change selected color" value={ink.color}
        onChange={e=>update({...p,palette:palette.map(s=>s===ink?{...s,color:e.target.value}:s)})}/>}
      <button className="secondary-button" aria-label="Add color" disabled={palette.length>=64} onClick={()=>{
        const entry={id:crypto.randomUUID(),label:String(palette.length+1),color:'#CA8C50',originalColor:'#CA8C50'};
        select(palette.length);setTool('Paint');update({...p,palette:[...palette,entry]});
      }}>+</button>
    </div>
    <div className="yk-grid"><table style={{'--cell':zoom+'px'} as React.CSSProperties}>
      <thead><tr><th>Use</th><th>Src</th><th>Rd</th>{cols.map((n,x)=><th key={x}>{n}</th>)}<th>Sts</th></tr></thead>
      <tbody>{rows.map(r=>{
        const {y,source,active}=r;
        return <tr key={y} id={'yk-row-'+y} className={r.issue?'issue':active?'':'skip'}>
          <td><input type="checkbox" aria-label={'Include row '+source} checked={active} disabled={!r.inside}
            onChange={()=>update({...p,omitted:active?[...p.omitted,y]:p.omitted.filter(n=>n!==y)})}/></td>
          <td>{source}</td><td title={r.issue}>{r.number||'–'}</td>
          {c.cells[y].map((cell,x)=>{
            const inside=r.inside&&x>=box.left&&x<=box.right;
            const bg=color(cell),mark=cell.symbol==='M1'?'M':cell.symbol==='K2tog'?'K2':cell.symbol;
            const label='Row '+source+', column '+cols[x]+': '+(cell.noStitch?'No stitch':bg+(cell.symbol?' · '+cell.symbol:''))+(cell.uncertain?' · Review':'');
            return <td key={x} className={'yk-cell'+(inside?'':' dim')+(inside&&x===box.left?' start':'')+(inside&&x===box.right?' end':'')}>
              <button aria-label={label} title={label} disabled={!active||!inside}
                className={(cell.noStitch?'empty':'')+(cell.uncertain?' review':'')}
                style={cell.noStitch?undefined:{background:bg,color:mark?yarnInk(bg):undefined}}
                onMouseDown={e=>{if(e.button===0){stroke.current='start';edit(y,x);}}}
                onMouseEnter={e=>{if(e.buttons===1&&stroke.current&&inside&&active)edit(y,x);}}
                onClick={e=>{if(!e.detail)edit(y,x);}}>
                {cell.noStitch?'×':mark}
              </button></td>;
          })}
          <td title={r.real.length+' × '+p.repeats}>{active?r.total:'–'}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}
