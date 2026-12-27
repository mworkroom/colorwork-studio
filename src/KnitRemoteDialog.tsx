import { useEffect, useState } from 'react';
import { Dialog } from './MotifImport';
import { actions, defaultKeys, remoteKey, remoteStorage, type Action, type RemoteKeys } from './knitRemote';

const labels = {marker:'Next marker',previous:'Previous row',next:'Next row'};

export function KnitRemoteDialog({keys,save,close}:{
  keys:RemoteKeys; save:(keys:RemoteKeys)=>void; close:()=>void;
}) {
  const [draft,setDraft] = useState(keys);
  const [listening,listen] = useState<Action|null>(null);
  const [duplicate,setDuplicate] = useState<Action|null>(null);
  const [message,setMessage] = useState('');
  function select(action:Action|null) {
    listen(action);
    setDuplicate(null);
    setMessage('');
  }
  useEffect(() => {
    if (!listening) return;
    const action = listening;
    function capture(e:KeyboardEvent) {
      if (e.key === 'Tab') { select(null); return; }
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === 'Escape') { select(null); return; }
      const key = remoteKey(e);
      const other = actions.find(a => a !== action && draft[a] === key);
      setDuplicate(other ?? null);
      if (!key) {
        setMessage('Use a single key without modifiers.');
      } else if (other) {
        setMessage(key+' already controls '+labels[other]+'. Press another key or swap the two assignments.');
      } else {
        setDraft({...draft,[action]:key});
        select(null);
        setMessage(labels[action]+' · '+key);
      }
    }
    window.addEventListener('keydown',capture,true);
    return () => window.removeEventListener('keydown',capture,true);
  },[listening,draft]);
  function apply() {
    try { localStorage.setItem(remoteStorage,JSON.stringify(draft)); }
    catch { setMessage('Could not save keys on this device. Check browser storage.'); return; }
    save(draft);
  }
  return <Dialog title="Remote keys" close={close}>
    <div className="knit-options knit-remote">
      <p>Tap an action, then press a key on the remote. These keys work across all charts on this device.</p>
      <div className="knit-bindings">
        {actions.map((action,i) => <button key={action} aria-pressed={listening === action}
          className="secondary-button" onClick={() => select(listening === action ? null : action)}>
          <span>{i+1}</span>{labels[action]}<kbd>{listening === action ? 'Press key…' : draft[action]}</kbd>
        </button>)}
      </div>
      <div role="status">
        {message || (listening ? 'No response? Check that the remote sends a keyboard key. Tap the action again to stop listening.'
          : 'Next marker moves to the next gold line in the floating guide. Turn on “Mark every 10” in Row guide.')}
        {listening && duplicate && <button className="secondary-button" onClick={() => {
          setDraft({...draft,[listening]:draft[duplicate],[duplicate]:draft[listening]});
          select(null);
        }}>Swap keys</button>}
      </div>
      <footer>
        <button className="secondary-button" onClick={() => { setDraft(defaultKeys); select(null); }}>Defaults</button>
        <button className="secondary-button" onClick={close}>Cancel</button>
        <button className="primary-button" disabled={!!listening} onClick={apply}>Save keys</button>
      </footer>
    </div>
  </Dialog>;
}
