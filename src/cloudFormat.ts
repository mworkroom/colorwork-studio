import { readScarf } from './scarf.ts';
import { readMotif } from './motif.ts';
import { readStudy } from './projects.ts';
import { readYarn } from './yarn.ts';
import { readLibrary } from './motifRecovery.ts';
import { packProject, readProject } from './projectFormat.ts';

export const kinds = ['recovery', 'motif', 'recolor', 'composer', 'colorways', 'yarn'] as const;
export type Kind = typeof kinds[number];
export type Key = { kind: Kind; id: string };
export type Base = { revision: number; hash: string };
export type Wire = { version: 1; data: unknown; png?: string; trash?: Trash };
export type Row = Key & { revision: number; payload: Wire };

export const keyOf = ({kind,id}: Key) => kind + ':' + id;
export function normalize({kind,id}: Key, raw: unknown) {
  if (!id || id.length > 256) throw new Error('Invalid record ID.');
  if (kind === 'recovery') {
    const item = readLibrary([raw]).recovery[0];
    if (!item || item.key !== id) throw new Error('Invalid recovery record.');
    return item;
  }
  const item = kind === 'recolor' ? readProject(raw)
    : kind === 'colorways' ? readStudy(raw)
    : kind === 'yarn' ? readYarn(raw)
    : kind === 'motif' ? readMotif(raw) : readScarf(structuredClone(raw));
  if (!item || item.id !== id) throw new Error('Invalid ' + kind + ' record.');
  return 'charts' in item ? packProject(item) : item;
}
export type RecordData = ReturnType<typeof normalize>;
type Project = Extract<RecordData, {charts: unknown} | {designs: unknown} | {ways: unknown} | {format:'colorwork-yoke'}>;
export type Trash = { savedAt: number; project: Project };
export function readTrash(key: Key, raw: unknown): Trash {
  const item = raw as Trash;
  if ((key.kind !== 'recolor' && key.kind !== 'composer' && key.kind !== 'colorways') || !Number.isSafeInteger(item?.savedAt))
    throw new Error('Invalid deleted project.');
  const project = normalize(key,item.project);
  if (!('charts' in project || 'designs' in project || 'ways' in project || ('format' in project&&project.format==='colorwork-yoke'))) throw new Error('Expected a project.');
  return {savedAt:item.savedAt,project};
}
export function sameRecovery(a: RecordData | null | undefined, b: RecordData | null) {
  return !!a && !!b && 'motif' in a && 'motif' in b && a.key === b.key
    && canonical(a.motif) === canonical(b.motif);
}
export function titleOf(item: RecordData) {
  return 'motif' in item ? item.motif.name : item.name;
}

export function sourceKind(source: Exclude<RecordData,{motif:unknown}>):Kind {
  return 'charts' in source ? 'recolor' : 'designs' in source ? 'composer' : 'ways' in source || source.format==='colorwork-yoke' ? 'colorways' :
    source.format==='colorwork-yarn' ? 'yarn' : 'motif';
}

export function localCopy(item: RecordData) {
  const source = 'motif' in item ? item.motif : item;
  const kind = sourceKind(source);
  const value = {...source, id: crypto.randomUUID(), name: source.name + ' (local copy)'};
  return {kind, id: value.id, value};
}

// JSONB can return object keys in a different order. Array order is significant.
export function canonical(value: unknown) {
  return JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
}

export async function digest(data: string) {
  const bytes = new TextEncoder().encode(data);
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(sum, n => n.toString(16).padStart(2, '0')).join('');
}

export async function encode(value: RecordData | null, trash?: Trash) {
  const motif = value && ('motif' in value ? value.motif : 'rows' in value ? value : undefined);
  const image = motif?.sourceImage;
  let payload: Wire = {version: 1, data: value};
  if (trash && value === null) payload.trash = trash;
  if (image && motif) {
    const {sourceImage: _image, ...clean} = motif;
    const data = value && 'motif' in value ? {...value, motif: clean} : clean;
    payload = {version: 1, data, png: await digest(image)};
  }
  return {payload, image, hash: await digest(canonical(payload))};
}

export async function decode(key: Key, payload: Wire, download: (hash: string) => Promise<string>) {
  if (payload.version !== 1) throw new Error('Unknown cloud format.');
  if (payload.trash !== undefined && payload.data !== null) throw new Error('Unexpected deleted project.');
  if (payload.data === null && !payload.png) return null;
  const value = normalize(key, payload.data);
  if (payload.png) {
    const motif = 'motif' in value ? value.motif : 'rows' in value ? value : null;
    if (!motif || !/^[a-f0-9]{64}$/.test(payload.png)) throw new Error('Invalid PNG reference.');
    const image = await download(payload.png);
    if (await digest(image) !== payload.png) throw new Error('Incomplete PNG download.');
    motif.sourceImage = image;
  }
  return value;
}

export function reconcile(local: string | undefined, base: Base | undefined, remote?: Base) {
  if (!remote) return base ? 'missing' : local ? 'push' : 'same';
  if (local === remote.hash) return 'same';
  if (!local || local === base?.hash) return 'pull';
  if (remote.revision === base?.revision && remote.hash === base.hash) return 'push';
  return 'conflict';
}

export type Entry = Key & {value: RecordData | null; trash?: Trash};
