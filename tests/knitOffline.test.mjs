import test from 'node:test';
import assert from 'node:assert/strict';
import { fromMotif } from '../src/knit.ts';
import { deviceRow, reconcile, stageRow, validDevice } from '../src/knitOffline.ts';

const {meta} = fromMotif({id:'a',name:'Scarf',rows:Array(50).fill('0'),palette:['#ABCDEF']});
function cloud(row,positionRevision=1) {
  return {id:'copy',meta,revision:2,positionRevision,position:{row,chartRevision:2,openedAt:100}};
}
const base = {...cloud(21),ticket:'start'};
const queued = stageRow(stageRow(base,22,200,'one'),23,300,'two');

test('A cold offline restart restores 23, retaining only the last row and the server baseline',()=>{
  const local = JSON.parse(JSON.stringify(queued));
  assert.ok(validDevice(local));
  assert.equal(deviceRow(local),23);
  assert.deepEqual(reconcile(local,cloud(21)),queued);
  assert.equal(queued.position.row,21);
  assert.equal(reconcile(queued,cloud(23,2)).pending,undefined);
  assert.equal(deviceRow(reconcile(base,cloud(17,2))),17);
});

test('Positions edited on both devices need a choice unless the other device stayed on the same row',()=>{
  assert.equal(reconcile(queued,cloud(19,2)),'conflict');
  const retry = reconcile(queued,cloud(21,2));
  assert.equal(retry.positionRevision,2);
  assert.equal(deviceRow(retry),23);
  const opened = stageRow(base,21,250,'open');
  assert.equal(deviceRow(reconcile(opened,cloud(19,2))),19);
});

test('A lost acknowledgement cannot overwrite the next local move',()=>{
  const sent = {...queued,sending:queued.pending};
  const newer = stageRow(sent,24,400,'three');
  const retry = reconcile(newer,{...cloud(23,2),position:sent.sending});
  assert.equal(retry.positionRevision,2);
  assert.equal(deviceRow(retry),24);
  assert.equal(reconcile(newer,cloud(23,2)),'conflict');
  assert.equal(reconcile(retry,cloud(21,1)),retry);
});

test('Replacing or removing a chart invalidates its grid without silently deleting a pending row',()=>{
  for (const other of [undefined,{...cloud(21),revision:3}]) {
    assert.equal(reconcile(base,other),undefined);
    assert.equal(reconcile(queued,other),'conflict');
  }
});

test('Reject corrupt or mismatched device rows and preserve non-consecutive row numbering',()=>{
  const odd = {...base,meta:{...meta,first:1,step:2}};
  assert.throws(()=>stageRow(odd,22,300,'bad'));
  assert.ok(validDevice(stageRow(odd,23,300,'good')));
  for (const pending of [{...queued.pending,row:0},{...queued.pending,chartRevision:1},{...queued.pending,openedAt:NaN}])
    assert.equal(validDevice({...queued,pending}),false);
});
