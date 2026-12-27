import { useEffect, useState } from 'react';
import { listProjects } from './storage';
import { blankYoke, newYoke, type Yoke, type YokeSource } from './yoke';

function sample(){
  const src=blankYoke(8,36);
  const designs=[
    ['000','111','101','010','000','000'],
    ['0000','0330','3113','1331','0330','0000'],
    ['00000','00100','01210','12121','01210','00000'],
    ['000000','111111','212121','121212','111111','000000'],
    ['0000000','0011100','0113110','1133311','0113110','0000000'],
    ['00000000','10101010','11111111','22112211','11111111','00000000']
  ].flat();
  src.chart.cells.forEach((row,y)=>{
    const line=designs[y], left=Math.floor((8-line.length)/2);
    row.forEach((cell,x)=>{
      const digit=line[x-left];
      cell.noStitch=digit===undefined;
      cell.groupId=src.palette[Number(digit)||0].id;
    });
    if(y%6===5&&y<35){
      if(line.length%2)row[left+line.length-1].symbol='K2tog';
      else row[left].symbol='SSK';
    }
  });
  return newYoke('Winter berries',src,36);
}

export function YokeStart({source,create,back}:{source?:YokeSource;create:(p:Yoke)=>void;back:()=>void}){
  const [saved,setSaved]=useState<(YokeSource&{name:string})[]>([]);
  const [index,setIndex]=useState(0);
  const [recolor,setRecolor]=useState(!!source);
  const [error,setError]=useState('');
  const item=source??(recolor?saved[index]:undefined);
  useEffect(()=>{
    if(source||!recolor)return;
    let active=true;
    listProjects().then(list=>{
      if(active)setSaved(list.flatMap(p=>p.charts.map(chart=>({chart,palette:p.palette,name:p.name+' · '+chart.name}))));
    }).catch(()=>{if(active)setError('Could not open saved charts.');});
    return ()=>{active=false;};
  },[source,recolor]);
  return <form className="cw-start" onSubmit={e=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const name=String(f.get('name')).trim()||item?.chart.name||'Untitled yoke';
    try {
      create(newYoke(name,item??blankYoke(Number(f.get('cols')),Number(f.get('rows'))),Number(f.get('repeats')),
        f.get('dir')==='top-down'?'top-down':'bottom-up',f.get('neck')==='bottom'));
    } catch(err){setError((err as Error).message);}
  }}>
    {!source&&<div className="segmented">{['Blank','Recolor'].map((name,i)=>
      <button type="button" key={name} className={recolor===!!i?'active':''} onClick={()=>{setRecolor(!!i);setError('');}}>{name}</button>)}</div>}
    {recolor&&!source&&<label>Saved Recolor chart<select value={index} onChange={e=>setIndex(+e.target.value)}>
      {!saved.length&&<option>No saved charts</option>}{saved.map((s,i)=><option key={i} value={i}>{s.name}</option>)}
    </select></label>}
    <label>Project name<input name="name" placeholder={item?.chart.name||'Untitled yoke'}/></label>
    {item&&<div>{item.chart.name} · {item.chart.cols} × {item.chart.rows} · {item.chart.repeat?'Repeat included':'Set repeat after opening'}</div>}
    {!recolor&&<div className="cw-fields">
      <label>Repeat stitches<input required type="number" name="cols" min={1} max={300} defaultValue={8}/></label>
      <label>Rounds<input required type="number" name="rows" min={1} max={300} defaultValue={36}/></label>
    </div>}
    <div className="cw-fields">
      <label>Chart direction<select name="dir"><option value="bottom-up">Bottom-up</option><option value="top-down">Top-down</option></select></label>
      {recolor&&<label>Neck in source<select name="neck"><option value="top">At top</option><option value="bottom">At bottom</option></select></label>}
      <label>Repeats around<input name="repeats" required type="number" min={1} max={1024} defaultValue={recolor?1:36}/></label>
    </div>
    {error&&<div role="alert">{error}</div>}
    <div className="cw-fields"><button type="button" className="secondary-button" onClick={back}>Back</button>
      <button className="primary-button" disabled={recolor&&!item}>Create project</button></div>
    {!source&&<button type="button" className="secondary-button" onClick={()=>create(sample())}>Try a bottom-up sample</button>}
  </form>;
}
