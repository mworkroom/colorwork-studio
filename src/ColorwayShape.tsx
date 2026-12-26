import { useRef, useState } from 'react';
import { ColorField, NumberField } from './ColorwayBands';
import { height, spans, type Way } from './colorways';
import { garmentSize, initialGarment, ranges, type Garment } from './garment';

const dimensions={depth:'Neck depth',shoulders:'Shoulder width',armhole:'Armhole depth',edging:'Rib width'};

export function ColorwayShape({way,draft,rowsPer10,change,preview}:{
  way:Way; draft:Way; rowsPer10:number; change:(w:Way)=>void; preview:(g?:Garment)=>void;
}) {
  const [selected,setInk]=useState<'neck'|'arms'|'cuffs'|'hem'>('neck');
  const dragging=useRef(false);
  const g=draft.garment;
  const shape=g?.shape??'rectangle';
  const vest=shape==='vest';
  const ink=selected==='arms'||selected==='cuffs'?(vest?'arms':'cuffs'):selected;
  const total=height(way);
  const {sleeve,body,minSleeve}=garmentSize(draft,total);
  const lastBand=spans(way).findIndex(b=>b.end>=sleeve);
  const cm=(rows:number)=>(rows*10/rowsPer10).toFixed(1)+' cm';
  const colors=[...new Set(way.bands.flatMap(b=>[b.mc,b.cc]))];
  function patch(values:Partial<Garment>) {
    if(g) change({...way,garment:{...g,...values}});
  }
  const parts:[typeof ink,string][]=[['neck','Neck'],vest?['arms','Armholes']:['cuffs','Cuffs'],['hem','Hem']];
  return <div className="cw-settings cw-shape">
    <div className="segmented">{(['rectangle','vest','sweater'] as const).map((key,i)=>
      <button key={key} aria-pressed={shape===key} className={shape===key?'active':''}
        onClick={()=>{
          if(key===shape)return;
          setInk('neck');
          change({...way,garment:g?{...g,shape:key}:initialGarment(way,key)});
        }}>{['Rectangle','Vest','Sweater'][i]}</button>)}</div>
    {!g||shape==='rectangle'?<small>Choose a silhouette to preview the neckline, armholes and ribbing. Rectangle shows every stitch and keeps your settings.</small>:<>
      <div className="cw-between"><strong>Neckline</strong>
        <div className="segmented">{(['round','v'] as const).map(key=>
          <button key={key} aria-pressed={g.neckline===key} className={g.neckline===key?'active':''}
            onClick={()=>{if(g.neckline!==key)patch({neckline:key});}}>{key==='v'?'V-neck':'Round'}</button>)}</div>
      </div>
      <div className="cw-ranges">
        {(Object.keys(dimensions) as (keyof typeof dimensions)[]).map(key=>
          <label key={key}>{dimensions[key]}
            <input aria-label={dimensions[key]} type="range" min={ranges[key][0]} max={ranges[key][1]} value={g[key]}
              onPointerDown={e=>{dragging.current=true;e.currentTarget.setPointerCapture(e.pointerId);}}
              onChange={e=>{
                const edit={[key]:e.currentTarget.valueAsNumber};
                if(dragging.current)preview({...g,...edit});
                else patch(edit);
              }}
              onLostPointerCapture={()=>{
                dragging.current=false;
                preview();
                if(way.garment!==g)change({...way,garment:g});
              }}/>
            <span>{g[key]}%</span>
          </label>)}
      </div>
      <strong>Ribbing</strong>
      <div className="cw-fields">
        {parts.slice(0,2).map(([key,title])=><ColorField key={key} role={title} value={g[key]}
          apply={hex=>{setInk(key);patch({[key]:hex});}}/>)}
      </div>
      <div className="cw-fields">
        <ColorField role="Hem" value={g.hem} apply={hem=>{setInk('hem');patch({hem});}}/>
        <NumberField label="Hem rows" min={0} value={g.hemRows} onChange={hemRows=>patch({hemRows})}/>
      </div>
      <div className="cw-palette">
        <select aria-label="Apply rib color to" value={ink} onChange={e=>setInk(e.target.value as typeof ink)}>
          {parts.map(([key,title])=><option key={key} value={key}>{title}</option>)}
        </select>
        <div>{colors.map(hex=><button key={hex} style={{background:hex}} title={hex}
          aria-label={'Apply '+hex+' to '+ink} onClick={()=>patch({[ink]:hex})}/>)}</div>
      </div>
      {!vest&&<div className="cw-edit">
        <div className="cw-between"><strong>Sleeves</strong>
          <button disabled={g.sleeveRows===undefined} onClick={()=>patch({sleeveRows:undefined})}>Auto length</button>
        </div>
        <div className="cw-fields">
          <NumberField label="Sleeve rows" value={sleeve} min={minSleeve} onChange={sleeveRows=>patch({sleeveRows})}/>
          <NumberField label="Cuff rows" min={0} value={g.cuffRows} onChange={cuffRows=>patch({cuffRows})}/>
        </div>
        <small>From shoulder · {cm(sleeve+g.cuffRows)} with cuffs<br/>
          {lastBand<0?'All bands + '+(sleeve-total)+' rows in the last yarn mix.':
            'Body yarns through band '+(lastBand+1)+'.'} Minimum {minSleeve} rows.
          {g.sleeveRows!==undefined&&g.sleeveRows<minSleeve&&<> Raised to clear the armhole.</>}</small>
      </div>}
      <small>Body with hem · {cm(body)}<br/>Preview only. Shaping keeps all body stitches and yarn records.</small>
    </>}
  </div>;
}
