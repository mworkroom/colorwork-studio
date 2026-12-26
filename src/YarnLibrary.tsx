import { useState } from 'react';
import { Dialog } from './MotifImport';
import { endOfRun, isHex, lengthPer100g, resolveMixes, samePick, slotNames, snapshot, type Choice, type Picked, type Slot, type Yarn } from './yarn';
import type { Way } from './colorways';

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
function YarnForm({initial,color,done,cancel}:{initial?:Yarn;color?:string;done:(item:Yarn)=>void;cancel:()=>void}) {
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
    <strong>{initial?'Edit yarn':'New yarn'}</strong>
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

type PickProps = {
  way:Way; index:number; suffix:string; slot:Slot; value:Choice; inherited:boolean;
  apply:(choice:Choice|undefined,only:boolean,keepColors:boolean)=>void;
};
export function YarnLibrary({library,close,pick}:{library:Library;close:()=>void;pick?:PickProps}) {
  const [query,setQuery]=useState('');
  const [archived,setArchived]=useState(false);
  const [editing,setEditing]=useState<Yarn|'new'>();
  const [only,setOnly]=useState(false);
  const [keepColors,setKeepColors]=useState(false);
  const [selected,setSelected]=useState<Choice|undefined>(pick?.value);
  const [strands,setStrands]=useState(typeof pick?.value==='object'?String(pick.value.strands??''):'');
  const filtered=library.items.filter(y=>!!y.archived===archived &&
    (y.name+' '+y.hex).toLowerCase().includes(query.trim().toLowerCase()));
  const count=Number(strands);
  const invalid=!!strands && !(Number.isSafeInteger(count)&&count>0);
  const end=pick && !pick.suffix ? endOfRun(pick.way,pick.index,pick.slot) : pick?.index;
  const length=typeof selected==='object' && !invalid ? lengthPer100g({...selected,strands:count}) : undefined;
  const role=pick?.slot.startsWith('mc')?'mc':'cc';
  const effective=selected??(pick&&resolveMixes(pick.way)[pick.index-1]?.[pick.slot]);
  const changesColor=pick && !pick.suffix && pick.slot.endsWith('Base') && typeof effective==='object' &&
    (typeof pick.value!=='object'||pick.value.id!==effective.id||pick.value.hex!==effective.hex);
  const choose=(y:Picked)=>{setSelected(snapshot(y));};
  return <Dialog title={pick?'Band '+(pick.index+1)+pick.suffix+' · '+slotNames[pick.slot]:'Yarn Library'} close={close}>
    {editing?<YarnForm initial={editing==='new'?undefined:editing} color={pick?.way.bands[pick.index][role]}
      cancel={()=>setEditing(undefined)} done={item=>{
        library.save(item);setEditing(undefined);setQuery('');setArchived(false);
        if(pick)choose(item);
      }}/>:<div className="y-library">
      <div className="cw-between">
        <input type="search" placeholder="Search name or HEX" aria-label="Search yarns" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button disabled={library.loading} onClick={()=>setEditing('new')}>+ Yarn</button>
      </div>
      {!pick&&<div className="cw-between">
        <strong>{filtered.length} {archived?'archived':'saved'} {filtered.length===1?'yarn':'yarns'}</strong>
        <button onClick={()=>setArchived(!archived)}>{archived?'Show active':'Archived'}</button>
      </div>}
      {library.status&&<small role={library.failed?'alert':'status'}>{library.failed?'Could not save the library in this browser.':library.status}</small>}
      <div className="y-results">
        {!filtered.length&&<p>{library.loading?'Loading…':query?'No matching yarns.':archived?'No archived yarns.':'Add a yarn to use it across projects.'}</p>}
        {filtered.map(y=><div key={y.id} className="y-result">
          {pick?<button aria-pressed={typeof selected==='object'&&samePick(snapshot(selected),snapshot(y))} onClick={()=>choose(y)}><YarnName y={y}/></button>:
            <><YarnName y={y}/><div className="cw-between">
              {!archived&&<button onClick={()=>setEditing(y)}>Edit</button>}
              <button onClick={()=>library.save({...y,archived:!archived})}>{archived?'Restore':'Archive'}</button>
            </div></>}
        </div>)}
      </div>
      {pick&&<>
        {pick.inherited&&<small>Currently follows the band above. Apply a yarn to start a new entry here.</small>}
        <div className="segmented y-states">
          {pick.index>0&&!pick.suffix&&<button className={selected===undefined?'active':''} onClick={()=>setSelected(undefined)}>Follow above</button>}
          <button className={selected==='unused'?'active':''} onClick={()=>setSelected('unused')}>Unused —</button>
          <button className={selected==='unset'?'active':''} onClick={()=>setSelected('unset')}>Undecided</button>
        </div>
        {typeof selected==='object'&&<>
          <YarnName y={selected}/>
          <div className="cw-fields"><label>Strands<input type="number" placeholder="Optional" min="1" step="1" value={strands}
            onChange={e=>setStrands(e.target.value)}/></label>
            <span className="y-length">{invalid?'Enter a whole number above 0.':length?Number(length.toFixed(2))+' m/100g':''}</span>
          </div>
        </>}
        {end!==undefined && end>pick.index && <label className="y-scope">Apply to
          <select aria-label="Apply to" value={only?'one':'run'} onChange={e=>setOnly(e.target.value==='one')}>
            <option value="run">Bands {pick.index+1}–{end+1} · until next change</option>
            <option value="one">Band {pick.index+1} only</option>
          </select>
        </label>}
        {changesColor&&<label className="y-preserve">
          <input type="checkbox" checked={keepColors} onChange={e=>setKeepColors(e.target.checked)}/>
          Keep existing {role.toUpperCase()} preview colors
        </label>}
        <footer><button className="secondary-button" onClick={close}>Cancel</button>
          <button className="primary-button" disabled={typeof selected==='object'&&invalid} onClick={()=>{
            pick.apply(typeof selected==='object'?snapshot(selected,count):selected,only,!!changesColor&&keepColors);close();
          }}>Apply</button></footer>
      </>}
    </div>}
  </Dialog>;
}
