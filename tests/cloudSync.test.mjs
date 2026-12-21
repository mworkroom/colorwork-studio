import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { encode, decode, digest, canonical, reconcile, localCopy, normalize, sameRecovery } from '../src/cloudFormat.ts';
import { backupArchive } from '../src/cloudLocal.ts';
import { blankGrid, createMotif, readMotif } from '../src/motif.ts';
import { newProject as recolor } from '../src/model.ts';
import { readProject } from '../src/projectFormat.ts';
import { newProject as scarf, readScarf } from '../src/scarf.ts';
import { recoveryEntry } from '../src/motifRecovery.ts';

function sample() {
  const motif = createMotif(blankGrid(5,3),'눈꽃');
  motif.rows[1] = '00100';
  motif.sourceImage = 'data:image/png;base64,AQID';
  return motif;
}

test('first sync never overwrites matching IDs with different content', () => {
  const remote = {hash:'new',revision:2};
  assert.equal(reconcile('local',undefined,undefined),'push');
  assert.equal(reconcile(undefined,undefined,remote),'pull');
  assert.equal(reconcile('new',undefined,remote),'same');
  assert.equal(reconcile('old',undefined,remote),'conflict');
});

test('three-way sync compares data and revision, including retries, explicit deletes and lost browser records', () => {
  const base = {hash:'old',revision:3};
  const remote = {hash:'other',revision:4};
  assert.equal(reconcile('new',base,base),'push');
  assert.equal(reconcile(undefined,base,base),'pull');
  assert.equal(reconcile('old',base,remote),'pull');
  assert.equal(reconcile('other',base,remote),'same');
  assert.equal(reconcile('local',base,remote),'conflict');
  assert.equal(reconcile('tombstone',base,base),'push');
  assert.equal(reconcile('tombstone',base,remote),'conflict');
  assert.equal(reconcile('local',base,{hash:'old',revision:5}),'conflict');
  assert.equal(reconcile('local',base,undefined),'missing');
});

test('JSONB key order does not trigger a false conflict and pixel order is preserved', async () => {
  const original = sample();
  const {payload,hash} = await encode(original);
  const reordered = {...payload,data:Object.fromEntries(Object.entries(payload.data).reverse())};
  assert.equal(await digest(canonical(reordered)),hash);
  reordered.data.rows[0] = '00000';
  assert.notEqual(await digest(canonical(reordered)),hash);
});

test('PNG is referenced outside both records and validated before recovery', async () => {
  const motif = sample();
  const entry = recoveryEntry(motif,'previous');
  const {payload,image} = await encode(entry);
  assert.equal(payload.png,(await encode(motif)).payload.png);
  assert(!JSON.stringify(payload).includes('base64'));
  const key = {kind:'recovery',id:entry.key};
  assert.deepEqual(await decode(key,payload,async () => image),entry);
  await assert.rejects(decode(key,payload,async () => image + 'broken'));
  await assert.rejects(decode({...key,id:'previous:other'},payload,async () => image));
  await assert.rejects(decode(key,{...payload,version:2},async () => image));
  assert.equal(await decode(key,(await encode(null)).payload,async () => assert.fail()),null);
});

test('conflicting recovery, Composer and Recolor documents can open separately with internal IDs intact', () => {
  const motif = sample();
  const copy = localCopy(recoveryEntry(motif,'previous'));
  assert.equal(copy.kind,'motif');
  assert.notEqual(copy.id,motif.id);
  assert.equal(readMotif(copy.value).sourceImage,motif.sourceImage);
  const project = scarf('free');
  const design = localCopy(project);
  assert.notEqual(design.id,project.id);
  assert.equal(readScarf(design.value).activeId,project.activeId);
  const p = recolor();
  const next = localCopy(normalize({kind:'recolor',id:p.id},p));
  assert.notEqual(next.id,p.id);
  assert.equal(readProject(next.value).id,next.id);
});

test('independent first edits of the same motif do not duplicate an identical pre-edit snapshot', () => {
  const a = recoveryEntry(sample(),'previous');
  const b = {...a,savedAt:a.savedAt+500};
  assert(sameRecovery(a,b));
  assert(!sameRecovery(a,{...b,motif:{...a.motif,name:'different'}}));
  assert(!sameRecovery(null,b));
});

test('initial ZIP contains independent importable files, including the recovery PNG', async () => {
  const motif = sample();
  const entry = recoveryEntry(motif,'deleted');
  const s = scarf('scarf'), p = recolor();
  const files = [
    {kind:'motif',id:motif.id,value:motif},
    {kind:'recovery',id:entry.key,value:entry},
    {kind:'recolor',id:p.id,value:normalize({kind:'recolor',id:p.id},p)},
    {kind:'composer',id:s.id,value:s},
  ];
  const archive = await backupArchive(files);
  const contents = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  const read = prefix => JSON.parse(strFromU8(contents[Object.keys(contents).find(key => key.startsWith(prefix))]));
  assert.equal(read('manifest').length,4);
  assert.equal(readMotif(read('motif/')).id,motif.id);
  assert.equal(readMotif(read('recovery/')).sourceImage,motif.sourceImage);
  assert.equal(readScarf(read('composer/')).id,s.id);
  assert.equal(readProject(read('recolor/')).id,p.id);
});
