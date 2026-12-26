import { useMemo, useState } from 'react';
import { Dialog } from './MotifImport';
import { assignRange, isHex, lengthPer100g, resolveMixes, samePick, slotNames, snapshot, yarnRange, type Choice, type Picked, type Slot, type Yarn, type YarnScope } from './yarn';
import { editRange, type Way } from './colorways';

export type Library = {items:Yarn[]; save:(item:Yarn)=>void; loading:boolean; status:string; failed:boolean};

export function yarnInfo(y:Picked) {
  const length=lengthPer100g(y);
  return [y.strands && y.strands+(y.strands===1?' strand':' strands'),length && Number(length.toFixed(2))+' m/100g'].filter(Boolean).join(' · ');
}
function YarnName({y}:{y:Picked}) {
  return <span className="y-name"><i style={{background:y.hex}}/>
    <span><strong>{y.name}</strong><small>{y.hex}{y.meters?' · '+y.meters+' m/100g':''}</small></span>
  </span>;
}
export function YarnForm({initial,color,done,cancel}:{initial?:Yarn;color?:string;done:(item:Yarn)=>void;cancel:()=>void}) {
  const [hex,setHex]=useState(initial?.hex??color??'#18395B');
  const [name,setName]=useState(initial?.name??'');
  const value=(hex.startsWith('#')?hex:'#'+hex).toUpperCase();
  return <form className="y-form" onSubmit={e=>{
    e.preventDefault();
    const meters=Number(new FormData(e.currentTarget).get('meters'));
    if(!name.trim()||!isHex(value)||!Number.isFinite(meters)||meters<0)return;
    done({format:'colorwork-yarn',version:1,id:initial?.id??crypto.randomUUID(),updatedAt:Date.now(),
      name:name.trim(),hex:value,...(meters?{meters}:{})});
  }}>
    <label>Yarn name<input autoFocus required value={name} onChange={e=>setName(e.target.value)}/></label>
    <div className="cw-fields">
      <label>HEX<span className="y-color">
        <input type="color" aria-label="Yarn color" value={isHex(value)?value:'#000000'} onChange={e=>setHex(e.target.value.toUpperCase())}/>
        <input aria-label="Yarn HEX" value={hex} maxLength={7} placeholder="#RRGGBB" onChange={e=>setHex(e.target.value)}/>
      </span></label>
      <label>Base m / 100 g<input type="number" name="meters" min="0.000001" step="any" placeholder="Optional" defaultValue={initial?.meters}/></label>
    </div>
    <small>Enter the length of one original strand. Set the strand count in each project.</small>
    {initial&&<small>Existing projects keep their saved yarn details.</small>}
    <footer><button type="button" className="secondary-button" onClick={cancel}>Cancel</button>
      <button className="primary-button" disabled={!isHex(value)||!name.trim()}>Save yarn</button></footer>
  </form>;
}

export function ColorButton({label,color,value,open}:{label:string;color:string;value?:Choice;open:()=>void}) {
  const name=typeof value==='object'?value.name:color;
  return <button type="button" className="y-color-button" aria-label={label} title={name+' · '+color} onClick={open}>
    <i style={{background:color}}/><span><strong>{label}</strong><span>{name}</span></span>
  </button>;
}

type BandPick = {
  way:Way; index:number; last?:number; slot:Slot; change:(w:Way)=>void;
};
type PickProps = BandPick |
  {trim:string;color:string;value?:Picked;apply:(color:string,yarn?:Picked)=>void} |
  {alternative:string;color:string;value:Choice;apply:(value:Choice)=>void};

function bandLabel([start,end]:number[]) {
  return start===end?'Band '+(start+1):'Bands '+(start+1)+'–'+(end+1);
}

