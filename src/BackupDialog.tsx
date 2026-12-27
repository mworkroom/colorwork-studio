import { useEffect, useMemo, useRef, useState } from 'react';
import { backupArchive, contents, planRestore, readBackup } from './backupFormat';
import { inventory, mergeBackup, recoverProject } from './cloudLocal';
import { titleOf, type Entry } from './cloudFormat';
import type { Report } from './cloudSync';
import { downloadBlob } from './storage';
import './backup.css';

const labels = {motif:'Motifs',recolor:'Recolor',composer:'Scarves & canvases',colorways:'Colorways & Yoke',yarn:'Yarn Library',recovery:'Motif recovery',deleted:'Deleted projects'};
const downloadKey = (owner:string) => 'colorwork-studio:last-zip:' + owner;
const date = (time:number) => time ? new Date(time).toLocaleString() : '—';
const items = (n:number) => n + (n === 1 ? ' item' : ' items');
export function recordDownload(owner:string) {
  const time = Date.now();
  try { localStorage.setItem(downloadKey(owner),String(time)); } catch { /* Optional timestamp. */ }
  return time;
}

function Summary({entries}:{entries:Entry[]}) {
  const rows = useMemo(() => {
    const encoder = new TextEncoder();
    return Object.entries(labels).map(([kind,label]) => {
      const group = entries.filter(e => (e.trash ? 'deleted' : e.kind) === kind);
      const bytes = group.reduce((sum,e) => sum + encoder.encode(JSON.stringify(contents(e))).length,0);
      return {label,count:group.length,size:bytes > 1048576 ? (bytes/1048576).toFixed(1)+' MB' : Math.ceil(bytes/1024)+' KB'};
    });
  },[entries]);
  return <table><thead><tr><th>Saved work</th><th>Items</th><th>JSON size</th></tr></thead>
    <tbody>{rows.map(r => <tr key={r.label}><th>{r.label}</th><td>{r.count}</td><td>{r.size}</td></tr>)}</tbody>
  </table>;
}

type Props = {owner:string; report:Report; local:boolean; close:(refresh:boolean)=>void};

