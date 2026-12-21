import { useRef, useState, type ReactNode } from 'react';
import { Dialog } from './MotifImport';
import { SavedRow } from './SavedRow';
import { MotifPixels } from './MotifCanvas';
import { libraryBlob, readBackupFiles, restorePlan, type Recovery } from './motifRecovery';
import type { Motif } from './motif';
import type { useMotifs } from './motifStorage';
import { downloadBlob } from './storage';

type Tab = 'Library' | 'Recovery' | 'Backup';

function Details({ m, detail }: { m: Motif; detail: string }) {
  return <><MotifPixels grid={m} /><span><strong>{m.name}</strong><small>{m.width} × {m.height} · {detail}</small></span></>;
}

export function MotifLibrary({ library, backup, close, children }: {
  library: ReturnType<typeof useMotifs>; backup: boolean; close: () => void; children: ReactNode;
}) {
  const [tab, setTab] = useState<Tab>(backup ? 'Backup' : 'Library');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<ReturnType<typeof restorePlan>>();
  const file = useRef<HTMLInputElement>(null);
  const { current, items, recovery, restore } = library;
  function status(text = '') {
    setError('');
    setMessage(text);
    setPlan(undefined);
  }
  async function review(files: File[]) {
    setBusy(true);
    status();
    try {
      const data = await readBackupFiles(files);
      setPlan(restorePlan(items, data));
    } catch {
      setError('Choose one library backup or valid motif files with distinct IDs. Nothing was imported.');
    } finally { setBusy(false); }
  }
  async function apply(additions: Motif[], deleted?: Recovery) {
    setBusy(true);
    status();
    try {
      await restore(additions, deleted);
      if (tab === 'Recovery') close();
      else status(`Added ${additions.length} to the library. Existing motifs were kept.`);
    } catch {
      setError('Could not restore. Nothing was replaced. Check browser storage or download the library before reloading.');
    } finally { setBusy(false); }
  }

  return <Dialog title="Saved motifs" close={() => { if (!busy) close(); }}>
    <div className="motif-library-tabs sc-group">
      {(['Library','Recovery','Backup'] as const).map(t =>
        <button key={t} disabled={busy} aria-pressed={tab === t} onClick={() => { status(); setTab(t); }}>
          {t}{t === 'Recovery' && recovery.length > 0 && ` (${recovery.length})`}
        </button>)}
    </div>
    {library.warning && <p className="library-warning" role="alert">{library.warning}</p>}
    {error && <p className="library-warning" role="alert">{error}</p>}
    <div className="motif-list">
      {tab === 'Library' && <>
        {!items.length && <p>No saved motifs. Check Recovery or restore a library backup.</p>}
        {items.map(m => <SavedRow kind="motif" key={m.id} name={m.name} current={m.id === current?.id}
          open={() => { library.open(m); close(); }} remove={() => library.remove(m.id)}>
          <Details m={m} detail={new Date(m.updatedAt).toLocaleString()} />
        </SavedRow>)}
      </>}
      {tab === 'Recovery' && <div className="motif-recovery">
        <p>Deleted motifs and one safety copy per edited motif stay in this browser. Restoring never replaces a saved motif.</p>
        {!recovery.length && <p>No recovery copies yet.</p>}
        {recovery.map(r => {
          const copy = r.kind === 'previous' || items.some(m => m.id === r.motif.id);
          const when = new Date(r.savedAt).toLocaleString();
          return <div className="recovery-row" key={r.key}>
            <Details m={r.motif} detail={(r.kind === 'deleted' ? 'Deleted ' : 'Before edit ') + when} />
            <button className="secondary-button" disabled={busy} onClick={() => {
              const restored = copy ? { ...r.motif, id: crypto.randomUUID(), name: r.motif.name + ' recovered', updatedAt: Date.now() } : r.motif;
              void apply([restored], r.kind === 'deleted' ? r : undefined);
            }}>{copy ? 'Open copy' : 'Restore'}</button>
          </div>;
        })}
      </div>}
      {tab === 'Backup' && <div className="library-backup">
        <section>
          <h2>Library backup · {items.length}</h2>
          <p>Save all active motifs, including attached images, in one JSON file. Keep it outside this browser. Recovery copies stay here.</p>
          <div className="motif-actions">
            <button className="primary-button" disabled={!items.length || busy} onClick={() => {
              const stamp = new Date().toISOString().slice(0,10);
              downloadBlob(libraryBlob(items), `Colorwork-motifs-${stamp}.library.json`);
            }}>Download library</button>
            <button className="secondary-button" disabled={busy} onClick={() => file.current?.click()}>Restore library…</button>
            <input type="file" accept=".json,application/json" multiple hidden ref={file} onChange={e => {
              const selected = Array.from(e.target.files ?? []);
              e.target.value = '';
              if (selected.length) void review(selected);
            }}/>
          </div>
          <p>Restore one library backup or select multiple .motif.json files from the backup folder.</p>
          {busy && <p role="status">Checking library…</p>}
          {message && <p role="status">{message}</p>}
          {plan && <>
            <p role="status">New motifs · {plan.additions.length - plan.copies} &nbsp; Separate copies · {plan.copies} &nbsp; Already saved · {plan.skipped}</p>
            {!!plan.additions.length && <div className="motif-actions">
              <button onClick={() => status()}>Cancel</button>
              <button className="primary-button" onClick={() => void apply(plan.additions)}>Add to library</button>
            </div>}
          </>}
        </section>
        {children}
      </div>}
    </div>
  </Dialog>;
}
