import test from 'node:test';
import assert from 'node:assert/strict';
import { blankGrid, createMotif } from '../src/motif.ts';
import {
  compose, currentDesign, duplicateDesign, layerBounds, layerHeight, layerWarning, measures,
  newLayer, newScarf, readScarf, splitPages, transformLayer, updateDesign,
} from '../src/scarf.ts';

const black = '#000000', white = '#FFFFFF';
const motif = createMotif({ ...blankGrid(3, 2), rows: ['1.0', '010'] }, 'Triangle');
const layer = newLayer(motif, 1, 0);

test('gauge and length targets update without changing the 836-row chart', () => {
  const d = currentDesign(newScarf());
  assert.deepEqual(measures(d), { cm: '15.6 × 190.0 cm', delta: 0 });
  const b = { ...d, gauge: { stitches: 30, rows: 41 } };
  assert.deepEqual(measures(b), { cm: '16.7 × 203.9 cm', delta: 16 });
  assert.equal(measures({ ...b, height: 820 }).delta, 0);
  assert.equal(measures({ ...d, height: 790 }).delta, -2);
});

test('bottom offsets, transparent cells, opaque black, order and hidden layers compose consistently', () => {
  const ground = newLayer(createMotif({ ...blankGrid(3, 1), rows: ['111'] }, 'Line'), 1, 1);
  const d = { ...currentDesign(newScarf()), width: 4, height: 3, layers: [ground, layer] };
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
  const d = { ...currentDesign(newScarf()), layers: [wide] };
  assert.equal(layerWarning(d, wide), '2 stitches too wide');
  assert.equal(layerBounds(d, { ...layer, bottom: 835 }).outside, true);
  assert.throws(() => compose(d), /2 stitches too wide/);
  assert.equal(compose({ ...d, layers: [{ ...wide, visible: false }] }).length, 836);
});

test('a saved scarf keeps independent designs and placement edits and rejects invalid data', () => {
  const a = newScarf();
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
