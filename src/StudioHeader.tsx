import { createContext, useContext, type ReactNode } from 'react';
import { signOut } from './auth';
export const CloudStatus = createContext<ReactNode>(null);

export function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true"><span /><span /><span /><span /></span><strong>Colorwork Studio</strong></div>;
}

export function StudioHeader({ motifs = false, projects = false, yarn = false, knit = false, children }: { motifs?: boolean; projects?: boolean; yarn?: boolean; knit?: boolean; children?: ReactNode }) {
  return <header className="app-header">
    <div className="studio-identity"><Brand />{useContext(CloudStatus)}</div>
    <nav aria-label="Workspace" className="studio-tabs">
      <a href="#yarn" aria-current={yarn ? 'page' : undefined}>Yarn</a>
      <a href="#recolor" aria-current={!motifs && !projects && !yarn && !knit ? 'page' : undefined}>Recolor</a>
      <a href="#motifs" aria-current={motifs ? 'page' : undefined}>Motif editor</a>
      <a href="#projects" aria-current={projects ? 'page' : undefined}>Projects</a>
      <a href="#knit" aria-current={knit ? 'page' : undefined}>Knit</a>
    </nav>
    {children}
    <button type="button" className="sign-out" title="Sign out" aria-label="Sign out"
      onClick={() => void signOut().catch(() => alert('Could not sign out. Check your connection and try again.'))}>
      <svg viewBox="0 0 24 24" width="21" height="21" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/>
      </svg>
    </button>
  </header>;
}
