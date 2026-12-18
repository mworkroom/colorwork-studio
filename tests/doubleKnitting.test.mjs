import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif } from '../src/motif.ts';
import { backModes, changeBackground, changeYarn, currentDesign, matchMonochrome, newLayer, newProject, compose, outlineRows, readScarf, updateDesign, transformLayer } from '../src/scarf.ts';
import { backGrid, chartPalette, customRows, doubleChart, inferYarns, instructions, knittingRange, pairs } from '../src/doubleKnitting.ts';

const yarns = { mc: '#000000', cc: '#FFFFFF' };
const letter = ['11111', '10000', '11110', '10000', '10000'];
function motif(rows = letter, palette = [yarns.mc, yarns.cc]) {
  return createMotif({ width: rows[0].length, height: rows.length, rows, palette }, 'Letter');
}
const layer = (section, props) => ({ ...newLayer(motif(), 1, 2), section, ...props });
const scarf = layers => ({ ...currentDesign(newProject('scarf')), doubleKnit: true, width: 9,
  height: 35, layout: { type: 'scarf', left: 10, neck: 12, right: 13 }, layers });

test('Adaptive Outline uses four neighbors and the outside, without growing or following color boundaries', () => {
  assert.deepEqual(backModes, ['Standard', 'Readable', 'Identical', 'Adaptive Outline', 'Custom']);
  const rows = ['00000','00000','00.00','00000','00000'];
  assert.deepEqual(outlineRows(rows,'1'), ['11111','10101','11.11','10101','11111']);
  assert.deepEqual(outlineRows(['11111','10101','11011','10001','11111'],'0'),
    ['00000','00100','01010','00000','00000']);
  assert.deepEqual(outlineRows(['.1.'],'0'), ['.0.']);
  assert.deepEqual(outlineRows(['...'],'1'), ['...']);
});

test('Adaptive Outline changes each face independently and keeps original pixels, placement and other layers intact', () => {
  const p = newProject('free');
  const source = motif(['.000.', '00000', '00100', '00000', '.000.']);
  const l = { ...newLayer(source,0,0), backMode:'Adaptive Outline' };
  const sibling = { ...newLayer(source,5,0), backMode:'Identical' };
  const d = { ...currentDesign(p), width:10, height:5, doubleKnit:true, layers:[l,sibling] };
  const before = structuredClone(d);
  const { backDesign, chart, yarns: inferred } = doubleChart(d);
  const front = compose(d), back = compose(backDesign);
  const expectedA = ['01110','10001','10101','10001','01110'];
  const expectedB = ['10001','00000','00100','00000','10001'];
  for (let y=0; y<5; y++) {
    assert.deepEqual(front[y], [...(expectedA[y]+source.rows[y].replaceAll('.','0'))].map(c=>source.palette[c]));
    assert.deepEqual(back[y], [...expectedB[y].repeat(2)].map(c=>source.palette[c]));
    for (let x=0; x<10; x++) {
      const pair = pairs[chart.rows[y][x]];
      assert.equal(inferred[pair.front.toLowerCase()],front[y][x]);
      assert.equal(inferred[pair.back.toLowerCase()],back[y][9-x]);
    }
  }
  assert.deepEqual(d,before);
  assert.equal(compose({...d,doubleKnit:false})[0][2],yarns.mc);
  const copy = currentDesign(readScarf(JSON.parse(JSON.stringify(updateDesign(p,d)))));
  assert.equal(copy.layers[0].backMode,'Adaptive Outline');
  assert.deepEqual(doubleChart(copy).chart,chart);
});

test('the outline is one final cell after scaling, turning, mirroring and swapping colors', () => {
  const l = layer('neck',{ source:motif(['000','010','000']),width:6,turned:true,flipped:true,inverted:true,backMode:'Adaptive Outline' });
  const grid = backGrid(l, yarns, yarns.mc);
  assert.deepEqual(grid.rows, ['111111','100001','101101','101101','100001','111111']);
  const d = scarf([l]);
  const {backDesign} = doubleChart(d);
  assert.equal(backDesign.layers[0].bottom,1);
  assert.deepEqual(transformLayer(backDesign.layers[0]).rows,grid.rows);
});

