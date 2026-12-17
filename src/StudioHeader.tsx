import type { ReactNode } from 'react';

export function StudioHeader({ motifs = false, composer = false, children }: { motifs?: boolean; composer?: boolean; children: ReactNode }) {
  return <header className="app-header">
    <div className="brand"><span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span><strong>Colorwork Studio</strong></div>
    <nav aria-label="Workspace" className="studio-tabs">
      <a href="#recolor" aria-current={!motifs && !composer ? 'page' : undefined}>Recolor</a>
      <a href="#motifs" aria-current={motifs ? 'page' : undefined}>Motif editor</a>
      <a href="#composer" aria-current={composer ? 'page' : undefined}>Composer</a>
    </nav>
    {children}
  </header>;
}
