import assert from 'node:assert/strict';
import test from 'node:test';
import { fromMotif } from '../src/knit.ts';
import { sequence } from '../src/knitSequence.ts';
import { defaultKeys, nextMarkerLeft, remoteKey, remoteKeys } from '../src/knitRemote.ts';

test('Remote settings keep the original row arrows until distinct keys are saved', () => {
  const saved = {marker:'PageDown',previous:'PageUp',next:'ArrowRight'};
  assert.deepEqual(remoteKeys(saved),saved);
  for (const raw of [null,{}, {...saved,marker:'ArrowRight'}, {...saved,next:'Escape'}, {...saved,previous:2}])
    assert.deepEqual(remoteKeys(raw),{marker:'Space',previous:'ArrowLeft',next:'ArrowRight'});
  assert.equal(remoteKey({key:' '}),defaultKeys.marker);
  assert.equal(remoteKey({key:'ArrowRight'}),defaultKeys.next);
  assert.equal(remoteKey({key:'ㅁ',code:'KeyA'}),'A');
  assert.equal(remoteKey({key:'a'}),'A');
  assert.equal(remoteKey({key:'PageUp'}),'PageUp');
  for (const e of [{key:'Tab'},{key:'Unidentified'},{key:'ArrowRight',metaKey:true},{key:'a',isComposing:true}])
    assert.equal(remoteKey(e),null);
});

test('Next marker follows the 48-pair guide after swipes and stops on its last group', () => {
  const line = '001000122233012213213313212213213310223331000100';
  const chart = fromMotif({name:'Sample',id:'m',rows:[line,'0'.repeat(48)],palette:['#000000','#FFFFFF','#ED999F','#708336']});
  Object.assign(chart.meta,{direction:'right',double:true});
  const {runs} = sequence(chart,1,true);
  const pitch = 60;
  let left = 0;
  for (const pairs of [8,18,28,38]) {
    left = nextMarkerLeft(runs,left,pitch);
    assert.equal(runs.slice(0,left/pitch).reduce((sum,r) => sum+r.count,0),pairs);
  }
  assert.equal(nextMarkerLeft(runs,left,pitch),null);
  assert.equal(nextMarkerLeft(runs,5*pitch-.3,pitch),nextMarkerLeft(runs,7*pitch,pitch));
  assert.equal(nextMarkerLeft(sequence(chart,0,true).runs,0,pitch),pitch);
  assert.equal(nextMarkerLeft(sequence(chart,1,false).runs,0,pitch),null);
});
