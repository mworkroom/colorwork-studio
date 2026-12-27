import { useEffect, useMemo, useRef, useState } from 'react';
import Composer from './Composer';
import ColorwaysWorkspace from './ColorwaysWorkspace';
import { StudioHeader } from './StudioHeader';
import { Dialog } from './MotifImport';
import { SavedRow } from './SavedRow';
import { Settings } from './ScarfControls';
import { ColorwaysStart } from './ColorwaysStart';
import { COLORWAYS, COMPOSER } from './storage';
import { useDocumentFolder, useDocuments, type useMotifs } from './motifStorage';
import { currentDesign, newProject, readScarf, updateDesign, type Scarf } from './scarf';
import { YokeWorkspace } from './YokeWorkspace';
import { YokeStart } from './YokeStart';
import type { YokeSource } from './yoke';
import { projectList, projectTypes, readProjectFile, readStudy, types, type ProjectType, type StudioProject } from './projects';
import type { Library } from './YarnLibrary';
import './catalog.css';

function ProjectIcon({type}:{type:ProjectType}) {
  return <svg className={'project-icon '+type} viewBox="0 0 40 40" fill="none" stroke="currentColor" strokeWidth="2"
    aria-hidden="true" strokeLinejoin="round" strokeLinecap="round">
    {type==='yoke'?<><circle cx="20" cy="20" r="16"/><circle cx="20" cy="20" r="7"/><path d="M4 20l6-4 2-8 8 2 8-2 2 8 6 4-6 4-2 8-8-2-8 2-2-8z"/></>:
      type==='scarf'?<path d="M8 31V14a12 10 0 0 1 24 0v17h-8V14a4 3 0 0 0-8 0v17H8 M8 31h8 M24 31h8 M8 25h8 M24 25h8 M9 31v4m6-4v4m10-4v4m6-4v4" fill="none" fillRule="evenodd"/>:
      type==='triangle'?<path d="M3 9h34L20 33z M7 14h26 M12 21h16 M14 14l6 7 6-7"/>:
      type==='free'?<path d="M5 5h30v30H5z M5 15h30M5 25h30M15 5v30M25 5v30"/>:
      <path d="M5 8h30M5 32h30M5 20l5-6 5 6-5 6z M15 20l5-6 5 6-5 6z M25 20l5-6 5 6-5 6z"/>}
  </svg>;
}

function ProjectList({items,selected,open,remove}:{
  items:ReturnType<typeof projectList>;selected?:StudioProject;
  open:(item:StudioProject)=>void;remove:(item:StudioProject)=>Promise<void>;
}) {
  const [filter,setFilter]=useState<ProjectType|'all'>('all');
  const [search,setSearch]=useState('');
  const query=search.trim().toLowerCase();
  const rows=items.filter(({item,type})=>(filter==='all'||type===filter) && item.name.toLowerCase().includes(query));
  return <>
    <div className="catalog-tools">
      <div className="segmented" aria-label="Project type">
        {(['all',...types] as const).map(type=><button key={type} aria-pressed={filter===type}
          className={filter===type?'active':''} onClick={()=>setFilter(type)}>
          {type==='all'?'All':projectTypes[type].title}</button>)}
      </div>
      <input type="search" aria-label="Search projects" placeholder="Search projects" value={search} onChange={e=>setSearch(e.target.value)}/>
    </div>
    <div className="project-list">
      {!rows.length&&<p>{items.length?'No matching projects.':'Create a project or open a saved project JSON.'}</p>}
      {rows.map(({item,type,key})=>{
        const name=item.name.trim()||'Untitled project';
        const cw=item.format==='colorwork-colorways';
        const count=cw?item.ways.length:item.format==='colorwork-yoke'?item.repeats:item.designs.length;
        return <SavedRow key={key} kind="project" name={name} current={item===selected}
          open={()=>open(item)} remove={()=>remove(item)}>
          <ProjectIcon type={type}/>
          <span className="project-info"><strong>{name}</strong>
            <small>{projectTypes[type].title} · {count} {cw?'colorway':type==='yoke'?'repeat':'design'}{count===1?'':'s'}</small></span>
          <time>{new Date(item.updatedAt).toLocaleString()}</time>
        </SavedRow>;
      })}
    </div>
  </>;
}

