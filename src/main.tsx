import { lazy, Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import './styles.css';
import './motifs.css';
import './composer.css';
import { AccessGate } from './AccessGate';

const Studio = lazy(() => import('./Studio'));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <AccessGate>
    <Suspense fallback={<main className="access-page" role="status">Opening workspace…</main>}>
      <Studio />
    </Suspense>
  </AccessGate>,
);
