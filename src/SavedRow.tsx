import { useRef, useState, type ReactNode } from 'react';

type Props = {
  kind: 'project' | 'motif';
  name: string;
  current: boolean;
  open: () => void;
  remove: () => Promise<void>;
  children: ReactNode;
};

export function TrashIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7M14 10v7" />
  </svg>;
}

export function SavedRow({ kind, name, current, open, remove, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = `Delete ${kind} “${name}”`;
  async function confirm() {
    setPending(true);
    setFailed(false);
    try {
      await remove();
      dialog.current?.close();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return <div className="saved-row">
    <button type="button" className="saved-open" onClick={open} aria-current={current}>{children}</button>
    <button type="button" className="saved-trash" aria-label={label} title={label} onClick={() => {
      setFailed(false);
      dialog.current?.showModal();
    }}>
      <TrashIcon />
    </button>
    <dialog ref={dialog} className="saved-confirm" aria-label={label} onCancel={e => {
      e.stopPropagation();
      if (pending) e.preventDefault();
    }}>
      <h2>Delete {kind}?</h2>
      {kind === 'motif'
        ? <p>Move <strong>“{name}”</strong> to Recovery? You can restore it from Saved motifs.</p>
        : <p>Move <strong>“{name}”</strong> to Deleted projects? Restore it from Backups under the studio name.</p>}
      <p>This change will apply to other devices when synced.</p>
      <p>JSON backup files will stay in place.{kind === 'motif' && ' Copies in Composer projects will also stay.'}</p>
      {failed && <p className="error-text" role="alert">Could not delete this {kind}. Please try again.</p>}
      <div className="saved-actions">
        <button type="button" className="secondary-button" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
        <button type="button" className="primary-button" disabled={pending} onClick={() => void confirm()}>{pending ? 'Deleting…' : 'Delete'}</button>
      </div>
    </dialog>
  </div>;
}