export function YarnLibrary({library,close,pick}:{library:Library;close:()=>void;pick:PickProps}) {
  const band='way' in pick?pick:undefined;
  const role=band?.slot.startsWith('mc')?'mc':'cc';
  const canColor='trim' in pick || band?.slot.endsWith('Base');
  const way=band?.way;
  const mixes=useMemo(()=>way?resolveMixes(way):[],[way]);
  const value='way' in pick?mixes[pick.index][pick.slot]:pick.value??'unset';
  const color='color' in pick?pick.color:pick.way.bands[pick.index][role];
  const title='trim' in pick?pick.trim+' · Ribbing':'alternative' in pick?pick.alternative:
    'Band '+(pick.index+1)+' · '+slotNames[pick.slot];
  const [query,setQuery]=useState('');
  const [editing,setEditing]=useState(false);
  const [scope,setScope]=useState<YarnScope>('one');
  const [from,setFrom]=useState(String((band?.index??0)+1));
  const [to,setTo]=useState(String((band?.last??band?.index??0)+1));
  const [keepColors,setKeepColors]=useState(false);
  const [custom,setCustom]=useState(false);
  const [hex,setHex]=useState(color);
  const customHex=(hex.startsWith('#')?hex:'#'+hex).toUpperCase();
  const [selected,setSelected]=useState<Choice|undefined>(value);
  const [chosen,setChosen]=useState(false);
  const [strands,setStrands]=useState(typeof value==='object'?String(value.strands??''):'');
  const filtered=library.items.filter(y=>!y.archived &&
    (y.name+' '+y.hex).toLowerCase().includes(query.trim().toLowerCase()));
  const count=Number(strands);
  const invalid=!!strands && !(Number.isSafeInteger(count)&&count>0);
  const range=(s:YarnScope)=>band?yarnRange(band.way,band.index,band.slot,s,Number(from)-1,Number(to)-1):[0,0];
  const [start,end]=range(scope);
  const badRange=band&&(!Number.isInteger(start)||!Number.isInteger(end)||start<0||start>end||end>=band.way.bands.length);
  const length=typeof selected==='object' && !invalid ? lengthPer100g({...selected,strands:count}) : undefined;
  const effective=selected??(band&&mixes[start-1]?.[band.slot]);
  const matchPreview=chosen && typeof selected==='object';
  const changesColor=band && canColor && typeof effective==='object' && !custom &&
    (matchPreview || start!==end || typeof value!=='object' || value.id!==effective.id || value.hex!==effective.hex);
  const choose=(choice:Choice|undefined)=>{setSelected(choice);setChosen(true);};
  const canApply=custom?isHex(customHex):typeof selected==='object'?!invalid:
    chosen && (selected!==undefined || start>0);
  function apply() {
    const choice=typeof selected==='object'?snapshot(selected,count):selected;
    if('trim' in pick) {
      if(custom)pick.apply(customHex);
      else if(typeof choice==='object')pick.apply(choice.hex,choice);
    } else if('alternative' in pick)pick.apply(choice??'unset');
    else if(custom)pick.change(editRange(pick.way,start,end,{[role]:customHex}));
    else pick.change(assignRange(pick.way,start,end,pick.slot,choice,!!changesColor&&keepColors,matchPreview));
    close();
  }
  return <Dialog title={editing?'New yarn':title} close={close}>
    {editing?<YarnForm color={color} cancel={()=>setEditing(false)} done={item=>{
      library.save(item);setEditing(false);setQuery('');choose(item);
    }}/>:<div className="y-library">
      {canColor&&<div className="segmented">
        <button className={!custom?'active':''} onClick={()=>setCustom(false)}>Yarn Library</button>
        <button className={custom?'active':''} onClick={()=>setCustom(true)}>Custom color</button>
      </div>}
      {custom?<div className="y-custom">
        <label>HEX<span className="y-color">
          <input type="color" aria-label="Preview color" value={isHex(customHex)?customHex:color} onChange={e=>setHex(e.target.value.toUpperCase())}/>
          <input aria-label="Custom HEX" placeholder="#RRGGBB" value={hex} maxLength={7} onChange={e=>setHex(e.target.value)}/>
        </span></label>
        <small>{band?'Only the preview color changes. Saved yarns stay linked.':'Use this color without a yarn for this trim.'}</small>
      </div>:<>
        <div className="cw-between">
          <input type="search" placeholder="Search name or HEX" aria-label="Search yarns" value={query} onChange={e=>setQuery(e.target.value)}/>
          <button disabled={library.loading} onClick={()=>setEditing(true)}>+ Yarn</button>
        </div>
        {library.status&&<small role={library.failed?'alert':'status'}>{library.failed?'Could not save the library in this browser.':library.status}</small>}
        <div className="y-results">
          {!filtered.length&&<p>{library.loading?'Loading…':query?'No matching yarns.':'Add a yarn to use it across projects.'}</p>}
          {filtered.map(y=><div key={y.id} className="y-result">
            <button aria-pressed={typeof selected==='object'&&samePick(snapshot(selected),snapshot(y))} onClick={()=>choose(y)}><YarnName y={y}/></button>
          </div>)}
        </div>
        {band&&band.index>0&&band.way.bands[band.index].yarn?.mix?.[band.slot]===undefined&&
          <small>Currently follows the band above.</small>}
        {!('trim' in pick)&&<div className="segmented y-states">
          {band&&band.index>0&&<button disabled={start===0} className={selected===undefined?'active':''} onClick={()=>choose(undefined)}>Follow above</button>}
          <button className={selected==='unused'?'active':''} onClick={()=>choose('unused')}>Unused —</button>
          <button className={selected==='unset'?'active':''} onClick={()=>choose('unset')}>Undecided</button>
        </div>}
        {typeof selected==='object'&&<>
          <YarnName y={selected}/>
          <div className="cw-fields"><label>Strands<input type="number" placeholder="Optional" min="1" step="1" value={strands}
            onChange={e=>setStrands(e.target.value)}/></label>
            <span className="y-length">{invalid?'Enter a whole number above 0.':length?Number(length.toFixed(2))+' m/100g':''}</span>
          </div>
        </>}
      </>}
      {band&&<>
        <label className="y-scope">Apply to
          <select aria-label="Apply to" value={scope} onChange={e=>setScope(e.target.value as YarnScope)}>
            <option value="one">This band only · {band.index+1}</option>
            <option value="color">Same color range · {bandLabel(range('color'))}</option>
            <option value="run">Until next yarn change · {bandLabel(range('run'))}</option>
            <option value="custom">Custom range</option>
            <option value="all">All bands · 1–{band.way.bands.length}</option>
          </select>
        </label>
        {scope==='custom'&&<div className="cw-fields">
          <label>From<input aria-label="From band" type="number" min={1} max={band.way.bands.length} value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label>To<input aria-label="To band" type="number" min={1} max={band.way.bands.length} value={to} onChange={e=>setTo(e.target.value)}/></label>
        </div>}
        {badRange?<p role="alert">Choose a range from 1 to {band.way.bands.length}.</p>:
          !custom&&selected===undefined&&start===0?<p role="alert">Band 1 has no preceding band. Choose a yarn or another range.</p>:
          !custom&&end>start&&band.way.bands.slice(start+1,end+1).some(b=>b.yarn?.mix?.[band.slot]!==undefined)&&
          <small>This replaces existing {slotNames[band.slot]} changes in {bandLabel([start,end])}.</small>}
        {changesColor&&<label className="y-preserve">
          <input type="checkbox" checked={keepColors} onChange={e=>setKeepColors(e.target.checked)}/>
          Keep existing {role.toUpperCase()} preview colors
        </label>}
      </>}
      <footer><button className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={badRange||!canApply} onClick={apply}>Apply</button></footer>
    </div>}
  </Dialog>;
}
