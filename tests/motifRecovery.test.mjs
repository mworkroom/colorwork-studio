import assert from 'node:assert/strict';
import test from 'node:test';
import { createMotif } from '../src/motif.ts';
import { libraryBlob, readArchive, readBackupFiles, readLibrary, recoveryEntry, restorePlan, sameRevision, shouldProtect } from '../src/motifRecovery.ts';

function example() {
  const motif = createMotif({width:3,height:2,palette:['#1A1234','#FFFFFF'],rows:['.01','01.']}, 'Moon');
  return {...motif, gauge:{stitches:18,rows:22}, sourceImage:'data:image/png;base64,AAAA'};
}

test('legacy records coexist with safety copies and trash without exposing them as motifs', () => {
  const m = example(), other = example();
  const prior = recoveryEntry(m,'previous'), deleted = recoveryEntry(other,'deleted');
  assert.equal(prior.key,recoveryEntry(m,'previous').key);
  assert.notEqual(deleted.key,recoveryEntry(other,'deleted').key);
  const result = readLibrary([prior,deleted,m,null,{...deleted,key:m.id}]);
  assert.deepEqual(result.items,[m]);
  assert.equal(result.unreadable,2);
  assert.equal(result.recovery.length,2);
  assert(result.recovery.every(r=>r.key.includes(':')));
});

test('single safety copy covers reopening and destructive erases but skips empty grids', () => {
  const m = example();
  const next = {...m,name:'New moon'};
  assert(shouldProtect(m,next,true));
  assert(!shouldProtect(m,next,false));
  assert(shouldProtect(m,{...m,rows:['.0.','01.']},false));
  assert(!shouldProtect({...m,rows:['...','...']},m,true));
  assert(!sameRevision(m,next));
  assert(!sameRevision(m,{...m,updatedAt:m.updatedAt+1}));
});

test('canvas crop protects even one lost cell while moving artwork into new space is safe', () => {
  const m = { ...example(), rows:['011','01.'] };
  assert(shouldProtect(m,{...m,rows:['11.','1..']},false,2));
  assert(shouldProtect(m,{...m,width:2,rows:['01','01']},false,1));
  const padded = { ...m, width: 5, rows:['..011','..01.'] };
  assert(!shouldProtect(m,padded,false,0));
  assert(shouldProtect(m,padded,true,0));
});

test('portable backup restores all motifs with original IDs, gauge, transparency and attached PNG', async () => {
  const items = [example(),example()];
  const data = JSON.parse(await libraryBlob(items).text());
  const parsed = readArchive(data);
  assert.deepEqual(parsed,items);
  assert.deepEqual(restorePlan([],parsed),{ additions:items, copies:0, skipped:0 });
  assert.deepEqual(restorePlan(items,parsed),{ additions:[], copies:0, skipped:2 });
  for (const invalid of [null,{}, {...data,version:2},{...data,motifs:[items[0],items[0]]},
    {...data,motifs:[items[0],{...items[1],rows:['xxx']}] }]) assert.throws(()=>readArchive(invalid));
});

test('conflicts retain changed work, do not replace its ID and are idempotent on retry', () => {
  const old = example();
  const fresh = {...old, rows:['.10','01.']};
  const {additions,copies} = restorePlan([fresh],[old]);
  assert.equal(copies,1);
  assert.notEqual(additions[0].id,old.id);
  assert.deepEqual(additions[0].rows,old.rows);
  assert.equal(restorePlan([fresh,...additions],[old]).skipped,1);
  assert.equal(restorePlan([old],[{...old,updatedAt:old.updatedAt+1}]).skipped,1);
  for (const update of [{name:'Renamed'}, {sourceImage:undefined},{palette:['#abcdef','#ffffff']},{gauge:{stitches:10,rows:12}}])
    assert.equal(restorePlan([old],[{...old,...update}]).copies,1);
});

test('folder selection must be valid as a whole and cannot mix history with the same ID', async () => {
  const items = [example(),example()];
  const files = items.map(m => new Blob([JSON.stringify(m)]));
  assert.deepEqual(await readBackupFiles(files),items);
  assert.deepEqual(await readBackupFiles([libraryBlob(items)]),items);
  await assert.rejects(readBackupFiles([...files,files[0]]));
  await assert.rejects(readBackupFiles([...files,new Blob(['{'])]));
  await assert.rejects(readBackupFiles([...files,libraryBlob(items)]));
});
