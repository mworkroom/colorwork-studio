import { useEffect, useRef, useState } from 'react';
import { deleteBands, editRange, height, isHex, limit, moveBands, spans, type Band, type Way } from './colorways';
import { TrashIcon } from './SavedRow';

export function NumberField({label,value,min=1,max=limit,onChange,decimal=false}:{
  label:string;value:number;min?:number;max?:number;onChange:(n:number)=>void;decimal?:boolean;
}) {
  return <label>{label}<input key={value} type="number" defaultValue={value} min={min} max={max} step={decimal?'any':1}
    onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}
    onBlur={e=>{
      const el=e.currentTarget;
      if(el.value && el.validity.valid && el.valueAsNumber!==value) onChange(el.valueAsNumber);
      el.value=String(value);
    }}/></label>;
}

export function ColorField({role,value,apply}:{role:string;value:string;apply:(s:string)=>void}) {
  const [draft,setDraft] = useState<string>();
  return <div className="cw-ink">
    <input type="color" aria-label={role+' color'} value={value} onChange={e=>apply(e.target.value.toUpperCase())}/>
    <label>{role}<input aria-label={role+' hex'} value={draft ?? value} placeholder="#RRGGBB" maxLength={7}
      onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}
      onChange={e=>{
        const raw=e.target.value;
        setDraft(raw);
        const hex=raw.startsWith('#')?raw:'#'+raw;
        if(isHex(hex)) apply(hex.toUpperCase());
      }} onBlur={()=>setDraft(undefined)}/></label>
  </div>;
}

type Props = {way:Way; selection:number[]; select:(range:number[])=>void; change:(w:Way)=>void};

