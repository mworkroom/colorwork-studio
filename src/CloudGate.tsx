import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KnitApi } from './knitApi';
import { KnitContext } from './SendToKnit';
import { BackupDialog, recordDownload } from './BackupDialog';
import { Brand, CloudStatus } from './StudioHeader';
import { cloudApi } from './cloudApi';
import { backupArchive, inventory, prepareRecolor } from './cloudLocal';
import { initial, syncEngine, type Report } from './cloudSync';
import { kinds } from './cloudFormat';
import { downloadBlob } from './storage';
import './cloud.css';

type Stage = 'checking' | 'backup' | 'ready' | 'failed' | 'local';
const names = {motif:'Motifs',recovery:'Recovery copies',recolor:'Recolor projects',composer:'Composer projects',colorways:'Colorways projects',yarn:'Yarn Library'};

function Status({state,local,retry,backups}: {state:Report;local:boolean;retry:()=>void;backups:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const conflict = state.stale || state.conflicts.length > 0;
  const label = state.localErrors ? 'Save failed' : local ? 'Saved locally' : conflict ? 'Conflict' : state.pending ? 'Saving…'
    : state.failed ? 'Sync failed' : state.updates ? 'Updates ready' : state.copied.length ? 'Copies saved' : 'Synced';
  const reload = () => location.reload();
  return <>
    <div className="cloud-tools">
    <button className="cloud-status" data-warn={local || conflict || !!state.failed || !!state.localErrors}
      onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <path d="M6 19a5 5 0 0 1-1-9.9A7.2 7.2 0 0 1 19 10a4.5 4.5 0 0 1-.5 9Z"/>
      </svg>
      <span role="status">{label}</span>
    </button>
    <button className="backup-open" onClick={backups} aria-haspopup="dialog">Backups</button>
    </div>
    <dialog ref={dialog} className="cloud-dialog" aria-label="Cloud sync" onKeyDown={e => e.stopPropagation()}>
      <h2>Cloud sync</h2>
      {state.localErrors ? <p role="alert">Changes could not be saved in this browser. Download the affected projects or motif library before leaving.</p>
        : local ? <p>Changes stay in this browser. Reopen the studio to set up cloud sync.</p>
        : state.stale ? <p role="alert">Another tab changed this project. Download your current JSON before reloading. The version in this tab could not be saved.</p>
        : conflict ? <p>Both versions are safe. Reload to keep the cloud version and save local changes as separate copies. Deletions never replace a conflicting edit.</p>
        : state.failed ? <p role="alert">Could not verify all changes. Keep this browser’s data. Sync will retry automatically.</p>
        : state.updates ? <p>Cloud changes are available. Reload to open them. Local edits will be kept.</p>
        : state.pending ? <p>Checking changes and saving to the cloud…</p>
        : <p>Recolor, Motifs, recovery copies, Composer, Colorways and Yarn Library are up to date.</p>}
      {state.conflicts.length > 0 && <p>Conflicts · {state.conflicts.join(', ')}</p>}
      {state.copied.length > 0 && <p>Local edits saved separately · {state.copied.join(', ')}</p>}
      {!local && state.lastCheck && <p>Last checked · {new Date(state.lastCheck).toLocaleString()}</p>}
      <footer>
        <button className="secondary-button" onClick={() => dialog.current?.close()}>Close</button>
        {!state.stale && !state.localErrors && (local || state.updates || conflict ?
          <button className="primary-button" disabled={!local && state.pending} onClick={reload}>{conflict ? 'Keep both & reload' : 'Reload'}</button> :
          <button className="primary-button" disabled={state.pending} onClick={retry}>{state.failed ? 'Try again' : 'Sync now'}</button>)}
      </footer>
    </dialog>
  </>;
}

export function CloudGate({owner,knit,children}:{owner:string;knit:KnitApi;children:ReactNode}) {
  const [stage,setStage] = useState<Stage>('checking');
  const [report,setReport] = useState(initial);
  const [counts,setCounts] = useState<number[]>([]);
  const [archive,setArchive] = useState<Blob>();
  const [downloaded,setDownloaded] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const [backups,setBackups] = useState(false);
  const [generation,setGeneration] = useState(0);
  const engine = useRef<ReturnType<typeof syncEngine> | undefined>(undefined);
  const flag = 'colorwork-studio:sync:v1:' + owner;
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    async function open() {
      await prepareRecolor(owner);
      if (!localStorage.getItem(flag)) {
        const entries = await inventory(owner);
        if (signal.aborted) return;
        if (entries.length) {
          const zip = await backupArchive(entries);
          if (signal.aborted) return;
          setCounts([...kinds.map(kind => entries.filter(e => e.kind === kind && !e.trash).length),entries.filter(e => e.trash).length]);
          setArchive(zip);
          setStage('backup');
          return;
        }
        localStorage.setItem(flag,'1');
      }
      if (signal.aborted) return;
      const sync = syncEngine(owner,cloudApi(owner,signal),signal,setReport);
      engine.current = sync;
      await sync.start();
      if (!signal.aborted) setStage('ready');
    }
    void open().catch(() => { if (!signal.aborted) setStage('failed'); });
    return () => controller.abort();
  },[owner,flag,attempt]);
  if (stage === 'ready' || stage === 'local') {
    const status = <Status state={report} local={stage === 'local'} retry={() => void engine.current?.retry()} backups={() => setBackups(true)} />;
    return <CloudStatus.Provider value={status}>
      <KnitContext.Provider key={generation} value={stage === 'ready' ? knit : null}>{children}</KnitContext.Provider>
      {backups && <BackupDialog owner={owner} report={report} local={stage === 'local'} close={refresh => {
        setBackups(false);
        if (refresh) setGeneration(n => n+1);
      }} />}
    </CloudStatus.Provider>;
  }
  function proceed() {
    if (stage === 'backup') localStorage.setItem(flag,'1');
    setStage('checking');
    setArchive(undefined);
    setAttempt(n => n+1);
  }
  return <main className="access-page">
    <section className="access-panel cloud-setup">
      <Brand />
      {stage === 'checking' ? <p role="status">Checking saved work… {report.progress}</p> : <>
        {stage === 'backup' && archive ? <>
          <h1>Back up before syncing</h1>
          <p>Save a ZIP of this browser’s work first. Each file can be opened in its workspace.</p>
          <dl>{kinds.map((kind,i) => <div key={kind}><dt>{names[kind]}</dt><dd>{counts[i]}</dd></div>)}
            {!!counts[kinds.length] && <div><dt>Deleted projects</dt><dd>{counts[kinds.length]}</dd></div>}
          </dl>
          <button className={downloaded ? 'secondary-button full' : 'primary-button full'} onClick={() => {
            downloadBlob(archive,'Colorwork-backup-' + new Date().toISOString().slice(0,10) + '.zip');
            recordDownload(owner);
            setDownloaded(true);
          }}>Download backup</button>
          {downloaded && <>
            <p>Once the ZIP is saved, start syncing. Your browser copies will stay here.</p>
            <button className="primary-button full" onClick={proceed}>Start syncing</button>
          </>}
        </> : <>
          <p role="alert">Could not prepare all saved files. No cloud transfer started. Check your browser storage and export a backup.</p>
          <button className="primary-button full" onClick={proceed}>Try again</button>
        </>}
        <button className="underlined-button" onClick={() => { setArchive(undefined); setStage('local'); }}>Work locally for now</button>
      </>}
    </section>
  </main>;
}
