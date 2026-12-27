// Load with the signed-in studio so a lost connection cannot prevent a restore.
import { strToU8, unzipSync, zipSync } from 'fflate';
import { canonical, digest, kinds, keyOf, normalize, readTrash, sameRecovery, sourceKind, titleOf, type Entry, type Kind, type RecordData } from './cloudFormat.ts';

export const maxArchiveBytes = 512 * 1024 * 1024;
const extension = (kind: Kind,format:unknown) => kind==='colorways'&&format==='colorwork-yoke'?'yoke':
  kind === 'recolor' ? 'colorwork' : kind === 'composer' ? 'scarf' :
  kind === 'colorways' || kind === 'yarn' ? kind : 'motif';
const invalid = () => new Error('Invalid or incomplete Colorwork backup.');
const tooLarge = () => new Error('This backup exceeds the 512 MB unpacked limit.');

export function contents(entry: Entry) {
  const item = entry.value ?? entry.trash?.project;
  if (!item) throw invalid();
  return item;
}

export async function backupArchive(entries: Entry[]) {
  const files: Record<string,Uint8Array> = {};
  const manifest: (Pick<Entry,'kind'|'id'> & {file:string;hash:string;deleted:boolean;savedAt?:number})[] = [];
  let bytes = 0;
  for (const entry of entries) {
    const {kind,id,trash} = entry;
    const value = contents(entry);
    const item = 'motif' in value ? value.motif : value;
    const name = Array.from(item.name.replace(/[^\p{L}\p{N} _-]/gu,'_')).slice(0,65).join('');
    const file = (trash ? 'deleted' : kind) + '/' + (manifest.length+1) + '-' + name + '.' + extension(kind,'format' in item?item.format:null) + '.json';
    const json = JSON.stringify(item);
    files[file] = strToU8(json);
    bytes += files[file].length;
    if (bytes > maxArchiveBytes) throw tooLarge();
    const savedAt = 'motif' in value ? value.savedAt : trash?.savedAt;
    const meta = {kind,id,file,savedAt,deleted:!!trash};
    manifest.push({...meta,hash:await digest(canonical(meta) + json)});
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest));
  if (bytes + files['manifest.json'].length > maxArchiveBytes || manifest.length >= 65534) throw tooLarge();
  return new Blob([zipSync(files,{level:1}) as Uint8Array<ArrayBuffer>], {type:'application/zip'});
}

// The original 4F ZIP lists records in numbered file order. New ZIPs also
// bind each file to its recovery metadata and contents with a checksum.
export async function readBackup(file: Blob): Promise<Entry[]> {
  if (file.size < 22 || file.size > maxArchiveBytes + 8*1024*1024) throw invalid();
  const paths = new Map<number,string>();
  const sizes = new Map<string,number>();
  let bytes = 0;
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:({name,originalSize,size,compression}) => {
    if (sizes.has(name) || (compression === 0 && size !== originalSize)) throw invalid();
    bytes += originalSize;
    if (bytes > maxArchiveBytes) throw tooLarge();
    if (name !== 'manifest.json') {
      const match = /^(?:motif|composer|recolor|recovery|colorways|yarn|deleted)\/([1-9]\d*)-[^/\\]*\.(?:motif|colorwork|scarf|colorways|yoke|yarn)\.json$/.exec(name);
      if (!match || paths.has(+match[1])) throw invalid();
      paths.set(+match[1],name);
    }
    sizes.set(name,originalSize);
    return true;
  }});
  const decoder = new TextDecoder('utf-8',{fatal:true});
  function read(path: string) {
    if (!files[path] || files[path].length !== sizes.get(path)) throw invalid();
    return decoder.decode(files[path]);
  }
  const manifest = JSON.parse(read('manifest.json'));
  if (!Array.isArray(manifest) || !manifest.length || paths.size !== manifest.length) throw invalid();
  const result: Entry[] = [];
  const seen = new Set<string>();
  for (const [i,meta] of manifest.entries()) {
    const path = paths.get(i+1);
    const {kind,id,file,savedAt,deleted,hash} = meta;
    const key = {kind,id};
    if (!path || !kinds.includes(kind) || typeof id !== 'string' || seen.has(keyOf(key)) ||
        !path.startsWith((deleted ? 'deleted' : kind) + '/')) throw invalid();
    seen.add(keyOf(key));
    const json = read(path);
    if (file !== undefined || hash !== undefined || deleted !== undefined) {
      if (path !== file || typeof deleted !== 'boolean' ||
          hash !== await digest(canonical({kind,id,file,savedAt,deleted}) + json)) throw invalid();
    }
    const raw = JSON.parse(json);
    if(!path.endsWith('.'+extension(kind,raw?.format)+'.json'))throw invalid();
    if ((kind === 'motif' || kind === 'recovery') && raw?.format !== 'colorwork-motif') throw invalid();
    if (deleted) {
      result.push({...key,value:null,trash:readTrash(key,{savedAt,project:raw})});
    } else {
      const data = kind === 'recovery' ? {kind:id.split(':')[0],key:id,savedAt,motif:raw} : raw;
      result.push({...key,value:normalize(key,data)});
    }
  }
  return result;
}