test('a single-color motif picks up both project yarns and changing swatches leaves the library alone', () => {
  const l = layer('left',{source:motif(['000','000','000'],['#000000']),width:3,backMode:'Adaptive Outline'});
  const d = changeYarn(scarf([l]),yarns,'cc','#fea234',true);
  const next = changeYarn(d,d.yarns,'mc','#142c52',true);
  assert.deepEqual(compose(next).at(-4).slice(1,4),['#FEA234','#142C52','#FEA234']);
  const back = compose(doubleChart(next).backDesign);
  assert.deepEqual(back.at(-4).slice(5,8),Array(3).fill('#142C52'));
  assert.deepEqual(l.source.palette,['#000000']);
});

test('four chart symbols distinguish all yarn pairs and swap knit/purl on the return row', () => {
  const l = { ...newLayer(motif(['0110']), 0, 0), backMode: 'Custom', customBack: ['1010'] };
  const d = { ...currentDesign(newProject('free')), width: 4, height: 1, layers: [l] };
  const { chart, counts } = doubleChart(d);
  assert.deepEqual(chart.rows, ['0123']);
  assert.deepEqual(counts, [1,1,1,1]);
  assert.deepEqual(pairs.map((_,i) => instructions(i, 'A')), ['K MC, P CC', 'K CC, P MC', 'K CC, P CC', 'K MC, P MC']);
  assert.deepEqual(pairs.map((_,i) => instructions(i, 'B')), ['K CC, P MC', 'K MC, P CC', 'K CC, P CC', 'K MC, P MC']);
});

test('Standard mirrors each assembled section including margins, overlaps and transparency', () => {
  const layers = ['left', 'neck', 'right'].flatMap(section => [
    layer(section, { turned: true, width: 6 }),
    layer(section, { source: motif(['1..','.01']), width: 3, x: 2, flipped: true, inverted: true }),
    layer(section, { visible: false, bottom: 100, source: motif(['0'], ['#FE0000']) }),
  ]);
  const d = scarf(layers);
  const before = structuredClone(d);
  const { chart, counts } = doubleChart(d);
  assert.deepEqual(chart.rows, compose(d).map(row => row.map(color => color === yarns.mc ? 0 : 1).join('')));
  assert.equal(counts[2] + counts[3], 0);
  assert.deepEqual(d, before);
});

test('Readable keeps an asymmetric F legible on both faces of all three sections', () => {
  const layers = ['left','neck','right'].map(section => layer(section, { backMode: 'Readable', bottom: 1 }));
  const d = scarf(layers);
  const { backDesign, chart } = doubleChart(d);
  assert.deepEqual(backDesign.layers.map(l => [l.x, l.bottom]), [[3,1],[1,3],[3,1]]);
  assert.deepEqual(layers.map(l => knittingRange(d, l)), [{first:2,last:6},{first:12,last:16},{first:30,last:34}]);
  for (const l of backDesign.layers) assert.deepEqual(transformLayer(l).rows, letter);
  assert.deepEqual(chart.rows.slice(-6,-1).map(row => row.slice(1,6)), ['11111','20003','21113','20003','20003']);
  const front = compose(d), back = compose(backDesign);
  chart.rows.forEach((row, i) => [...row].forEach((cell, x) => {
    assert.equal(yarns[pairs[+cell].front.toLowerCase()], front[i][x]);
    assert.equal(yarns[pairs[+cell].back.toLowerCase()], back[i][d.width - 1 - x]);
  }));
});

test('Identical keeps colors, custom art follows the placement and survives a resize', () => {
  const l = layer('left', { backMode: 'Identical' });
  assert.deepEqual(backGrid(l, yarns, yarns.mc).rows, ['00000','01111','00001','01111','01111']);
  assert.equal(doubleChart(scarf([l])).chart.rows.at(-7).slice(1,6), '22222');
  const custom = { ...l, turned: true, flipped: true, inverted: true, backMode: 'Custom' };
  const drawing = ['0..11', ...letter.slice(1)];
  custom.customBack = customRows(custom, drawing);
  assert.deepEqual(backGrid(custom, yarns, yarns.mc).rows, drawing);
  assert.deepEqual(backGrid({ ...custom, width: 10 }, yarns, yarns.mc).rows[0], '00....1111');
  assert.deepEqual(backGrid({ ...custom, turned: false, flipped: false, inverted: false }, yarns, yarns.mc).rows.at(-1), '1..00');
});

