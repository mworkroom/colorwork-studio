import { useEffect, useMemo, useState } from 'react';
import { knitApi } from './knitApi';
import { KnitContext } from './SendToKnit';
import App from './App';
import MotifEditor from './MotifEditor';
import Composer from './Composer';
import ColorwaysWorkspace from './ColorwaysWorkspace';
import { useMotifs } from './motifStorage';
import { CloudGate } from './CloudGate';
import { KnitWorkspace } from './KnitWorkspace';
import './knit.css';

function workspace() {
  if (location.hash === '#knit') return 'knit';
  if (location.hash === '#colorways') return 'colorways';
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
  const [visited, setVisited] = useState({ recolor: page === 'recolor', motifs: page === 'motifs', composer: page === 'composer', colorways:page === 'colorways' });
  const library = useMotifs(visited.motifs || visited.composer);
  useEffect(() => {
    function navigate() {
      const next = workspace();
      setPage(next);
      setVisited(prev => ({ ...prev, [next]: true }));
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  return <>
    {page === 'knit' && <KnitWorkspace />}
    {visited.recolor && <div hidden={page !== 'recolor'}><App /></div>}
    {visited.motifs && <div hidden={page !== 'motifs'}><MotifEditor active={page === 'motifs'} library={library} /></div>}
    {visited.composer && <div hidden={page !== 'composer'}><Composer active={page === 'composer'} library={library} /></div>}
    {visited.colorways && <div hidden={page !== 'colorways'}><ColorwaysWorkspace owner={owner} motifs={library.items} /></div>}
  </>;
}
