import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StudioHeader } from './StudioHeader';
import { Dialog } from './MotifImport';
import { stitchRaster } from './fabric';
import { YarnForm, type Library } from './YarnLibrary';
import type { Yarn } from './yarn';

function Swatch({hex}:{hex:string}) {
  const ref=useRef<HTMLCanvasElement>(null);
  useLayoutEffect(()=>{
    const sample=stitchRaster(7,8,'bottom-up',20,()=>hex);
    ref.current!.getContext('2d')!.putImageData(new ImageData(sample.pixels,sample.width,sample.height),0,0);
  },[hex]);
  return <span className="y-swatch" style={{backgroundColor:hex}}>
    <canvas ref={ref} width={140} height={160} aria-hidden="true"/>
  </span>;
}

// Hue order, followed by neutrals ordered from dark to light.
function colorOrder(hex:string) {
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const high=Math.max(r,g,b),delta=high-Math.min(r,g,b);
  if(delta<12)return 6+high/255;
  const hue=high===r?(g-b)/delta:high===g?2+(b-r)/delta:4+(r-g)/delta;
  return (hue+6)%6;
}
export function YarnWorkspace({library}:{library:Library}) {
  const [query,setQuery]=useState('');
  const [sort,setSort]=useState('recent');
  const [archived,setArchived]=useState(false);
  const [editing,setEditing]=useState<Yarn|'new'>();
  const close=()=>setEditing(undefined);
  const list=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    const result=library.items.filter(y=>!!y.archived===archived &&
      (y.name+' '+y.hex+' '+(y.meters??'')).toLowerCase().includes(needle));
    if(sort==='color')result.sort((a,b)=>colorOrder(a.hex)-colorOrder(b.hex)||a.hex.localeCompare(b.hex));
    if(sort==='name')result.sort((a,b)=>a.name.localeCompare(b.name));
    if(sort==='meters')result.sort((a,b)=>(a.meters??Infinity)-(b.meters??Infinity));
    return result;
  },[library.items,query,sort,archived]);
  return <div className="catalog">
    <StudioHeader yarn/>
    <main className="catalog-main">
      <div className="catalog-heading">
        <h1>Yarn Library <span>{list.length}</span></h1>
        <button className="primary-button" disabled={library.loading} onClick={()=>setEditing('new')}>+ Yarn</button>
      </div>
      <div className="catalog-tools">
        <div className="segmented">
          {['Active','Archived'].map((name,i)=><button key={name} className={archived===!!i?'active':''}
            aria-pressed={archived===!!i} onClick={()=>{setArchived(!!i);setQuery('');}}>{name}</button>)}
        </div>
        <input type="search" aria-label="Search yarns" placeholder="Search name, HEX or m/100g" value={query} onChange={e=>setQuery(e.target.value)}/>
        <label>Sort by<select aria-label="Sort yarns" value={sort} onChange={e=>setSort(e.target.value)}>
          <option value="recent">Last updated</option><option value="name">Name</option>
          <option value="color">Color</option><option value="meters">m / 100 g</option>
        </select></label>
      </div>
      {library.failed||library.status.startsWith('Browser')||library.status.startsWith('Some')?
        <p role="alert">Yarn Library could not load or save all entries in this browser.</p>:null}
      {!list.length&&<p className="catalog-empty">{library.loading?'Opening yarns…':query?'No matching yarns.':
        archived?'No archived yarns.':'Add a yarn to start your library.'}</p>}
      <div className="y-catalog">{list.map(y=><article key={y.id}>
        <button className="y-open" aria-label={'Edit '+y.name} disabled={archived} onClick={()=>setEditing(y)}>
          <Swatch hex={y.hex}/>
          <span className="y-details"><strong>{y.name}</strong><span>{y.hex}</span><span>{y.meters?y.meters+' m/100g':'—'}</span></span>
        </button>
        <button className="y-archive" title={archived?'Restore':'Archive'} aria-label={(archived?'Restore ':'Archive ')+y.name}
          onClick={()=>library.save({...y,archived:!archived})}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8"
            strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d="M3 4h18v4H3z M5 8v12h14V8"/>
            <path d={archived?'M12 17v-6m-3 3 3-3 3 3':'M10 12h4'}/>
          </svg>
        </button>
      </article>)}</div>
    </main>
    {editing&&<div className="cw project-dialog"><Dialog title={editing==='new'?'New yarn':'Edit yarn'} close={close}>
      <YarnForm initial={editing==='new'?undefined:editing} cancel={close} done={item=>{
        library.save(item);setQuery('');setArchived(false);close();
      }}/>
    </Dialog></div>}
  </div>;
}
