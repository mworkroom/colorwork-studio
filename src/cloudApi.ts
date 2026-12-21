import { supabase } from './auth';
import { kinds, keyOf, type Key, type Row, type Wire } from './cloudFormat';

export type Head = Key & { revision: number };

export function cloudApi(owner: string, signal: AbortSignal) {
  const client = supabase!;
  const table = () => client.from('colorwork_documents');
  const bucket = client.storage.from('colorwork-motifs');
  const path = (hash: string) => owner + '/' + hash + '.png';
  const timeout = () => AbortSignal.any([signal, AbortSignal.timeout(25000)]);
  async function list() {
    const items = new Map<string, Head>();
    for (let offset = 0; ; ) {
      const {data, error, count} = await table().select('kind,id,revision', {count:'exact'})
        .eq('owner_id',owner).in('kind',kinds).order('kind').order('id')
        .range(offset,offset+499).abortSignal(timeout());
      if (error) throw error;
      for (const row of data) items.set(keyOf(row),row);
      offset += data.length;
      if (count === null || offset >= count) break;
      if (!data.length) throw new Error('Incomplete cloud list.');
    }
    return items;
  }
  async function read({kind,id}: Key): Promise<Row | null> {
    const {data,error} = await table().select('kind,id,revision,payload')
      .eq('owner_id',owner).eq('kind',kind).eq('id',id).abortSignal(timeout()).maybeSingle();
    if (error) throw error;
    return data;
  }
  async function write({kind,id}: Key, revision: number, payload: Wire): Promise<Row | null> {
    const query = revision
      ? table().update({payload, revision:revision+1, updated_at:new Date().toISOString()})
        .eq('owner_id',owner).eq('kind',kind).eq('id',id).eq('revision',revision)
      : table().insert({owner_id:owner, kind,id,payload});
    const {data,error} = await query.select('kind,id,revision,payload').abortSignal(timeout()).maybeSingle();
    if (error?.code === '23505') return null;
    if (error) throw error;
    return data;
  }
  async function download(hash: string) {
    const {data,error} = await bucket.download(path(hash), {}, {signal:timeout()});
    if (error) throw error;
    return new Promise<string>((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(data.slice(0,data.size,'image/png'));
    });
  }
  async function upload(hash: string, image: string) {
    const raw = atob(image.split(',')[1]);
    const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
    const {error} = await bucket.upload(path(hash), bytes, {contentType:'image/png',upsert:false});
    // Immutable object names let a retry reuse a previously completed upload.
    if (error && !['Duplicate','KeyAlreadyExists','ResourceAlreadyExists'].includes(error.name)
      && !('statusCode' in error && String(error.statusCode) === '409')) throw error;
  }
  return { list, read, write, download, upload };
}
export type CloudApi = ReturnType<typeof cloudApi>;