export type RestorePlan = {
  additions: Entry[];
  conflicts: {key:string; title:string; kind:Kind}[];
  identical: number;
  copies: number;
};

function copyOf(value: RecordData): Entry {
  const item = 'motif' in value ? value.motif : value;
  const kind = sourceKind(item);
  const id = crypto.randomUUID();
  return {kind,id,value:{...item,id,name:item.name + ' (backup copy)'}};
}

function signature(entry: Entry) {
  const value = entry.value;
  return value && !('motif' in value) ? canonical({...value,id:undefined}) : undefined;
}

// Process motifs before their dependent snapshots. Only incoming records are
// relinked. The user's live designs and their embedded pixels stay untouched.
export function planRestore(current: Entry[], incoming: Entry[], skip = new Set<string>()): RestorePlan {
  const existing = new Map(current.map(entry => [keyOf(entry),entry]));
  const priorCopies = new Map<string,string>();
  for (const entry of current) {
    if (!titleOf(contents(entry)).endsWith(' (backup copy)')) continue;
    const key = signature(entry);
    if (key) priorCopies.set(key,entry.id);
  }
  const result: RestorePlan = {additions:[],conflicts:[],identical:0,copies:0};
  const relink = new Map<string,string>();
  const ordered = [...incoming.filter(e => e.kind === 'motif'),...incoming.filter(e => e.kind !== 'motif')];
  for (const source of ordered) {
    let entry = source;
    if (relink.size && source.kind === 'recovery' && source.value && 'motif' in source.value) {
      const item = source.value;
      const linked = relink.get(item.motif.id);
      if (linked && item.kind === 'previous') {
        const id = 'previous:' + linked;
        entry = {...source,id,value:{...item,key:id,motif:{...item.motif,id:linked}}};
      }
    }
    if (relink.size && source.kind === 'composer') {
      entry = structuredClone(source);
      const project = contents(entry);
      if ('designs' in project) for (const design of project.designs) for (const layer of design.layers)
        layer.source.id = relink.get(layer.source.id) ?? layer.source.id;
    }
    const prior = existing.get(keyOf(entry));
    if (!prior) { result.additions.push(entry); continue; }
    if (canonical(prior) === canonical(entry) || sameRecovery(prior.value,entry.value)) {
      result.identical++;
      continue;
    }
    const copy = copyOf(contents(entry));
    const knownId = priorCopies.get(signature(copy)!);
    if (knownId) {
      if (entry.kind === 'motif') relink.set(entry.id,knownId);
      result.identical++;
      continue;
    }
    result.conflicts.push({key:keyOf(source),title:titleOf(contents(entry)),kind:entry.kind});
    if (skip.has(keyOf(source))) continue;
    if (entry.kind === 'motif') relink.set(entry.id,copy.id);
    result.copies++;
    result.additions.push(copy);
  }
  return result;
}
