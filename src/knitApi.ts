import { supabase } from './auth';
import { readKnit, validMeta, type KnitChart, type KnitItem, type Position } from './knit';
import { KnitConflict, knitShelf } from './knitShelf';
export { KnitConflict };

// Knit copies have an explicit lifecycle, separate from the editor auto-save loop.
// Selecting just the metadata avoids downloading all the full-size grids on iPad.
export function knitApi(owner:string) {
  const table = () => supabase!.from('colorwork_documents');
  const timeout = () => AbortSignal.timeout(25000);
  async function list(kind:'knit'|'position') {
    const rows: {id:string;revision:number;meta?:KnitChart['meta'];payload?:Position}[] = [];
    for (let offset=0; ; ) {
      const fields = kind === 'knit' ? 'id,revision,meta:payload->meta' : 'id,revision,payload';
      const {data,error,count} = await table().select(fields,{count:'exact'}).eq('owner_id',owner)
        .eq('kind',kind).order('id').range(offset,offset+199).abortSignal(timeout());
      if (error) throw error;
      rows.push(...data);
      offset += data.length;
      if (count === null || offset >= count) return rows;
      if (!data.length) throw new Error('Incomplete Knit list.');
    }
  }
  async function library():Promise<KnitItem[]> {
    const [charts,progress] = await Promise.all([list('knit'),list('position')]);
    const positions = new Map(progress.map(p => [p.id,p]));
    return charts.map(({id,revision,meta}) => {
      if (!meta || !validMeta(meta)) throw new Error('Unsupported Knit chart.');
      const saved = positions.get(id);
      return {id,revision,meta,position:saved?.payload,positionRevision:saved?.revision ?? 0};
    }).sort((a,b) => b.meta.sentAt-a.meta.sentAt);
  }
  async function open(item:KnitItem) {
    const {data,error} = await table().select('payload').eq('owner_id',owner).eq('kind','knit')
      .eq('id',item.id).eq('revision',item.revision).abortSignal(timeout()).maybeSingle();
    if (error) throw error;
    if (!data) throw new KnitConflict();
    return readKnit(data.payload);
  }
  async function write(kind:'knit'|'position',id:string,revision:number,payload:KnitChart|Position) {
    const query = revision
      ? table().update({payload,revision:revision+1,updated_at:new Date().toISOString()})
        .eq('owner_id',owner).eq('kind',kind).eq('id',id).eq('revision',revision)
      : table().insert({owner_id:owner,kind,id,payload});
    const {data,error} = await query.select('revision').abortSignal(timeout()).maybeSingle();
    if (error?.code === '23505') throw new KnitConflict();
    if (error) throw error;
    if (data?.revision !== revision+1) throw new KnitConflict();
    return data.revision as number;
  }
  // The other document may have changed while a chart or replacement dialog was open.
  async function checkRevision(kind:'knit'|'position',id:string,revision:number) {
    const {data,error} = await table().select('revision').eq('owner_id',owner).eq('kind',kind)
      .eq('id',id).abortSignal(timeout()).maybeSingle();
    if (error) throw error;
    if ((data?.revision ?? 0) !== revision) throw new KnitConflict();
  }
  async function send(chart:KnitChart,id:string,previous?:KnitItem) {
    if (shelf.snapshot().cached.get(id)?.pending) throw new KnitConflict();
    if (previous && (previous.id !== id || previous.meta.sourceKey !== chart.meta.sourceKey)) throw new KnitConflict();
    if (previous) await checkRevision('position',id,previous.positionRevision);
    await write('knit',id,previous?.revision ?? 0,readKnit(chart));
  }
  async function move(item:KnitItem,position:Position) {
    await checkRevision('knit',item.id,item.revision);
    const positionRevision = await write('position',item.id,item.positionRevision,position);
    return {...item,position,positionRevision};
  }
  async function remove(item:KnitItem) {
    if (shelf.snapshot().cached.get(item.id)?.pending) throw new KnitConflict();
    const {data,error} = await table().delete().eq('owner_id',owner).eq('kind','knit')
      .eq('id',item.id).eq('revision',item.revision).select('id').abortSignal(timeout()).maybeSingle();
    if (error) throw error;
    if (!data) throw new KnitConflict();
    await shelf.forget(item.id);
    const result = await table().delete().eq('owner_id',owner).eq('kind','position').eq('id',item.id).abortSignal(timeout());
    return !result.error;
  }
  const shelf = knitShelf(owner,{library,open,move});
  return {library,send,remove,shelf};
}
export type KnitApi = ReturnType<typeof knitApi>;
