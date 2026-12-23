import { useEffect, useState } from 'react';
import App from './App';
import MotifEditor from './MotifEditor';
import Composer from './Composer';
import { useMotifs } from './motifStorage';
import { CloudGate } from './CloudGate';
import { KnitWorkspace } from './KnitWorkspace';
import './knit.css';

function workspace() {
  if (location.hash === '#knit') return 'knit';
  return location.hash === '#motifs' ? 'motifs' : location.hash === '#composer' ? 'composer' : 'recolor';
}

export default function Studio({owner}: {owner:string}) {
  return <CloudGate owner={owner}><Editors /></CloudGate>;
}

function Editors() {
  const [page, setPage] = useState(workspace);
  const [visited, setVisited] = useState({ recolor: page === 'recolor', motifs: page === 'motifs', composer: page === 'composer' });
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
  </>;
}
