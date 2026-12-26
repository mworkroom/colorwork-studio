import { useRef, useState } from 'react';
import { NumberField } from './ColorwayBands';
import { ColorButton, YarnLibrary, type Library } from './YarnLibrary';
import type { Picked } from './yarn';
import { height, spans, type Way } from './colorways';
import { type garmentSize, initialGarment, limit, ranges, trimNames, withTrim, type Trim, type Garment } from './garment';

const dimensions={depth:'Neck depth',shoulders:'Shoulder width',armhole:'Armhole depth',edging:'Rib width'};

export function ColorwayShape({way,draft,size,rowsPer10,change,preview,library}:{
  library:Library;
  way:Way; draft:Way; size:ReturnType<typeof garmentSize>; rowsPer10:number; change:(w:Way)=>void; preview:(g?:Garment)=>void;
}) {
  const [trim,setTrim]=useState<Trim>();
  const dragging=useRef(false);
  const g=draft.garment;
  const shape=g?.shape??'rectangle';
  const vest=shape==='vest';
  const total=height(way);
  const {sleeve,body,minSleeve,top}=size;
  const arm=sleeve+(g?.cuffRows??0);
  const maxSleeve=Math.min(limit,Math.max(Math.ceil(body*1.5),way.garment?.sleeveRows??0));
  const lastBand=spans(way).findIndex(b=>b.end>=sleeve);
  const cm=(rows:number)=>(rows*10/rowsPer10).toFixed(1)+' cm';
  function patch(values:Partial<Garment>) {
    if(g) change({...way,garment:{...g,...values}});
  }
  function slider(key:keyof typeof dimensions|'sleeveRows',title:string,value:number,min:number,max:number,percent:number) {
    if(!g)return null;
    return <label key={key}>{title}
      <input aria-label={title} type="range" min={min} max={max} value={value}
        aria-valuetext={key==='sleeveRows'?value+' rows, '+percent+'% of body':percent+'%'}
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
      <span>{percent}%</span>
    </label>;
  }
  function part(key:Trim) {
    return g&&<ColorButton label={trimNames[key]} color={g[key]} value={g.yarns?.[key]} open={()=>setTrim(key)}/>;
  }
  return <div className="cw-settings cw-shape">
    <div className="segmented">{(['rectangle','vest','sweater'] as const).map((key,i)=>
      <button key={key} aria-pressed={shape===key} className={shape===key?'active':''}
        onClick={()=>{
          if(key===shape)return;
          change({...way,garment:g?{...g,shape:key}:initialGarment(way,key)});
        }}>{['Rectangle','Vest','Sweater'][i]}</button>)}</div>
    {!g||shape==='rectangle'?<small>Choose a silhouette to preview the neckline, armholes and ribbing. Rectangle shows every stitch and keeps your settings.</small>:<>
      <div className="cw-between"><strong>Neckline</strong>
        <div className="segmented">{(['round','v'] as const).map(key=>
          <button key={key} aria-pressed={g.neckline===key} className={g.neckline===key?'active':''}
            onClick={()=>{if(g.neckline!==key)patch({neckline:key});}}>{key==='v'?'V-neck':'Round'}</button>)}</div>
      </div>
      <div className="cw-ranges">
        {slider('depth',dimensions.depth,g.depth,...ranges.depth,g.depth)}
        <label className="cw-neck-pin">
          <input type="checkbox" checked={!!g.firstBandOnly} onChange={e=>patch({firstBandOnly:e.target.checked})}/>
          Neckline in band 1 only
        </label>
        {!!top&&<small>{top} plain MC rows above band 1 · preview only</small>}
        {(['shoulders','armhole','edging'] as const).map(key=>
          slider(key,dimensions[key],g[key],ranges[key][0],ranges[key][1],g[key]))}
        {!vest&&slider('sleeveRows','Arm length',sleeve,minSleeve,maxSleeve,Math.round((arm+top)*100/(body+top)))}
      </div>
      <strong>Ribbing</strong>
      <div className="cw-fields">
        {part('neck')}{part(vest?'arms':'cuffs')}
      </div>
      <div className="cw-fields">
        {part('hem')}
        <NumberField label="Hem rows" min={0} value={g.hemRows} onChange={hemRows=>patch({hemRows})}/>
      </div>
      {trim&&<YarnLibrary library={library} close={()=>setTrim(undefined)} pick={{
        trim:trimNames[trim],color:g[trim],value:g.yarns?.[trim],
        apply:(hex:string,yarn?:Picked)=>patch(withTrim(g,trim,hex,yarn))
      }}/>}
      {!vest&&<div className="cw-edit">
        <div className="cw-between"><strong>Sleeves</strong>
          <button disabled={g.sleeveRows===undefined} onClick={()=>patch({sleeveRows:undefined})}>Auto length</button>
        </div>
        <div className="cw-fields">
          <NumberField label="Sleeve rows" value={sleeve} min={minSleeve} onChange={sleeveRows=>patch({sleeveRows})}/>
          <NumberField label="Cuff rows" min={0} value={g.cuffRows} onChange={cuffRows=>patch({cuffRows})}/>
        </div>
        <small>From shoulder · {cm(arm+top)} with cuffs<br/>
          {lastBand<0?'All bands + '+(sleeve-total)+' rows in the last yarn mix.':
            'Body yarns through band '+(lastBand+1)+'.'} Minimum {minSleeve} rows.
          {g.sleeveRows!==undefined&&g.sleeveRows<minSleeve&&<> Raised to clear the armhole.</>}</small>
      </div>}
      <small>Body with hem · {cm(body+top)}<br/>Preview only. Shaping keeps all body stitches and yarn records.</small>
    </>}
  </div>;
}
