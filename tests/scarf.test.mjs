import test from 'node:test';
import assert from 'node:assert/strict';
import { blankGrid, createMotif } from '../src/motif.ts';
import {
  compose, currentDesign, duplicateDesign, layerBounds, layerHeight, layerWarning, measures,
  newLayer, newProject, panelCanvas, positionInPanel, readScarf, splitPages, transformLayer, updateDesign,
} from '../src/scarf.ts';

import { rowRange, sectionKeys } from '../src/workspace.ts';

const black = '#000000', white = '#FFFFFF';
const motif = createMotif({ ...blankGrid(3, 2), rows: ['1.0', '010'] }, 'Triangle');
const layer = newLayer(motif, 1, 0);

test('gauge and length targets update without changing the 836-row chart', () => {
  const d = currentDesign(newProject('free'));
  assert.deepEqual(measures(d), { cm: '15.6 × 190.0 cm', delta: 0 });
  const b = { ...d, gauge: { stitches: 30, rows: 41 } };
  assert.deepEqual(measures(b), { cm: '16.7 × 203.9 cm', delta: 16 });
  assert.equal(measures({ ...b, height: 820 }).delta, 0);
  assert.equal(measures({ ...d, height: 790 }).delta, -2);
});

test('bottom offsets, transparent cells, opaque black, order and hidden layers compose consistently', () => {
  const ground = newLayer(createMotif({ ...blankGrid(3, 1), rows: ['111'] }, 'Line'), 1, 1);
  const d = { ...currentDesign(newProject('free')), width: 4, height: 3, layers: [ground, layer] };
  assert.deepEqual(compose(d), [
    [black, black, black, black],
    [black, white, white, black],
    [black, black, white, black],
  ]);
  assert.equal(compose({ ...d, layers: [layer, ground] })[1][3], white);
  assert.equal(compose({ ...d, layers: [ground, { ...layer, visible: false }] })[1][3], white);
});

test('transformations keep the pinned grid and use integer cells', () => {
  assert.deepEqual(transformLayer({ ...layer, flipped: true }).rows, ['0.1', '010']);
  assert.deepEqual(transformLayer({ ...layer, turned: true }).rows, ['010', '0.1']);
  assert.deepEqual(transformLayer({ ...layer, inverted: true }).palette, [white, black]);
  assert.deepEqual(transformLayer({ ...layer, width: 6 }).rows, ['11..00', '11..00', '001100', '001100']);
  assert.equal(layerHeight(newLayer(createMotif(blankGrid(48, 64), 'Mask'), 1, 12), 24), 32);
  assert.deepEqual(motif.rows, ['1.0', '010']);
  assert.deepEqual(motif.palette, [black, white]);
});

test('overflow cannot silently crop visible layers during PDF export', () => {
  const wide = newLayer(createMotif(blankGrid(52, 64), 'Wide'), -1, 12);
  const d = { ...currentDesign(newProject('free')), layers: [wide] };
  assert.equal(layerWarning(d, wide), '2 stitches too wide');
  assert.equal(layerBounds(d, { ...layer, bottom: 835 }).outside, true);
  assert.throws(() => compose(d), /2 stitches too wide/);
  assert.equal(compose({ ...d, layers: [{ ...wide, visible: false }] }).length, 836);
});

test('a saved scarf keeps independent designs and placement edits and rejects invalid data', () => {
  const a = newProject('free');
  const b = duplicateDesign(updateDesign(a, { ...currentDesign(a), layers: [layer] }), 'B');
  const second = currentDesign(b);
  assert.notEqual(second.layers[0].id, layer.id);
  const edited = { ...second.layers[0], edited: blankGrid(3, 2) };
  const saved = updateDesign(b, { ...second, height: 820, layers: [edited] });
  const restore = () => readScarf(JSON.parse(JSON.stringify(saved)));
  const copy = restore();
  assert.equal(copy.designs[0].height, 836);
  assert.equal(currentDesign(copy).height, 820);
  assert.deepEqual(transformLayer(copy.designs[0].layers[0]).rows, motif.rows);
  assert.deepEqual(transformLayer(currentDesign(copy).layers[0]).rows, ['...', '...']);
  assert.deepEqual(currentDesign(copy).layers[0].source.rows, motif.rows);
  assert.throws(() => readScarf({ ...copy, activeId: 'missing' }));
  assert.throws(() => readScarf({ ...copy, designs: [second, second] }));
  currentDesign(copy).layers[0].edited.rows[0] = '00?';
  assert.throws(() => readScarf(copy));
});

test('PDF pages cover every row once starting at the bottom', () => {
  const pages = splitPages(836);
  assert.equal(pages.length, 9);
  assert.deepEqual(pages.at(-1), { first: 769, last: 836 });
  assert.deepEqual(pages.flatMap(({ first, last }) => Array.from({ length: last - first + 1 }, (_, i) => first + i)),
    Array.from({ length: 836 }, (_, i) => i + 1));
  assert.equal(splitPages(192).length, 2);
});

test('scarf panels assemble in knitting order, rotating whole sections including gaps', () => {
  const d = { ...currentDesign(newProject('scarf')), width: 3, height: 8,
    layout: { type: 'scarf', left: 2, neck: 4, right: 2 } };
  const sample = (section, rows, x = 0, bottom = 0) => {
    const grid = { width: rows[0].length, height: rows.length, palette: [black, white], rows };
    return { ...newLayer(createMotif(grid, section), x, bottom), section };
  };
  d.layers = [
    sample('left', ['110', '001']),
    sample('neck', ['1011', '0100', '1101']),
    sample('right', ['1'], 0, 0), sample('right', ['11'], 1, 1),
  ];
  assert.deepEqual(compose(d).map(row => row.map(c => c === white ? 1 : 0).join('')), [
    '001', '110', '101', '100', '011', '101', '110', '001',
  ]);
  assert.deepEqual(panelCanvas(d, 'neck').gauge, { stitches: 44, rows: 32 });
  assert.equal(panelCanvas(d, 'neck').width, 4);
  assert.equal(panelCanvas(d, 'neck').height, 3);
  assert.equal(panelCanvas(d, 'right').layers.length, 2);
  assert.deepEqual(d.layers[1].source.rows, ['1011', '0100', '1101']);
});

test('section lengths sum to the printable rows and malformed v2 backups fail safely', () => {
  const p = newProject('scarf');
  const d = currentDesign(p);
  assert.deepEqual(sectionKeys.map(k => rowRange(d.layout, k)), [
    {first:1,last:352}, {first:353,last:484}, {first:485,last:836},
  ]);
  d.layers = [positionInPanel(d, layer, 'neck', 120, 48)];
  const moved = positionInPanel(d, d.layers[0], 'right', 250, 999);
  assert.deepEqual([moved.section, moved.x, moved.bottom, moved.id], ['right',47,350,layer.id]);
  const copy = readScarf(JSON.parse(JSON.stringify(duplicateDesign(p, 'B'))));
  assert.equal(currentDesign(copy).layers[0].section, 'neck');
  assert.deepEqual(compose(currentDesign(copy)), compose(d));
  assert.throws(() => readScarf({ ...p, version: 1 }));
  assert.throws(() => readScarf({ ...p, designs: [{ ...d, height: 800 }] }));
  assert.throws(() => readScarf({ ...p, designs: [{ ...d, layers: [layer] }] }));
  assert.throws(() => readScarf({ ...p, designs: [{ ...d, layers: [{ ...layer, section: 'other' }] }] }));
  assert.throws(() => compose({ ...d, layers: [{ ...layer, section: 'neck', bottom: 49 }] }), /Outside/);
});