export function ColorwayBands({way,selection,select,change}:Props) {
  const [first,last] = selection;
  const selected = way.bands[first];
  const ranges = spans(way);
  const list = useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const box = list.current!;
    const reveal = ()=>{
      const head = box.children[first] as HTMLElement;
      const tail = box.children[last] as HTMLElement;
      if(!head || !tail) return;
      const bottom = tail.offsetTop + tail.offsetHeight;
      if(head.offsetTop < box.scrollTop || bottom-head.offsetTop > box.clientHeight)
        box.scrollTop=head.offsetTop;
      else if(bottom > box.scrollTop+box.clientHeight)
        box.scrollTop=bottom-box.clientHeight;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(box);
    return ()=>observer.disconnect();
  },[first,last]);
  const [role,setRole] = useState<'mc'|'cc'>('cc');
  const colors = Array.from(new Set(way.bands.flatMap(b=>[b.mc,b.cc])));
  const patch = (v:Partial<Band>)=>change(editRange(way,first,last,v));
  const length = selected.length ?? way.interval;
  const maxLength = Math.floor((limit-height(way)+ranges[last].end-ranges[first].start)/(last-first+1));
  const uniform = way.bands.slice(first,last+1).every(b=>(b.length??way.interval)===length);
  const count = way.bands.length;
  const lastStart = count-1-(last-first);
  const deleteLabel = first===last?'Delete band '+(first+1):'Delete bands '+(first+1)+'–'+(last+1);
  function removeSelected() {
    const next = deleteBands(way,first,last);
    if(next===way || !confirm(deleteLabel+' from “'+(way.name||'Untitled')+'”?')) return;
    const index = Math.min(first,next.bands.length-1);
    change(next);
    select([index,index]);
  }
  function move(destination:number) {
    const next = moveBands(way,first,last,destination);
    if(next===way) return;
    change(next);
    select([destination,destination+last-first]);
  }
  const maxCount = count+Math.floor((limit-height(way))/way.interval);
  function resize(n:number) {
    if(n<count && !confirm('Remove bands '+(n+1)+'–'+count+' from this colorway?')) return;
    const {mc,cc} = way.bands[count-1];
    change({...way,bands:Array.from({length:n},(_,i)=>way.bands[i] ?? {mc,cc})});
    if(n>count) select([count,n-1]);
    else select([Math.min(first,n-1),Math.min(last,n-1)]);
  }
  return <>
    <div className="cw-fields">
      <NumberField label="Bands" value={count} max={maxCount} onChange={resize}/>
      <NumberField label="Rows per band" value={way.interval} onChange={interval=>change({...way,interval})}/>
    </div>
    <div className="cw-edit">
      <div className="cw-between cw-selection">
        <div aria-live="polite"><strong>{first===last?'Band '+(first+1):'Bands '+(first+1)+'–'+(last+1)}</strong>
          <span>Rows {ranges[first].start+1}–{ranges[last].end}</span></div>
        <button onClick={()=>patch({length:undefined})} disabled={!way.bands.slice(first,last+1).some(b=>b.length)}
          title="Reset custom lengths (*) to the default rows per band">Reset rows</button>
        <button onClick={()=>select([0,count-1])}>All</button>
        <button className="saved-trash" aria-label={deleteLabel} disabled={lastStart===0}
          title={lastStart===0?'Keep at least one band':deleteLabel} onClick={removeSelected}><TrashIcon/></button>
      </div>
      <div className="cw-fields">
        <NumberField label="From" value={first+1} max={count} onChange={n=>select([n-1,Math.max(n-1,last)])}/>
        <NumberField label="To" value={last+1} max={count} onChange={n=>select([Math.min(first,n-1),n-1])}/>
        <label>Rows<input key={[first,last,length,uniform].join('-')} aria-label="Selected band rows" type="number"
          placeholder="Mixed" defaultValue={uniform?length:''} min={1} max={maxLength}
          onKeyDown={e=>{if(e.key==='Enter') e.currentTarget.blur();}}
          onBlur={e=>{
            const el=e.currentTarget;
            if(el.validity.valid && el.value && (!uniform||el.valueAsNumber!==length))
              patch({length:el.valueAsNumber===way.interval?undefined:el.valueAsNumber});
            el.value=uniform?String(length):'';
          }}/></label>
      </div>
      <div className="cw-fields" key={first+'-'+last}>
        {(['mc','cc'] as const).map(key=><ColorField key={key} role={key.toUpperCase()} value={selected[key]}
          apply={hex=>{setRole(key);patch({[key]:hex});}}/>)}
      </div>
      <div className="cw-palette"><select aria-label="Apply swatch to" value={role} onChange={e=>setRole(e.target.value as 'mc'|'cc')}>
        <option value="mc">MC</option><option value="cc">CC</option></select>
        <div>{colors.map(color=><button key={color} style={{background:color}} aria-label={'Apply '+color+' to '+role.toUpperCase()}
          title={color} onClick={()=>patch({[role]:color})}/>)}</div>
      </div>
      {first!==last && <small>First band shown. Only edits apply to all.</small>}
    </div>
    <div className="cw-line cw-legend"><span>No.</span><span>MC</span><span>CC</span><span>Rows</span></div>
    <div className="cw-list" ref={list}>
      {way.bands.map((b,i)=><button key={i} className="cw-line" aria-label={'Edit band '+(i+1)} aria-pressed={first<=i&&last>=i}
        onClick={e=>select(e.shiftKey?[Math.min(first,i),Math.max(first,i)]:[i,i])}>
        <strong>{i+1}</strong><i title={b.mc} style={{background:b.mc}}/><i title={b.cc} style={{background:b.cc}}/>
        <span title={b.length?'Custom length':undefined}>{ranges[i].start+1}–{ranges[i].end}{b.length?' *':''}</span>
      </button>)}
    </div>
    <div className="cw-between cw-move">
      {([-1,1] as const).map(step=>{
        const label=step<0?'Move up':'Move down';
        return <button key={step} aria-label={label} title={label} disabled={step<0?first===0:last===count-1}
          onClick={()=>move(first+step)}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10 17V3M4 9L10 3L16 9" transform={step===1?'rotate(180 10 10)':undefined}/>
          </svg>
        </button>;
      })}
      <label>Move to<select aria-label="Move to" value={first} disabled={lastStart===0}
        onChange={e=>move(Number(e.target.value))}>
        {Array.from({length:lastStart+1},(_,i)=><option key={i} value={i}>
          {first===last?i+1:(i+1)+'–'+(i+1+last-first)}
        </option>)}
      </select></label>
      <button disabled={count>=maxCount} onClick={()=>resize(count+1)}>+ Band</button>
    </div>
  </>;
}
