import test from 'node:test';
import assert from 'node:assert/strict';
import { followRow, markerDefaults, rowLayout, snapMarker, viewOptions } from '../src/knitView.ts';

test('Fixed highlight holds the same screen position for every row including both ends', () => {
  for (const [height,cover,unit,count] of [[708,137,44,30],[600,380,80,1],[900,160,18,836],[640,210,8,4096]]) {
    const l = rowLayout(height,cover,unit,count,true);
    const max = l.top+count*unit+l.bottom-height;
    let scroll = 0;
    for (let i=count-1;i>=0;i--) {
      scroll = followRow(l,i,unit,scroll,true);
      assert.ok(scroll >= 0 && scroll <= max);
      assert.equal(l.top+i*unit-scroll,l.anchor);
      assert.ok(l.anchor+unit<=height-cover);
    }
    assert.equal(followRow(l,0,unit,400,true),l.top-l.anchor);
  }
});

test('Moving highlight preserves manual scroll until a row reaches a marker handle or the guide', () => {
  const l = rowLayout(700,185,24,300,false);
  const top = l.top+90*24;
  assert.equal(followRow(l,96,24,top,false),top);
  for (const y of [0,90,91,111,299]) {
    const scroll = Math.min(l.top+300*24+l.bottom-700,followRow(l,y,24,top,false));
    const pos = l.top+24*y-scroll;
    assert.ok(pos>=32 && pos+24<=l.safe);
  }
});

test('Marker edges enclose the inclusive repeat and snap without crossing or changing the original', () => {
  const repeat = {left:2,right:11,top:0,bottom:9};
  const lines = markerDefaults(20,repeat,2);
  assert.deepEqual(lines,[2,12]);
  assert.deepEqual(snapMarker(lines,0,5.6,20),[6,12]);
  assert.deepEqual(snapMarker(lines,0,13,20),[11,12]);
  assert.deepEqual(snapMarker(lines,1,1,20),[2,3]);
  assert.deepEqual(snapMarker(lines,1,22,20),[2,20]);
  assert.deepEqual(markerDefaults(20,null,0),[]);
  assert.deepEqual(markerDefaults(20,null,1),[10]);
  assert.deepEqual(markerDefaults(1,null,2),[0,1]);
  assert.deepEqual(lines,[2,12]);
});

test('Remember per-chart controls and discard invalid marker boundaries after a resize', () => {
  const saved = {pen:'Mint',markers:[3,12],fixed:true,lift:.2,collapsed:false,zoom:'fit',repeats:12,markerInterval:5,doubleGuide:'Expanded'};
  assert.deepEqual(viewOptions(saved,20),saved);
  assert.deepEqual(viewOptions(saved,10).markers,[]);
  assert.deepEqual(viewOptions({pen:'bad',markers:[2,2],lift:NaN,zoom:Infinity},10),viewOptions(null,10));
  assert.equal(viewOptions({lift:1},10).lift,.48);
});

test('Migrate physical marker settings without moving them and default the double guide to Auto', () => {
  for (const [raw,n] of [[null,0],[{markEveryTen:true},10],[{markEveryTen:false},0],[{markEveryTen:'true'},0],
    [{markerInterval:0,markEveryTen:true},0],[{markerInterval:5},5],[{markerInterval:10},10],[{markerInterval:7},0]]) {
    const v=viewOptions(raw,48);
    assert.equal(v.markerInterval,n);
    assert.equal(v.doubleGuide,'Auto');
    assert.deepEqual(viewOptions(v,48),v);
  }
  assert.equal(viewOptions({doubleGuide:'Combined'},48).doubleGuide,'Combined');
  assert.equal(viewOptions({doubleGuide:'bad'},48).doubleGuide,'Auto');
});
