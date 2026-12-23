import test from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { backupArchive, planRestore, readBackup } from '../src/backupFormat.ts';
import { canonical, decode, encode, normalize, readTrash } from '../src/cloudFormat.ts';
import { createMotif, blankGrid } from '../src/motif.ts';
import { recoveryEntry } from '../src/motifRecovery.ts';
import { newProject, newLayer } from '../src/scarf.ts';
import { newProject as recolor } from '../src/model.ts';

function sample() {
  const m = createMotif(blankGrid(5,4),'별 / snow');
  m.sourceImage = 'data:image/png;base64,AQID';
  const saved = recoveryEntry(m,'previous');
  const removed = recoveryEntry(m,'deleted');
  const scarf = newProject('free');
  scarf.designs[0].layers = [newLayer(m,2,3)];
  const project = recolor();
  const keys = {kind:'recolor',id:project.id};
  return [
    {kind:'motif',id:m.id,value:m},
    {kind:'recovery',id:saved.key,value:saved},
    {kind:'recovery',id:removed.key,value:removed},
    {kind:'composer',id:scarf.id,value:scarf},
    {...keys,value:normalize(keys,project)},
  ];
}
const json = value => strToU8(JSON.stringify(value));
const zip = entries => new Blob([zipSync(entries)]);

test('all four types round-trip as independent JSON including PNG and both kinds of recovery',async () => {
  const entries = sample();
  const loaded = await readBackup(await backupArchive(entries));
  assert.equal(canonical(loaded),canonical(entries));
  assert.equal(planRestore(entries,loaded).identical,5);
  assert.equal(planRestore([],loaded).additions.length,5);
});

test('4F ZIP uses the file number and the manifest to reconstruct a previous snapshot',async () => {
  const [motif,recovery] = sample();
  const files = {
    'manifest.json':json([{kind:'motif',id:motif.id},{kind:'recovery',id:recovery.id,savedAt:recovery.value.savedAt}]),
    'recovery/2-test.motif.json':json(motif.value),
    'motif/1-test.motif.json':json(motif.value),
  };
  assert.equal(canonical(await readBackup(zip(files))),canonical([motif,recovery]));
  await assert.rejects(readBackup(zip({...files,'recovery/2-test.motif.json':json({...motif.value,rows:[]})})));
  await assert.rejects(readBackup(zip({...files,'motif/1-duplicate.motif.json':json(motif.value)})));
  delete files['motif/1-test.motif.json'];
  await assert.rejects(readBackup(zip(files)));
});

test('rejects a modified document even when the updated JSON is still valid',async () => {
  const entries = sample();
  const files = unzipSync(new Uint8Array(await (await backupArchive(entries)).arrayBuffer()));
  const name = Object.keys(files).find(key => key.startsWith('motif/'));
  files[name] = json({...entries[0].value,name:'modified'});
  await assert.rejects(readBackup(zip(files)));
  await assert.rejects(readBackup(new Blob(['bad'])));
});

test('copy, skip and repeat preserve the live motif and relink only newly restored designs',() => {
  const incoming = sample();
  const [m] = incoming;
  const existing = [{...m,value:{...m.value,name:'Keep me'}}];
  const plan = planRestore(existing,incoming);
  assert.equal(plan.copies,1);
  const [copy,previous,deleted,composer] = plan.additions;
  assert.notEqual(copy.id,m.id);
  assert.equal(previous.id,'previous:'+copy.id);
  assert.equal(previous.value.motif.id,copy.id);
  assert.equal(deleted.value.motif.id,m.id);
  assert.equal(composer.value.designs[0].layers[0].source.id,copy.id);
  assert.equal(incoming[3].value.designs[0].layers[0].source.id,m.id);
  assert.equal(existing[0].value.name,'Keep me');
  assert.equal(planRestore([...existing,...plan.additions],incoming).additions.length,0);
  const skip = planRestore(existing,incoming,new Set(['motif:'+m.id]));
  assert.equal(skip.additions.length,4);
  assert.equal(skip.additions.find(e=>e.kind==='composer').value.designs[0].layers[0].source.id,m.id);
});

test('deleted projects survive cloud and ZIP round-trips without deleting a conflicting live project',async () => {
  for (const item of sample().slice(3)) {
    const trash = readTrash(item,{project:item.value,savedAt:120});
    const {payload,hash} = await encode(null,trash);
    assert.equal(await decode(item,payload,async()=>assert.fail()),null);
    assert.equal((await encode(null,readTrash(item,payload.trash))).hash,hash);
    const archived = await readBackup(await backupArchive([{...item,value:null,trash}]));
    assert.equal(canonical(archived[0].trash),canonical(trash));
    const plan = planRestore([item],archived);
    assert.equal(plan.copies,1);
    assert.notEqual(plan.additions[0].id,item.id);
    assert(plan.additions[0].value);
    assert.throws(()=>readTrash({...item,id:'wrong'},trash));
  }
  assert.equal(await decode(sample()[0],{version:1,data:null},async()=>assert.fail()),null);
});
