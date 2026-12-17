import ReactDOM from 'react-dom/client';
import { useEffect, useState } from 'react';
import App from './App';
import MotifEditor from './MotifEditor';
import Composer from './Composer';
import { useMotifs } from './motifStorage';
import './styles.css';
import './motifs.css';
import './composer.css';

function workspace() {
  return location.hash === '#motifs' ? 'motifs' : location.hash === '#composer' ? 'composer' : 'recolor';
}

function Studio() {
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
    {visited.recolor && <div hidden={page !== 'recolor'}><App /></div>}
    {visited.motifs && <div hidden={page !== 'motifs'}><MotifEditor active={page === 'motifs'} library={library} /></div>}
    {visited.composer && <div hidden={page !== 'composer'}><Composer active={page === 'composer'} library={library} /></div>}
  </>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(<Studio />);
