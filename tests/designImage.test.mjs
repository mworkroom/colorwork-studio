import test from 'node:test';
import assert from 'node:assert/strict';
import { currentDesign, newProject, newLayer, compose } from '../src/scarf.ts';
import { createMotif } from '../src/motif.ts';
import { doubleChart } from '../src/doubleKnitting.ts';
import { chartPixels } from '../src/scarfPdf.ts';
import { designImage, imageScales, imageSize } from '../src/designImage.ts';

const motif = createMotif({ width: 3, height: 2, rows: ['.11','1.0'], palette: ['#000000','#FFFFFF'] }, 'Mark');
const options = { view:'worn', face:'front', knit:true };

test('worn keeps all panels upright in board coordinates, using the neck gauge horizontally', () => {
  const d = currentDesign(newProject('scarf'));
  d.gauge = { stitches: 20, rows: 40 };
  d.layout.left = 300;
  d.height -= 52;
  d.layout.backgrounds = { left:'#203142', neck:'#ABCDEF' };
  d.layers.push({ ...newLayer(motif,0,0), section:'right' },
    { ...newLayer(motif,3,0), section:'neck' }, { ...newLayer(motif,-12,0), section:'left', visible:false });
  const before = JSON.stringify(d);
  const plan = designImage(d, undefined, options);
  const [neck, left, right] = plan.pieces;
  assert.equal(neck.width, 66);
  assert.equal(neck.height, 50);
  assert.equal(neck.x * 2 + neck.width, plan.width);
  assert.equal(left.height, 150);
  assert.equal(right.height, 176);
  assert.equal(left.y, right.y);
  assert.equal(plan.height, right.y + right.height);
  assert.deepEqual(neck.pixels.at(-1).slice(3,6), ['#FFFFFF','#ABCDEF','#000000']);
  assert.equal(left.pixels.at(-1)[0], '#203142');
  assert.deepEqual(right.pixels.at(-2).slice(0,3), ['#000000','#FFFFFF','#FFFFFF']);
  assert.deepEqual(designImage(d, undefined, {...options, view:'flat'}).pieces[0].pixels, compose(d));
  assert.equal(JSON.stringify(d), before);
});

test('flat A and B match both PDF faces including swapped output, worn remains independent', () => {
  const project = newProject('scarf');
  const d = currentDesign(project);
  d.doubleKnit = true;
  d.layout.backgrounds = {left:'#FFFFFF'};
  d.layers = ['left','neck','right'].map((section,i) => ({ ...newLayer(motif,3,4), section,
    backMode:['Readable','Adaptive Outline','Standard'][i] }));
  const both = { ...options, face:'both', knit:false };
  const original = designImage(d,doubleChart(d).backDesign,both);
  d.layout.swapFaces = {left:true, neck:true, right:true};
  const before = JSON.stringify(d);
  const { backDesign } = doubleChart(d);
  assert.deepEqual(designImage(d,backDesign,both), original);
  const plan = designImage(d,backDesign,{...both,view:'flat'});
  assert.equal(plan.pieces.length, 2);
  assert(plan.pieces[1].x > d.width);
  for (const [i, face] of ['front','back'].entries()) {
    const expected = chartPixels(project,face).pixels;
    assert.deepEqual(plan.pieces[i].pixels,expected);
    const single = designImage(d,backDesign,{...both,view:'flat',face});
    assert.deepEqual(single.pieces[0].pixels,expected);
    assert.deepEqual(imageSize(single,1),{width:50,height:836});
  }
  assert.equal(JSON.stringify(d), before);
});

test('free canvas has no extra margins, respects layer order and reports invalid placements', () => {
  const d = currentDesign(newProject('free'));
  d.width = 48;
  d.height = 64;
  d.layers.push(newLayer(motif,1,0), newLayer(motif,0,0));
  const plan = designImage(d,undefined,{...options,knit:false});
  assert.equal(plan.pieces.length,1);
  assert.deepEqual(plan.pieces[0].pixels.at(-1).slice(0,3), ['#FFFFFF','#FFFFFF','#000000']);
  assert.deepEqual(imageSize(plan,8),{width:384,height:512});
  assert(imageScales(plan).includes(1));
  d.layers[0].x = -1;
  assert.throws(() => designImage(d,undefined,options),/Move, resize or hide/);
});

test('PNG choices retain each row and stay within canvas limits for long scarves', () => {
  const d = currentDesign(newProject('free'));
  d.width = 256;
  d.height = 4096;
  d.gauge = {stitches:20,rows:30};
  const plan = designImage(d,undefined,options);
  const scales = imageScales(plan);
  assert(scales.length);
  for (const scale of scales) {
    const {width,height} = imageSize(plan,scale);
    assert(height >= d.height && height <= 16384 && width*height <= 16777216);
  }
  assert.deepEqual(imageScales({...plan, height:4096, ratio:1}),[1,2,4]);
  assert.deepEqual(imageScales({...plan, height:40960, ratio:10}),[]);
});
