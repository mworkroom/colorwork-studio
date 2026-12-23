import assert from 'node:assert/strict';
import test from 'node:test';
import { fromComposer, fromMotif, knitCount, NO_STITCH } from '../src/knit.ts';
import { createMotif, blankGrid } from '../src/motif.ts';
import { newLayer, newProject } from '../src/scarf.ts';
import { sequence, readsFromRight, yarnInk } from '../src/knitSequence.ts';
import { validRepeats, viewOptions } from '../src/knitView.ts';

function chart(...rows) {
  return fromMotif({rows,name:'Yoke',id:'a',palette:['#ffffff','#000000','#017271','#FFFFFF']});
}

test('Yoke reads just one set from the right, without merging the two white ends', () => {
  const yoke = chart('220001111111100111000022');
  yoke.repeat = {left:2,right:21,top:0,bottom:0};
  const {inBox,runs,stitches} = sequence(yoke,0);
  assert.ok(inBox);
  assert.deepEqual(runs.map(r=>r.count),[4,3,2,8,3]);
  assert.deepEqual(runs.map(r=>r.color),['#FFFFFF','#000000','#FFFFFF','#000000','#FFFFFF']);
  assert.equal(stitches,20);
  assert.equal(stitches*12,240);
});

test('Flat work alternates by actual grid row, even with a step of two and non-default numbering', () => {
  const flat = chart('1200','1200','1200');
  Object.assign(flat.meta,{first:21,step:2,direction:'right'});
  const colors = n => sequence(flat,n).runs.map(r=>r.color);
  assert.deepEqual(colors(0),['#FFFFFF','#017271','#000000']);
  assert.deepEqual(colors(1),['#000000','#017271','#FFFFFF']);
  assert.deepEqual(colors(2),colors(0));
  flat.meta.direction = 'left';
  assert.equal(colors(0)[0],'#000000');
  assert.equal(colors(1)[0],'#FFFFFF');
  assert.ok(readsFromRight('round',1));
  assert.equal(readsFromRight('left',0),false);
});

test('Only rows inside the inclusive vertical repeat range use its boundaries', () => {
  const c = chart('11111','11111','11111','11111');
  c.repeat = {left:1,right:3,top:1,bottom:2};
  assert.deepEqual([0,1,2,3].map(n=>sequence(c,n).stitches),[5,3,3,5]);
  assert.equal(sequence(c,3).inBox,false);
});

test('Every symbol stands alone and produces one stitch, No Stitch and transparency produce none', () => {
  const c = chart('000000000003');
  c.grid[0][9] = NO_STITCH;
  const symbols = ['M1L','M1R','M1','YO','SSK','K2tog'];
  symbols.forEach((kind,i)=>{c.symbols[7-i]=kind});
  const {runs,stitches} = sequence(c,0);
  assert.deepEqual(runs.map(r=>r.symbol ?? r.count),[3,...symbols,2]);
  assert.equal(stitches,11);
  assert.equal(sequence(chart('.0.1.'),0).stitches,2);
  assert.deepEqual(sequence(chart('...'),0).runs,[]);
});

function combined(rows,customBack) {
  const project = newProject('canvas','Scarf');
  const grid = {...blankGrid(rows[0].length,rows.length),rows};
  const layer = newLayer(createMotif(grid,'Scarf'),0,0);
  if (customBack) Object.assign(layer,{backMode:'Custom',customBack});
  return fromComposer(project.id,project.name,{
    ...project.designs[0],width:grid.width,height:grid.height,layers:[layer],
    doubleKnit:true,yarns:{mc:'#000000',cc:'#FFFFFF'},
  });
}

test('Combined reads each chart row once and counts one pair per square', () => {
  const c = combined(['11001100','01100110']);
  const black = count => ({color:'#000000',count});
  const white = count => ({color:'#FFFFFF',count});
  const first = sequence(c,0), second = sequence(c,1);
  assert.deepEqual(first.runs,[black(1),white(2),black(2),white(2),black(1)]);
  assert.deepEqual(second.runs,[white(2),black(2),white(2),black(2)]);
  for (const row of [first,second]) assert.equal(knitCount(row.stitches,row.double,true),'8 pairs');
});

test('All four Combined codes keep their printed colors on both passes', () => {
  const c = combined(['0110','0110'],['1010','1010']);
  const colors = ['#000000','#FFFFFF','#ED999F','#708336'];
  const order = i => sequence(c,i).runs.map(r=>r.color);
  assert.deepEqual(order(0),[...colors].reverse());
  assert.deepEqual(order(1),colors);
  c.meta.direction = 'left';
  assert.deepEqual(order(0),colors);
  assert.deepEqual(order(1),[...colors].reverse());
});

test('Color contrast works for light and dark yarns', () => {
  assert.equal(yarnInk('#FFFFFF'),'#000000');
  assert.equal(yarnInk('#000000'),'#ffffff');
  assert.equal(yarnInk('#00FF00'),'#000000');
  assert.equal(yarnInk('#0000ff'),'#ffffff');
});

test('Repeat count safely defaults on older settings and rejects invalid multipliers', () => {
  for (const repeats of [undefined,0,-1,2.5,Infinity,Number.MAX_SAFE_INTEGER,'12']) {
    assert.equal(validRepeats(repeats),false);
    assert.equal(viewOptions({repeats},24).repeats,1);
  }
  assert.equal(viewOptions({repeats:12},24).repeats,12);
});
