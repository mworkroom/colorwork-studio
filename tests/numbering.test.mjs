import assert from 'node:assert/strict';
import test from 'node:test';
import { axisNumbers, printedNumbering, repeatIndices, repeatNumbers } from '../src/model.ts';
import { isTenMark, labelIndices } from '../src/chartGuides.ts';

test('Ghostface guides mark the far edge of each group counted from the bottom right', () => {
  const edges = numbers => numbers.flatMap((n, i) => isTenMark(n) ? [i] : []);
  assert.deepEqual(edges(axisNumbers(48, 48, -1)), [8, 18, 28, 38]);
  assert.deepEqual(edges(axisNumbers(64, 1, 1)), [4, 14, 24, 34, 44, 54]);
  assert.deepEqual(edges([20, 15, 10, 5, 0]), [0, 2]);
  assert.deepEqual(edges(axisNumbers(8, 6, 2)), [0, 5]);
});

test('tight PDF axes keep the reading start and tens without overlapping adjacent labels', () => {
  const numbers = axisNumbers(64, 64, -1);
  assert.equal(labelIndices(numbers, 1).size, 64);
  for (const spacing of [2, 3, 4]) {
    const visible = [...labelIndices(numbers, spacing)].sort((a, b) => a - b).map(i => numbers[i]);
    assert.equal(visible.at(-1), 1);
    assert.deepEqual(visible.filter(isTenMark), [60, 50, 40, 30, 20, 10]);
    assert.ok(visible.every((n, i) => !i || visible[i - 1] - n >= spacing));
  }
  assert.deepEqual([...labelIndices([10, 9], 2)], [1]);
});

test('legacy numbering and already reversed numbering agree at every cell', () => {
  assert.deepEqual(axisNumbers(4, 1, 1), [4, 3, 2, 1]);
  assert.deepEqual(axisNumbers(4, 4, -1), [4, 3, 2, 1]);
  assert.deepEqual(axisNumbers(3, 5, 2), [9, 7, 5]);
  assert.deepEqual(axisNumbers(3, 9, -2), [9, 7, 5]);
  assert.deepEqual(axisNumbers(1, 1, 1), [1]);
});

test('new imports store top and left labels while counting from the bottom right', () => {
  const { rowStart, rowStep, colStart, colStep } = printedNumbering(3, 4, 7, 2, 2, 1);
  assert.deepEqual([rowStart, rowStep, colStart, colStep], [11, -2, 5, -1]);
  assert.deepEqual(axisNumbers(3, rowStart, rowStep), [11, 9, 7]);
  assert.deepEqual(axisNumbers(4, colStart, colStep), [5, 4, 3, 2]);
});

test('repeat boundaries use the displayed numbers without moving the stored box', () => {
  const rows = axisNumbers(5, 1, 2);
  const cols = axisNumbers(7, 7, -1);
  const box = { left: 2, right: 6, top: 1, bottom: 3 };
  const labels = repeatNumbers(rows, cols, box);
  assert.deepEqual(labels, { left: 5, right: 1, top: 7, bottom: 3 });
  assert.deepEqual(repeatIndices(rows, cols, labels), box);
  assert.deepEqual(repeatIndices(rows, cols, repeatNumbers(rows, cols, null)), { left: 6, right: 6, top: 4, bottom: 4 });
  for (const invalid of [{ top: 6 }, { left: 8 }, { bottom: 9 }, { right: 6 }, { right: 0 }]) {
    assert.equal(repeatIndices(rows, cols, { ...labels, ...invalid }), null);
  }
});
