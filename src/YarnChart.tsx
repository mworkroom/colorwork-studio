import { useEffect, useRef } from 'react';
import type { Way } from './colorways';
import { trims } from './garment';
import { assign, bandNumbers, materials, promote, samePick, setRecord, slotNames, slots, suffix, type Choice, type Extra, type Slot, type YarnRow } from './yarn';
import { YarnLibrary, yarnInfo, type Library } from './YarnLibrary';

type Navigation = {
  way:Way; rows:YarnRow[]; current:YarnRow;
  select:(row:Pick<YarnRow,'index'|'extra'>,slot?:Slot)=>void;
};
const description=(v:Choice)=>v==='unset'?'Undecided':v==='unused'?'Unused —':v.name+' '+yarnInfo(v);
const status={main:'Main',candidate:'Candidate',used:'Used'};
function YarnValue({value}:{value:Choice}) {
  return typeof value==='object'?<span className="y-name"><i style={{background:value.hex}}/>
    <span><strong>{value.name}</strong>{value.strands&&<small>{yarnInfo(value)}</small>}</span>
  </span>:<small>{value==='unused'?'—': 'Undecided'}</small>;
}
function follows(way:Way,row:YarnRow,key:Slot) {
  return row.extra<0 && row.index>0 && way.bands[row.index].yarn?.mix?.[key]===undefined;
}

export function YarnChart(props:Navigation) {
  const {way,rows,current,select}=props;
  const active=useRef<HTMLTableRowElement>(null);
  useEffect(()=>{
    active.current?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[current.index,current.extra]);
  return <div className="y-table">
    <table aria-label="Yarn Chart"><thead><tr><th>Band</th>
      {slots.map(s=><th key={s}>{slotNames[s]}</th>)}<th>Memo</th></tr></thead>
      <tbody>{rows.map((row,pos)=>{
        const band=way.bands[row.index];
        return <tr key={row.number} ref={row===current?active:null} aria-selected={row===current}>
          <th><button onClick={()=>select(row)} aria-label={'Band '+row.number}>
            <i style={{background:band.mc}}/>{row.number}
            {row.extra>=0&&<small>{status[row.status]}</small>}</button></th>
          {slots.map(key=>{
            // After a mid-band change, print the returning yarn if it differs from the row immediately above.
            const hidden=follows(way,row,key) && samePick(row.mix[key],rows[pos-1].mix[key]);
            const label=slotNames[key]+' · '+description(row.mix[key])+(hidden?' (from above)':'');
            return <td key={key}><button title={label} aria-label={row.number+' '+label} onClick={()=>select(row,key)}>
              {!hidden&&<YarnValue value={row.mix[key]}/>}
            </button></td>;
          })}
          <td><button className="y-note" aria-label={'View memo '+row.number} onClick={()=>select(row)}>{row.memo}</button></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

export function Materials({way,rows}:{way:Way;rows:YarnRow[]}) {
  const list=materials(way,rows);
  const ribbing=trims(way.garment);
  return <div className="y-table y-materials">
    {ribbing.map(({name,hex})=><div key={name}>
      <div><span><i style={{background:hex}}/>Color only</span><small>{hex}</small></div>
      <div className="y-location"><strong>{name}</strong> Ribbing</div>
    </div>)}
    {!list.length&&!ribbing.length&&<p>No yarns in this colorway.</p>}
    {list.map(({hex,yarn,candidate,locations},i)=><div key={i}>
      <div>{yarn?<YarnValue value={yarn}/>:<span><i style={{background:hex}}/>Color only</span>}
        <small>{hex}{candidate?' · Candidate':''}</small></div>
      <div>{Array.from(locations,([role,numbers])=><div key={role} className="y-location">
        <strong>{role}</strong> <span>{bandNumbers(numbers)}</span>
      </div>)}</div>
    </div>)}
  </div>;
}

export function YarnPanel(props:Navigation & {
  library:Library;change:(next:Way)=>void;slot?:Slot;close:()=>void;
}) {
  const {way,rows,current,select,library,change,slot,close}=props;
  const {index,extra,mix,memo}=current;
  const band=way.bands[index];
  const extras=band.yarn?.extras??[];
  const pos=rows.indexOf(current);
  function editExtra(patch:Partial<Extra>) {
    change(setRecord(way,index,{extras:extras.map((x,i)=>i===extra?{...x,...patch}:x)}));
  }
  function add() {
    change(setRecord(way,index,{extras:[...extras,{mix,status:'candidate',memo:''}]}));
    select({index,extra:extras.length});
  }
  function remove() {
    if(!confirm('Remove record '+current.number+'? The band will stay in place.'))return;
    change(setRecord(way,index,{extras:extras.filter((_,i)=>i!==extra)}));
    select({index,extra:-1});
  }
  return <div className="y-panel">
    <div className="cw-between">
      <button aria-label="Previous record" disabled={!pos} onClick={()=>select(rows[pos-1])}>←</button>
      <select aria-label="Yarn record" value={pos} onChange={e=>select(rows[Number(e.target.value)])}>
        {rows.map((r,i)=><option key={r.number} value={i}>Band {r.number}{r.extra>=0?' · '+status[r.status]:''}</option>)}
      </select>
      <button aria-label="Next record" disabled={pos===rows.length-1} onClick={()=>select(rows[pos+1])}>→</button>
    </div>
    <div className="cw-between">
      <strong><i style={{background:band.mc}}/>MC　<i style={{background:band.cc}}/>CC</strong>
      <button onClick={add}>+ Alternative</button>
    </div>
    {extras.length>0&&<div className="cw-map">
      {rows.filter(r=>r.index===index).map(r=><button key={r.number} aria-pressed={r===current}
        onClick={()=>select(r)}>{r.number} · {status[r.status]}</button>)}
    </div>}
    {extra>=0&&<>
      <div className="segmented">{(['candidate','used'] as const).map(s=><button key={s}
        className={current.status===s?'active':''} onClick={()=>editExtra({status:s})}>{s==='used'?'Used mid-band':'Candidate'}</button>)}</div>
      <small>Only the main record controls the preview and following bands.</small>
    </>}
    <div className="y-slots">{slots.map(key=><button key={key} onClick={()=>select(current,key)}>
      <span>{slotNames[key]}{follows(way,current,key)&&<small>From {index}{way.bands[index-1].yarn?.extras?.length?'A':''}</small>}</span>
      <YarnValue value={mix[key]}/>
    </button>)}</div>
    <label>Memo<textarea rows={2} aria-label="Memo" value={memo} placeholder="Yarn changes, notes for sleeves…"
      onChange={e=>extra<0?change(setRecord(way,index,{memo:e.target.value})):editExtra({memo:e.target.value})}/></label>
    {extra>=0&&<div className="cw-between">
      <button onClick={remove}>Remove record</button>
      <button onClick={()=>{change(promote(way,index,extra));select({index,extra:-1});}}>Use for whole band</button>
    </div>}
    {slot&&<YarnLibrary library={library} close={close} pick={{way,index,slot,suffix:extra<0?'':suffix(extra+1),
      value:mix[slot],inherited:follows(way,current,slot),apply:(value,only,keepColors)=>{
        if(extra<0)change(assign(way,index,slot,value,only,keepColors));
        else editExtra({mix:{...mix,[slot]:value??'unset'}});
      }}}/>}
  </div>;
}
