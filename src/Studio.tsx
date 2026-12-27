import { useEffect, useMemo, useState } from 'react';
import { knitApi } from './knitApi';
import { KnitContext } from './SendToKnit';
import App from './App';
import MotifEditor from './MotifEditor';
import { ProjectsWorkspace } from './ProjectsWorkspace';
import type { YokeSource } from './yoke';
import { YarnWorkspace } from './YarnWorkspace';
import { readYarn } from './yarn';
import { yarnDatabase } from './storage';
import { useDocuments, useMotifs } from './motifStorage';
import { CloudGate } from './CloudGate';
import { KnitWorkspace } from './KnitWorkspace';
import './knit.css';

function workspace() {
  if (location.hash === '#knit') return 'knit';
  if (location.hash === '#yarn') return 'yarn';
  if (location.hash === '#projects') return 'projects';
  if (location.hash === '#projects/yoke') return 'yoke';
  if (location.hash === '#projects/colorways' || location.hash === '#colorways') return 'colorways';
  if (location.hash === '#projects/design') return 'composer';
  return location.hash === '#motifs' ? 'motifs' : location.hash === '#composer' ? 'composer' : 'recolor';
}

export default function Studio({owner,verified}: {owner:string;verified:boolean}) {
  const knit = useMemo(()=>knitApi(owner),[owner]);
  // A cold offline launch never mounts editors or runs their initial sync.
  // Keep this viewer mounted across reconnection until the user opens Studio.
  const [limited] = useState(!verified);
  useEffect(()=>knit.shelf.connect(verified),[knit,verified]);
  if (limited) return <KnitContext.Provider value={knit}><KnitWorkspace limited /></KnitContext.Provider>;
  return <CloudGate owner={owner} knit={knit}><Editors owner={owner} /></CloudGate>;
}

function Editors({owner}:{owner:string}) {
  const [page, setPage] = useState(workspace);
  const [handoff,setHandoff]=useState<YokeSource>();
  const [visited, setVisited] = useState({ recolor: page === 'recolor', motifs: page === 'motifs', projects: page === 'projects', composer: page === 'composer', colorways:page === 'colorways', yoke:page==='yoke' });
  const projects = visited.projects || visited.composer || visited.colorways || visited.yoke;
  const library = useMotifs(visited.motifs || projects);
  const yarns = useDocuments(yarnDatabase(owner),'colorwork-current-yarn:'+owner,readYarn);
  useEffect(() => {
    function navigate() {
      const next = workspace();
      if(next!=='projects')setHandoff(undefined);
      setPage(next);
      setVisited(prev => ({ ...prev, [next]: true }));
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  return <>
    {page === 'knit' && <KnitWorkspace />}
    {visited.recolor && <div hidden={page !== 'recolor'}><App onYoke={(chart,palette)=>{
      setHandoff({chart,palette});location.hash='projects';
    }}/></div>}
    {visited.motifs && <div hidden={page !== 'motifs'}><MotifEditor active={page === 'motifs'} library={library} /></div>}
    {page==='yarn' && <YarnWorkspace library={yarns}/>}
    {projects && <ProjectsWorkspace page={page} visited={visited} library={library} yarns={yarns}
      handoff={page==='projects'?handoff:undefined} clearHandoff={()=>setHandoff(undefined)}/>}
  </>;
}
