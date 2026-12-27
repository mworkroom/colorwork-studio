import type { Run } from './knitSequence';

export const remoteStorage = 'colorwork-studio:knit-remote:v1';
export const actions = ['marker','previous','next'] as const;
export type Action = typeof actions[number];
export type RemoteKeys = Record<Action,string>;
export const defaultKeys:RemoteKeys = {marker:'Space',previous:'ArrowLeft',next:'ArrowRight'};

const reserved = new Set(['Unidentified','Dead','Process','Escape','Tab','Shift','Alt','Control','Meta',
  'AltGraph','CapsLock','NumLock','ScrollLock','Fn']);

function validKey(key:unknown):key is string {
  return typeof key === 'string' && !!key.trim() && key.length <= 40 && !reserved.has(key);
}

export function remoteKey(e:KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing) return null;
  // Keep letter keys stable when the keyboard layout changes on the tablet.
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  if (e.key === ' ' || e.code === 'Space') return 'Space';
  if (!validKey(e.key)) return null;
  return /^[a-z]$/.test(e.key) ? e.key.toUpperCase() : e.key;
}

export function remoteKeys(raw:unknown):RemoteKeys {
  const keys = raw as RemoteKeys | null;
  if (!keys || !actions.every(a => validKey(keys[a])) || new Set(actions.map(a => keys[a])).size !== actions.length)
    return defaultKeys;
  return {marker:keys.marker,previous:keys.previous,next:keys.next};
}

export function loadRemoteKeys():RemoteKeys {
  try { return remoteKeys(JSON.parse(localStorage.getItem(remoteStorage) ?? 'null')); }
  catch { return defaultKeys; }
}

// Use the visible position after a swipe. Allow a pixel of rounding at a snapped edge.
export function nextMarkerLeft(runs:Run[],scrollLeft:number,pitch:number) {
  const index = runs.findIndex((run,i) => run.marker && i*pitch > scrollLeft+1);
  return index < 0 ? null : index*pitch;
}