export function BackupDialog({owner,report,local,close}:Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [entries,setEntries] = useState<Entry[]>([]);
  const [review,setReview] = useState<{name:string; rows:Entry[]}>();
  const [skip,setSkip] = useState(new Set<string>());
  const [last,setLast] = useState(() => {
    try { return Number(localStorage.getItem(downloadKey(owner))); } catch { return 0; }
  });
  const [busy,setBusy] = useState('Reading saved work…');
  const [error,setError] = useState('');
  const [done,setDone] = useState('');
  const [refresh,setRefresh] = useState(false);
  const blocked = !!report.localErrors || report.stale;
  const plan = useMemo(() => review && planRestore(entries,review.rows,skip),[entries,review,skip]);
  const deleted = entries.filter(e => e.trash);
  function finish() { if (!busy) close(refresh); }

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    let live = true;
    inventory(owner).then(rows => { if (live) setEntries(rows); })
      .catch(() => { if (live) setError('Could not read all saved work. Check browser storage.'); })
      .finally(() => { if (live) setBusy(''); });
    return () => { live = false; el.close(); };
  },[owner]);

  async function download() {
    setError('');
    setBusy('Preparing ZIP…');
    try {
      const current = await inventory(owner);
      setEntries(current);
      if (!current.length) throw new Error();
      const zip = await backupArchive(current);
      const stamp = new Date().toISOString().slice(0,19).replaceAll(':','-');
      downloadBlob(zip,'Colorwork-backup-' + stamp + '.zip');
      setLast(recordDownload(owner));
    } catch { setError('Could not create a complete ZIP. Download individual JSON files to keep your work.'); }
    finally { setBusy(''); }
  }

  async function inspect(file:File) {
    setBusy('Checking every file…');
    setError('');
    try {
      const [rows,current] = await Promise.all([readBackup(file),inventory(owner)]);
      setEntries(current);
      setSkip(new Set());
      setReview({name:file.name,rows});
    } catch {
      setError('Could not verify the whole ZIP. Choose an intact Colorwork backup up to 512 MB unpacked. Nothing was imported.');
    } finally { setBusy(''); }
  }

  async function restore(project?:Entry) {
    setBusy('Restoring…');
    setError('');
    try {
      if (project) {
        await recoverProject(owner,project);
        setDone('Restored “' + titleOf(contents(project)) + '” to ' + labels[project.kind] + '.');
      } else if (plan) {
        await mergeBackup(owner,entries,plan.additions);
        setDone('Added ' + items(plan.additions.length) + '. Existing work was kept.');
      }
      setRefresh(true);
    } catch {
      setRefresh(true);
      setReview(undefined);
      setError('Restore stopped. No existing work was replaced. Check available space and reopen Backups to retry. Items already added will be skipped.');
    } finally { setBusy(''); }
  }

  return <dialog className="studio-backup" ref={dialog} aria-labelledby="backup-title"
    onCancel={e => { e.preventDefault(); finish(); }} onKeyDown={e => e.stopPropagation()}>
    <header><h2 id="backup-title">{done ? 'Restore complete' : review ? 'Review backup' : 'Backups'}</h2>
      <button aria-label="Close backups" disabled={!!busy} onClick={finish}>×</button></header>
    <div className="backup-scroll">
      {done ? <>
        <p>{done}</p>
        <p>{local ? 'Changes are saved in this browser.' : 'Saved in this browser. Check the cloud status before switching devices.'}</p>
      </> : review && plan ? <>
        <p>{review.name}</p>
        <Summary entries={review.rows} />
        <p>{plan.identical} identical · {plan.additions.length} to add · {plan.copies} {plan.copies === 1 ? 'copy' : 'copies'}</p>
        {!!plan.conflicts.length && <section>
          <h3>Conflicting items</h3>
          <p>Keep both adds a separate copy. Skip keeps just the current version.</p>
          {plan.conflicts.map(item => <label className="backup-row" key={item.key}>
            <span>{item.title}<small>{labels[item.kind]}</small></span>
            <select aria-label={'Restore ' + item.title} value={skip.has(item.key) ? 'skip' : 'copy'} disabled={!!busy}
              onChange={e => {
                const next = new Set(skip);
                if (e.target.value === 'skip') next.add(item.key); else next.delete(item.key);
                setSkip(next);
              }}>
              <option value="copy">Keep both</option><option value="skip">Skip</option>
            </select>
          </label>)}
        </section>}
        <p>Existing work stays in place. Reopening the editors clears undo history and temporary source images.</p>
      </> : <>
        <p>Save a ZIP of this browser’s projects, yarns, motifs and recovery copies. Attached motif PNGs are included.</p>
        <Summary entries={entries} />
        <div className="backup-stamps">
          <span>Last cloud check</span><span>{local ? 'Local only' : date(report.lastCheck ?? 0)}</span>
          <span>Last ZIP download</span><span>{date(last)}</span>
        </div>
        {!!deleted.length && <section>
          <h3>Deleted projects</h3>
          {deleted.map(entry => <div className="backup-row" key={entry.kind+entry.id}>
            <span>{titleOf(contents(entry))}<small>{labels[entry.kind]} · {date(entry.trash!.savedAt)}</small></span>
            <button className="secondary-button" disabled={blocked || !!busy || refresh} onClick={() => void restore(entry)}>Restore</button>
          </div>)}
        </section>}
        <p className="backup-hint">For deleted motifs and earlier versions, open Motif editor → Saved motifs → Recovery.</p>
      </>}
      {blocked ? <p role="alert">Some changes have not been saved. Export the open work as JSON before restoring.</p>
        : !local && !!(report.failed || report.updates || report.conflicts.length || report.pending) &&
          <p role="status">Cloud changes are pending. The ZIP includes only what’s saved in this browser.</p>}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer>
      {refresh ? <button className="primary-button" onClick={finish}>Reopen editors</button>
        : plan ? <>
          <button className="secondary-button" disabled={!!busy} onClick={() => setReview(undefined)}>Cancel</button>
          <button className="primary-button" disabled={blocked || !!busy || !plan.additions.length}
            onClick={() => void restore()}>Add {items(plan.additions.length)}</button>
        </> : <>
          <input ref={input} type="file" hidden accept=".zip,application/zip" onChange={e => {
            const file = e.target.files?.[0]; e.target.value = '';
            if (file) void inspect(file);
          }}/>
          <button className="secondary-button" disabled={blocked || !!busy} onClick={() => input.current?.click()}>Restore ZIP</button>
          <button className="primary-button" disabled={!!busy || !entries.length} onClick={() => void download()}>Download ZIP</button>
        </>}
    </footer>
  </dialog>;
}
