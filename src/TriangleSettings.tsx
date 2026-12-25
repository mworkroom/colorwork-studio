import { useState } from 'react';
import { Artwork } from './ScarfBoard';
import { layerHeight, type Design } from './scarf';
import { repeatHeight } from './placementRepeat';
import { shapeDesign, triangleSize, type Shaping, type Triangle } from './triangle';
import './triangle.css';

export function previewShape(base: Design, t: Triangle) {
  try {
    const design = shapeDesign(base,t,base.gauge);
    return { design, size: triangleSize(t,base.gauge) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

export function StartControl({design,apply}: {design:Design; apply:(d:Design)=>void}) {
  const t = design.triangle!;
  const unit = design.doubleKnit ? 'pairs' : 'sts';
  const size=triangleSize(t,design.gauge);
  const mismatch=t.increase.every%2===0 && (t.decrease ?? t.increase).every%2===0
    && size.lastIncrease%2!==size.firstDecrease%2;
  const aligned=mismatch ? previewShape(design,t.decrease
    ? {...t,decrease:{...t.decrease,first:t.decrease.first+1}}
    : {...t,alignTurn:true}) : undefined;
  const lock = t.size === 'width' ? 'Width · '+t.target+' '+unit
    : t.size === 'length' ? 'Length · '+Number(t.target.toFixed(2))+' cm' : 'Repeats · '+t.target+' × '+t.unit+' + '+t.remainder;
  function step(delta:number) {
    const start = t.start+delta;
    const rule = {...t,start,end:t.decrease ? t.end : start};
    let allowed = false;
    try {
      const size = triangleSize(rule,design.gauge);
      allowed = Math.abs(size.difference)<.00001 || (t.size==='length' && size.height===design.height);
    } catch { /* An unreachable target needs an explicit choice in settings. */ }
    return <button disabled={!allowed} aria-label={delta<0?'Decrease start':'Increase start'}
      title={allowed?'Keep the size target':'Review the nearest fit in shape settings'}
      onClick={()=>apply(shapeDesign(design,rule,design.gauge))}>{delta<0?'−':'+'}</button>;
  }
  return <div className="tri-start">
    <span>{lock}</span>
    <div className="sc-group">{step(-1)}<strong>Start {t.start} {unit}</strong>{step(1)}</div>
    {!!size.plainAtTurn && <div className="tri-peak">
      Row {size.turn} plain<br/>First decrease {size.firstDecrease}
    </div>}
    {mismatch && <div className="tri-align">
      <span>Decreases start on the opposite side at row {size.firstDecrease}.</span>
      {aligned?.design && aligned.size && aligned.size.turn-aligned.size.plainAtTurn===size.turn
        && aligned.size.firstDecrease===size.firstDecrease+1 ? <button type="button" className="secondary-button"
        onClick={()=>apply(aligned.design!)}>First decrease on row {aligned.size.firstDecrease} · {aligned.size.height} rows</button>
        : <span>Review shape settings.</span>}
    </div>}
  </div>;
}

function NumberField({label, value, set, min=1, max=4096, cm=false, locked=false}: {
  label:string; value:number; set:(n:number)=>void; min?:number; max?:number; cm?:boolean; locked?:boolean;
}) {
  return <label>{label}<input type="number" required min={min} max={max} step={cm ? 'any' : 1}
    disabled={locked} value={value || (min === 0 ? 0 : '')} onChange={e=>set(+e.target.value)} /></label>;
}

function Rule({rule, label, set}: {rule:Shaping; label:string; set:(s:Shaping)=>void}) {
  return <div className="tri-three">
    <NumberField label={'First ' + label} value={rule.first} set={first=>set({...rule,first})} />
    <NumberField label="Every (rows)" value={rule.every} set={every=>set({...rule,every})} />
    <NumberField label="Change by" value={rule.amount} max={256} set={amount=>set({...rule,amount})} />
  </div>;
}

type Props = {
  t: Triangle; base: Design; change: (t:Triangle)=>void; result: ReturnType<typeof previewShape>;
};

export function ShapeFields({ t, base, result, change }: Props) {
  const {size} = result;
  const [tab, setTab] = useState<'shape'|'bands'>('shape');
  const unit = base.doubleKnit ? 'pairs' : 'sts';
  const patch = (fields:Partial<Triangle>)=>change({...t,...fields});
  const chosen = t.bands.find(b=>b.id===t.reference)!;
  const setUnit = (n:number)=>patch({unit:n, remainder: n>0 ? t.remainder % n : t.remainder});
  const section = <label>Flexible section<select value={t.reference} onChange={e=>{
    const reference = e.target.value;
    const rows = size?.bands.find(b=>b.id===t.reference)?.rows;
    patch({reference,bands:t.bands.map(b=>b.id===t.reference && rows ? {...b,rows} : b)});
  }}>{t.bands.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>;

  return <section className="tri-fields">
    <div className="sc-group">
      <button type="button" aria-pressed={tab==='shape'} onClick={()=>setTab('shape')}>Shape &amp; size</button>
      <button type="button" aria-pressed={tab==='bands'} onClick={()=>setTab('bands')}>Sections ({t.bands.length})</button>
    </div>
    {tab === 'shape' ? <>
      <div className="motif-pair">
        <label>Size by<select value={t.size} onChange={e=>{
          const mode = e.target.value as Triangle['size'];
          const target = mode==='length' ? +(size?.length ?? 20).toFixed(5) : mode==='width' ? size?.width ?? 28 : size?.rising ? size.repeats : 1;
          patch({ size:mode,target, remainder:mode==='repeats' && size ? size.partial : 0 });
        }}>
          <option value="width">Maximum width</option><option value="length">Finished length</option><option value="repeats">Repeat count</option>
        </select></label>
        <NumberField label={t.size==='width'?'Maximum ('+unit+')':t.size==='length'?'Length (cm)':'Full repeats'}
          value={t.target} min={t.size==='length' ? .01 : t.size==='width' ? 1 : 0} max={t.size==='length'?40960:t.size==='width'?256:4096}
          cm={t.size==='length'} set={target=>patch({target})} />
      </div>
      {t.size==='repeats' && <>
        {section}
        <div className="motif-pair">
          <NumberField label="Rows per repeat" value={t.unit} set={setUnit} />
          <NumberField label="Extra rows" min={0} max={Math.max(0,t.unit-1)} value={t.remainder} set={remainder=>patch({remainder})} />
        </div>
        {base.layers.length>0 && <label>Copy row spacing from<select value="" onChange={e=>setUnit(+e.target.value)}>
          <option value="" disabled>Choose a motif or group</option>
          {base.layers.filter(l=>!l.bandId || l.bandId===t.reference).map(l=>{
            const rows = l.repeat ? repeatHeight(l.repeat,l.width,layerHeight(l))+l.repeat.gapY : layerHeight(l);
            return <option key={l.id} value={rows} disabled={rows>4096}>{l.source.name}{l.repeat?.group?' group':''} · {rows} rows</option>;
          })}
        </select></label>}
        <p>Count repeats from the first row of {chosen.name}. An extra plain row at the turn is counted separately.</p>
      </>}
      <label>Fixed edge<select value={t.fixed} onChange={e=>patch({fixed:e.target.value as Triangle['fixed']})}>
        <option value="right">Right</option><option value="left">Left</option>
      </select></label>
      <div className="motif-pair">
        <NumberField label={'Start ('+unit+')'} value={t.start} max={256} set={start=>patch({start,end:t.decrease?t.end:start})} />
        <NumberField label={'End ('+unit+')'} value={t.end} max={256} locked={!t.decrease} set={end=>patch({end})} />
      </div>
      <Rule rule={t.increase} label="increase" set={increase=>patch({increase})} />
      <label className="motif-check"><input type="checkbox" checked={!t.decrease}
        onChange={e=>patch(e.target.checked?{decrease:undefined,end:t.start,alignTurn:true}:{decrease:{...t.increase}})} />Match decreases to increases</label>
      {!t.decrease && t.increase.every>0 && t.increase.every%2===0 && <>
        <label className="motif-check"><input type="checkbox" checked={!!t.alignTurn}
          onChange={e=>patch({alignTurn:e.target.checked})} />Keep shaping on the same side</label>
        <p>Finish the row pair at the peak. Add one plain row only if needed.</p>
      </>}
      {t.decrease && <>
        <Rule rule={t.decrease} label="decrease" set={decrease=>patch({decrease})} />
        <p>Count the first decrease from the start of the return. 1 means the row immediately after the turn.</p>
      </>}
      <div className="motif-pair">
        <NumberField label={'Border ('+unit+' / edge)'} min={0} max={128} value={t.border} set={border=>patch({border})} />
        <NumberField label="I-cord (sts / edge)" min={0} max={256} value={t.cord} set={cord=>patch({cord})} />
      </div>
      <p>Borders are included in the width. I-cord stitches are extra and excluded from chart measurements.</p>
    </> : <>
      {section}
      <p>Sections run from the cast-on up. The flexible section fills all remaining rows. Assign a layer or group in Layers.</p>
      {t.bands.map((b,i)=>{
        const used = base.layers.some(l=>l.bandId===b.id);
        const band = size?.bands[i];
        return <div key={b.id} className="tri-band">
          <div className="motif-pair">
            <label>Section {i+1}<input value={b.name} required onChange={e=>patch({bands:t.bands.map(v=>v===b?{...v,name:e.target.value}:v)})} /></label>
            <NumberField label={'Rows in section '+(i+1)} locked={b===chosen} value={b===chosen ? band?.rows ?? 0 : b.rows}
              set={rows=>patch({bands:t.bands.map(v=>v===b?{...v,rows}:v)})} />
          </div>
          <div className="motif-heading"><span>{band && 'Rows '+band.first+'–'+band.last}{b===chosen && ' · Flexible'}</span>
            {b!==chosen && (used ? <span>In use</span> : <button className="motif-link" type="button"
              onClick={()=>patch({bands:t.bands.filter(v=>v!==b)})}>Remove</button>)}
          </div>
        </div>;
      })}
      <div className="sc-group">{[true,false].map(first=><button type="button" key={String(first)} onClick={()=>{
        const b = {id:crypto.randomUUID(),name:first?'Start':'End',rows:4};
        patch({bands:first?[b,...t.bands]:[...t.bands,b]});
      }}>{first?'+ At start':'+ At end'}</button>)}</div>
    </>}
  </section>;
}

export function ShapeSummary({ t, base, result }: Omit<Props,'change'>) {
  const {size,design,error} = result;
  if (!size || !design) return <p className="error-text" role="alert">{error}</p>;
  const {width,height,length,peakCm,turn,difference} = size;
  const units = base.doubleKnit ? 'pairs' : 'sts';
  return <div className="tri-summary">
    <div className="tri-thumb"><div style={{aspectRatio:String(peakCm/length),width:'min(100%, '+158*peakCm/length+'px)'}}>
      <Artwork design={design} mask="hide" />
    </div></div>
    <div aria-live="polite">
      <strong>{width} {units} × {height} rows</strong>
      <p>{peakCm.toFixed(1)} × {length.toFixed(1)} cm · {t.fixed} edge fixed</p>
      <p>Turn after {turn} · Return {turn+1}<br/>
        Last increase {size.lastIncrease} ({size.lastIncrease%2?'RS':'WS'})<br/>
        First decrease {size.firstDecrease} ({size.firstDecrease%2?'RS':'WS'})</p>
      {!!size.plainAtTurn && <p>+1 plain row at the peak · Row {turn}</p>}
      {t.size==='repeats' && <p>{size.repeats} full + {size.partial} extra rows before turn</p>}
      {Math.abs(difference)>.00001 && <p className="tri-nearest">Nearest fit ({difference>0?'+':''}{+difference.toFixed(4)} {t.size==='width'?units:t.size==='length'?'cm':'rows'})</p>}
      {base.triangle && <p>Previous · {base.width} × {base.height}</p>}
    </div>
  </div>;
}
