import { readMotif, type Motif } from './motif.ts';

export type Recovery = {
  kind: 'deleted' | 'previous';
  key: string;
  savedAt: number;
  motif: Motif;
};

// Colons are not valid in motif IDs. The recovery record and its original
// can share one IndexedDB transaction without migrating existing libraries.
export function recoveryEntry(motif: Motif, kind: Recovery['kind']): Recovery {
  const key = kind === 'deleted' ? 'deleted:' + crypto.randomUUID() : 'previous:' + motif.id;
  return { kind, key, motif, savedAt: Date.now() };
}

export function readLibrary(records: unknown[]) {
  const items: Motif[] = [];
  const recovery: Recovery[] = [];
  let unreadable = 0;
  for (const data of records) {
    try {
      const r = data as Recovery;
      if (r.kind === 'deleted' || r.kind === 'previous') {
        const motif = readMotif(r.motif);
        if (!Number.isSafeInteger(r.savedAt) || typeof r.key !== 'string' ||
          (r.kind === 'deleted' ? !/^deleted:[a-f0-9-]+$/.test(r.key) : r.key !== 'previous:' + motif.id)) throw new Error();
        recovery.push({ kind: r.kind, key: r.key, savedAt: r.savedAt, motif });
      } else items.push(readMotif(data));
    } catch { unreadable++; }
  }
  items.sort((a,b) => b.updatedAt - a.updatedAt);
  recovery.sort((a,b) => b.savedAt - a.savedAt);
  return { items, recovery, unreadable };
}

export function libraryBlob(items: Motif[]) {
  const header = JSON.stringify({ format: 'colorwork-motif-library', version: 1, exportedAt: Date.now() });
  const parts: BlobPart[] = [header.slice(0, -1), ',"motifs":['];
  items.forEach((m, i) => { if (i) parts.push(','); parts.push(JSON.stringify(m)); });
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

export function readArchive(input: unknown): Motif[] {
  const file = input as { format?: string; version?: number; motifs?: unknown[] };
  if (file?.format !== 'colorwork-motif-library' || file.version !== 1 || !Array.isArray(file.motifs) || !file.motifs.length)
    throw new Error('Choose a motif library JSON backup.');
  const ids = new Set<string>();
  return file.motifs.map(record => {
    if ((record as Motif)?.format !== 'colorwork-motif') throw new Error('Invalid library entry.');
    const m = readMotif(record);
    if (ids.has(m.id)) throw new Error('Duplicate motif ID in backup.');
    ids.add(m.id);
    return m;
  });
}

// Folder backups use individual native motif files. Validate the complete
// selection before offering a merge, even when the last file is damaged.
export async function readBackupFiles(files: File[]) {
  const motifs: unknown[] = [];
  for (const file of files) {
    const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (data?.format === 'colorwork-motif-library') {
      if (files.length > 1) throw new Error('Choose a single library backup.');
      return readArchive(data);
    }
    motifs.push(data);
  }
  return readArchive({ format: 'colorwork-motif-library', version: 1, motifs });
}

function sameArtwork(a: Motif, b: Motif) {
  return a.name === b.name && a.width === b.width && a.height === b.height && a.sourceImage === b.sourceImage
    && a.gauge.stitches === b.gauge.stitches && a.gauge.rows === b.gauge.rows
    && a.sourceGauge.stitches === b.sourceGauge.stitches && a.sourceGauge.rows === b.sourceGauge.rows
    && a.palette.length === b.palette.length && a.palette.every((color,i) => color === b.palette[i])
    && a.rows.every((row,i) => row === b.rows[i]);
}

export function sameRevision(a: Motif, b: Motif) {
  return a.id === b.id && a.updatedAt === b.updatedAt && sameArtwork(a,b);
}

export function restorePlan(current: Motif[], incoming: Motif[]) {
  const ids = new Map(current.map(m => [m.id, m]));
  const additions: Motif[] = [];
  let copies = 0;
  for (const m of incoming) {
    if (!ids.has(m.id)) additions.push(m);
    else if (!current.some(item => sameArtwork(item, m))) {
      additions.push({ ...m, id: crypto.randomUUID() });
      copies++;
    }
  }
  return { additions, copies, skipped: incoming.length - additions.length };
}

// Keep one pre-edit copy per motif. Refresh it before a large erase, too.
export function shouldProtect(old: Motif, next: Motif, firstEdit: boolean, canvasLoss?: number) {
  // Moving the origin can shift every pixel without erasing any of them.
  if (canvasLoss !== undefined && !firstEdit) return canvasLoss > 0;
  if (old.rows === next.rows && !firstEdit) return false;
  let filled = 0, erased = 0;
  for (let y = 0; y < old.height; y++) {
    const row = old.rows[y];
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '.') continue;
      filled++;
      if (next.rows[y]?.[x] === '.') erased++;
    }
  }
  return filled > 0 && (firstEdit || erased >= Math.max(1, filled / 4));
}