type Props={page:string;visited:{composer:boolean;colorways:boolean};library:ReturnType<typeof useMotifs>;yarns:Library;handoff?:YokeSource;clearHandoff:()=>void};
export function ProjectsWorkspace({page,visited,library,yarns,handoff,clearHandoff}:Props) {
  const designs=useDocuments(COMPOSER,'colorwork-studio-current-scarf',readScarf);
  const colorways=useDocuments(COLORWAYS,'colorwork-current-colorways',readStudy);
  const backup=useDocumentFolder(visited.composer?designs.current:null,'scarf');
  const [modal,setModal]=useState<'list'|'new'|'colorways'|'yoke'|Scarf>();
  const [error,setError]=useState('');
  const file=useRef<HTMLInputElement>(null);
  const loading=designs.loading||colorways.loading;
  const inEditor=page==='composer'||page==='colorways'||page==='yoke';
  const study=colorways.current;
  const cw=study?.format==='colorwork-colorways'?study:colorways.items.find(p=>p.format==='colorwork-colorways');
  const yoke=study?.format==='colorwork-yoke'?study:colorways.items.find(p=>p.format==='colorwork-yoke');
  const current=page==='composer'?designs.current:page==='colorways'?cw:page==='yoke'?yoke:null;
  const onList=page==='projects'||(inEditor&&!current);
  const listing=onList||modal==='list';
  const items=useMemo(()=>listing?projectList(designs.items,colorways.items):[],[listing,designs.items,colorways.items]);
  const close=()=>{setModal(undefined);setError('');};
  const create=()=>{setModal('new');setError('');};
  useEffect(()=>{close();},[page]);

  function open(item:StudioProject,mode:'open'|'new'|'import'='open') {
    if(item.format==='colorwork-colorways'||item.format==='colorwork-yoke') {
      if(mode==='open')colorways.open(item);
      else colorways.save(item);
      location.hash=item.format==='colorwork-yoke'?'projects/yoke':'projects/colorways';
    } else {
      if(mode==='open')designs.open(item);
      else designs.save(item,mode==='import');
      location.hash='projects/design';
    }
    close();
  }
  async function importFile(input:File) {
    try {
      const raw=JSON.parse(await input.text());
      const item=readProjectFile(raw,designs.items);
      open(item,item.id===raw.id?'import':'new');
    } catch { setError('Choose a valid .scarf.json, .colorways.json or .yoke.json file. No project was changed.'); }
  }
  async function remove(item:StudioProject) {
    const store='designs' in item?designs:colorways;
    await store.remove(item.id);
    if(item===current&&store.items.filter(p=>p.format===item.format).length===1) {
      close();
      location.hash='projects';
    }
  }
  const actions=<>
    <button className="header-link" onClick={()=>setModal('list')}>Open project</button>
    <button className="header-link" onClick={create}>New project</button>
  </>;
  const listActions=<>
    <button className="secondary-button" disabled={loading} onClick={()=>file.current?.click()}>Open project JSON</button>
    <button className="primary-button" disabled={loading} onClick={create}>New project</button>
  </>;
  const list=<>
    {error&&<p role="alert">{error}</p>}
    {loading?<p role="status">Opening projects…</p>:<ProjectList items={items} selected={current??undefined} open={open} remove={remove}/>}
  </>;
  return <>
    <input hidden ref={file} type="file" aria-label="Import project file" accept=".json,application/json" onChange={e=>{
      const input=e.target.files?.[0];e.target.value='';
      if(input)void importFile(input);
    }}/>
    {onList&&<div className="catalog">
      <StudioHeader projects/>
      <main className="catalog-main project-home">
        <div className="catalog-heading"><h1>Projects <span>{items.length}</span></h1><div>{listActions}</div></div>
        {list}
      </main>
    </div>}
    {(inEditor||onList)&&[designs,colorways].map((docs,i)=>((docs.failed&&(i!==0||page!=='composer'))||docs.status.startsWith('Some')||docs.status.startsWith('Browser'))&&
      <p className="project-alert" key={i} role="alert">{docs.status}</p>)}
    {visited.composer&&designs.current&&<div hidden={page!=='composer'}>
      <Composer key={designs.current.id} docs={{...designs,current:designs.current}} active={page==='composer'} library={library} backup={backup} actions={actions}/>
    </div>}
    {visited.colorways&&cw&&<div hidden={page!=='colorways'}>
      <ColorwaysWorkspace current={cw} save={colorways.save} library={yarns} actions={actions}/>
    </div>}
    {page==='yoke'&&yoke&&<YokeWorkspace key={yoke.id} p={yoke} save={colorways.save} actions={actions}/>}
    {modal==='list'&&<div className="catalog"><Dialog title="Projects" close={close}>
      {list}<footer>{listActions}</footer>
    </Dialog></div>}
    {modal==='new'&&<div className="catalog"><Dialog title="New project" close={close}>
      <div className="project-kinds">{types.map(key=><button key={key} onClick={()=>setModal(key==='colorways'||key==='yoke'?key:newProject(key))}>
        <ProjectIcon type={key}/><strong>{projectTypes[key].title}</strong><span>{projectTypes[key].hint}</span>
      </button>)}</div>
    </Dialog></div>}
    {typeof modal==='object'&&<div className="motifs project-dialog"><Settings project={modal} design={currentDesign(modal)}
      back={create} close={close} apply={(name,d)=>open(updateDesign({...modal,name},d),'new')}/></div>}
    {modal==='colorways'&&<div className="cw project-dialog"><Dialog title="New Colorways project" close={close}>
      <ColorwaysStart motifs={library.items} back={create} create={p=>open(p,'new')}/>
    </Dialog></div>}
    {(modal==='yoke'||(handoff&&!loading))&&<div className="cw project-dialog"><Dialog title="New Yoke project" close={()=>{clearHandoff();close();}}>
      <YokeStart source={handoff} back={()=>{clearHandoff();create();}} create={p=>{clearHandoff();open(p,'new');}}/>
    </Dialog></div>}
  </>;
}
