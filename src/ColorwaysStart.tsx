import { useEffect, useMemo, useState } from 'react';
import { chartColors, motifColors, newColorways, type Colorways } from './colorways';
import type { Motif } from './motif';
import type { Project } from './model';
import { listProjects } from './storage';
import { MotifPixels } from './MotifCanvas';

export const baseColors = {mc:'#173555',cc:'#FFEBCF'};

function sample() {
  const pattern = ['001000','010100','100010','010100','001000','000000',
    '000001','100010','010100','100010','000001','000000'];
  const project = newColorways('Diamond sampler',pattern,baseColors,{stitches:22,rows:28});
  const make = (name:string,grounds:string[],accents:string[]) => ({
    name,width:96,interval:6,bands:Array.from({length:18},(_,i)=>({
      mc:grounds[Math.floor(i/6)],cc:accents[i%accents.length],
    })),
  });
  project.ways = [
    make('Indigo',['#133251','#28577E','#9FBCC8'],['#F8EAD7','#7ABFD0','#E1A777','#D8E5DD','#587EA8']),
    make('Rose',['#82234A','#C04272','#EEA5BC'],['#FFD7DD','#8BD1DD','#FCEBCE','#442449','#F48FB7']),
  ];
  return project;
}

export function ColorwaysStart({motifs,create,back}:{motifs:Motif[];back:()=>void;create:(p:Colorways)=>void}) {
  const [source,setSource] = useState('Blank');
  const [choice,setChoice] = useState(0);
  const [projects,setProjects] = useState<Project[]>([]);
  const [error,setError] = useState('');
  const [contrast,setContrast] = useState<string[] | null>(null);
  useEffect(()=>{
    if (source !== 'Recolor') return;
    let live = true;
    listProjects().then(list=>{if(live) setProjects(list);}).catch(()=>{if(live) setError('Could not open Recolor projects.');});
    return ()=>{live=false;};
  },[source]);
  const charts = useMemo(()=>projects.flatMap(p=>p.charts.map(chart=>({
    name:p.name+' · '+chart.name+(chart.repeat?' · repeat':' · whole chart'),chart,palette:p.palette
  }))),[projects]);
  const choices = source === 'Motifs' ? motifs : charts;
  const item = source === 'Blank' ? undefined : choices[choice];
  const pixels = useMemo(()=>!item ? [] : 'chart' in item ? chartColors(item.chart,item.palette) : motifColors(item),[item]);
  const colors = useMemo(()=>{
    const counts = new Map<string,number>();
    for (const row of pixels) for (const c of row) counts.set(c,(counts.get(c) ?? 0)+1);
    return [...counts.keys()].filter(Boolean).sort((a,b)=>counts.get(b)!-counts.get(a)!);
  },[pixels]);
  const empty = pixels.some(r=>r.includes(''));
  const cc = useMemo(()=>contrast ?? (empty || colors.length === 1 ? colors : colors.slice(1)),[contrast,empty,colors]);
  const mcHex = colors.find(c=>!cc.includes(c)) ?? (cc[0] === baseColors.mc ? baseColors.cc : baseColors.mc);
  const ccHex = cc[0] ?? baseColors.cc;
  const pattern = useMemo(()=>pixels.map(row=>row.map(c=>cc.includes(c)?'1':'0').join('')),[pixels,cc]);
  return <form className="cw-start" onSubmit={e=>{
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const name = String(form.get('name')).trim() || item?.name || 'Untitled project';
    const repeat = item ? pattern : Array(Number(form.get('rows'))).fill('0'.repeat(Number(form.get('width'))));
    create(newColorways(name,repeat,item?{mc:mcHex,cc:ccHex}:baseColors,item && 'gauge' in item ? item.gauge : undefined));
  }}>
    <label>Project name<input name="name" placeholder={item?.name || 'Untitled project'}/></label>
    <div className="segmented">{['Blank','Motifs','Recolor'].map(key=>
      <button type="button" key={key} className={source===key?'active':''} onClick={()=>{
        setChoice(0);setSource(key);setContrast(null);
      }}>{key}</button>)}</div>
    {source === 'Blank' ? <div className="cw-fields">
      <label>Repeat stitches<input required name="width" type="number" min="1" max="512" defaultValue="6"/></label>
      <label>Repeat rows<input required name="rows" type="number" min="1" max="512" defaultValue="12"/></label>
    </div> : <>
      <label>Saved {source === 'Motifs'?'motif':'chart'}<select value={choice}
        onChange={e=>{setChoice(Number(e.target.value));setContrast(null);}}>
        {choices.map((m,i)=><option key={i} value={i}>{m.name}</option>)}</select></label>
      {!item ? <p>{error || 'No saved items found.'}</p> : !pattern.length ? <p role="alert">Check the repeat boundary in Recolor.</p> : <>
        <div className="cw-source"><MotifPixels grid={{rows:pattern,width:pattern[0].length,height:pattern.length,palette:[mcHex,ccHex]}}/>
          <div><strong>{pattern[0].length} sts × {pattern.length} rows</strong>
            <p>Choose the contrast colors (CC). All other cells use MC, including empty cells.</p>
          </div>
        </div>
        <div className="cw-map">{colors.map(c=><button key={c} type="button" aria-pressed={cc.includes(c)}
          onClick={()=>setContrast(cc.includes(c)?cc.filter(k=>k!==c):[...cc,c])}>
          <i style={{background:c}}/>{c} · {cc.includes(c)?'CC':'MC'}</button>)}</div>
      </>}
    </>}
    <div className="cw-fields">
      <button type="button" className="secondary-button" onClick={back}>Back</button>
      <button className="primary-button" disabled={source!=='Blank'&&!pattern.length}>Create project</button>
    </div>
    <button className="secondary-button" type="button" onClick={()=>create(sample())}>Try a two-colorway sample</button>
  </form>;
}