test('automatic and manual yarn roles allow colored designs and reject visible unmatched colors', () => {
  const l = layer('neck', { source: motif(letter, ['#000000', '#1e2398']) });
  const d = scarf([l]);
  assert.deepEqual(doubleChart(d).yarns, { cc: '#1E2398', mc: '#000000' });
  assert.throws(() => doubleChart(d, yarns), /Letter uses #1e2398/);
  assert.throws(() => doubleChart(d, { ...yarns, mc: '#ffffff' }), /distinct/);
  assert.throws(() => doubleChart({ ...d, layers: [...d.layers, layer('right')] }), /Letter uses/);
  assert.throws(() => doubleChart({ ...d, background: '#EE3344' }, yarns), /Background/);
  assert.deepEqual(doubleChart(scarf([]), { mc: yarns.cc, cc: yarns.mc }).counts, [0,315,0,0]);
});

test('MC counts the final visible front, with background winning ties', () => {
  const base = newLayer(motif(['1111']),0,0);
  const cover = newLayer(motif(['00..']),0,0);
  const d = { ...currentDesign(newProject('free')), width:4, height:1, layers:[base, cover] };
  assert.deepEqual(inferYarns(d), yarns);
  const moreWhite = { ...d, layers:[base, {...cover, visible:false}] };
  assert.deepEqual(doubleChart(moreWhite).yarns, {mc:yarns.cc,cc:yarns.mc});
  assert.deepEqual(doubleChart({...moreWhite,yarns}).yarns, yarns);
  assert.deepEqual(inferYarns({...d, layers:[], background:'#FFFFFF'}), {mc:yarns.cc,cc:yarns.mc});
});

test('changing background swaps matching placement colors, preserves sources and round-trips', () => {
  const p = newProject('scarf');
  const l = layer('right', {backMode:'Readable'});
  const d = { ...currentDesign(p), doubleKnit:true, layers:[l] };
  const navy = changeBackground(d, '#142c52', true);
  const proof = doubleChart(navy);
  assert.deepEqual(proof.yarns,{mc:'#142C52',cc:'#FFFFFF'});
  assert.equal(proof.chart.palette[0], '#142C52');
  assert.deepEqual(proof.chart.rows, doubleChart(d).chart.rows);
  assert.deepEqual(navy.layers[0].source.palette, ['#000000','#FFFFFF']);
  assert.deepEqual(matchMonochrome(l,navy.background,proof.yarns).edited.palette, navy.layers[0].edited.palette);
  const swapped = changeBackground(navy,'#FFFFFF', true);
  assert.deepEqual(swapped.layers[0].edited.palette, ['#FFFFFF','#142C52']);
  assert.deepEqual(changeBackground(d,'#142C52',false).layers, d.layers);
  assert.deepEqual(chartPalette({mc:'#ED999F',cc:'#FFFFFF'}),pairs.map(p=>p.color));
  const copy = readScarf(JSON.parse(JSON.stringify(updateDesign(p,navy))));
  assert.deepEqual(doubleChart(currentDesign(copy)).chart,proof.chart);
});

test('old auto-matched custom backs keep their actual colors across role changes', () => {
  const p = newProject('free');
  const l = {...newLayer(motif(['0110']),0,0), backMode:'Custom', customBack:['0101']};
  const d = {...currentDesign(p),doubleKnit:true,width:4,height:1,layers:[l]};
  const old = currentDesign(readScarf(updateDesign(p,d)));
  assert.equal(old.layers[0].customBackground,'0');
  const expected = [[yarns.mc,yarns.cc,yarns.mc,yarns.cc]];
  assert.deepEqual(compose(doubleChart(old).backDesign),expected);
  assert.deepEqual(compose(doubleChart(old,{mc:yarns.cc,cc:yarns.mc}).backDesign),expected);
});

test('v1 and v2 workspaces opt into v3 without losing custom backs when toggled off', () => {
  for (const kind of ['scarf', 'free']) {
    const original = newProject(kind);
    const d = currentDesign(readScarf(original));
    const l = layer(d.layout ? 'right' : undefined, { backMode:'Custom', customBack:letter });
    const p = updateDesign(original, { ...d, doubleKnit:true, yarns, layers:[l] });
    assert.equal(p.version, 3);
    const copy = readScarf(JSON.parse(JSON.stringify(p)));
    const off = updateDesign(copy, {...currentDesign(copy), doubleKnit:false});
    assert.deepEqual(currentDesign(readScarf(off)).layers[0].customBack, letter);
    for (const fields of [{backMode:'Unknown'}, {customBack:undefined}, {customBack:['1','00']}, {customBack:['.2']}]) {
      assert.throws(() => readScarf(updateDesign(p, { ...d, layers:[{...l,...fields}] })), /Invalid/);
    }
    assert.throws(() => readScarf({ ...p, version:original.version }), /Invalid/);
  }
});
