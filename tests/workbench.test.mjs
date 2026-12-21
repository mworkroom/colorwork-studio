import test from 'node:test';
import assert from 'node:assert/strict';
import { createMotif } from '../src/motif.ts';
import { changeSectionBackground, changeYarn, compose, currentDesign, flipLayer, layerHeight, newLayer, newProject,
  panelCanvas, readScarf, sectionBackground, transformLayer, turnPlacement, turnRows, updateDesign } from '../src/scarf.ts';
import { backGrid, doubleChart, knittingRange, storeCustomRows } from '../src/doubleKnitting.ts';

const black = '#000000', white = '#FFFFFF', yarns = { mc: black, cc: white };
const motif = createMotif({ width: 3, height: 4, palette: [black, white], rows: ['.1.', '100', '101', '00.'] }, 'Test');
const make = section => ({ ...newLayer(motif, 1, 2), section });
function design(...layers) {
  return { ...currentDesign(newProject('scarf')), width: 9, height: 33, layers, doubleKnit: true,
    layout: { type: 'scarf', left: 10, neck: 11, right: 12 } };
}

test('section ground keeps artwork and manual back colors unless explicitly swapped', () => {
  const l = { ...make('left'), backMode: 'Custom', customBackground: '1', customBack: ['010','110','001','1..'] };
  const d = design(l, make('right'));
  for (const swap of [false, true]) {
    const changed = changeSectionBackground(d, 'left', white, swap, yarns);
    const proof = doubleChart(changed);
    assert.deepEqual(proof.yarns, yarns);
    assert.equal(sectionBackground(changed, 'left'), white);
    assert.equal(sectionBackground(proof.backDesign, 'left'), black);
    assert.equal(sectionBackground(proof.backDesign, 'right'), white);
    assert.equal(changed.layers[1], d.layers[1]);
    assert.deepEqual(transformLayer(changed.layers[0]).palette, swap ? [white, black] : [black, white]);
    assert.equal(backGrid(changed.layers[0], yarns, white).rows[0], swap ? '101' : '010');
    assert.equal(changed.layers[0].source, l.source);
  }
});

test('adaptive outlines and both grounds follow yarn changes independently', () => {
  const d = design(...['left','neck','right'].map(section => ({ ...make(section), backMode:'Adaptive Outline' })));
  const changed = changeSectionBackground(d, 'left', white, false, yarns);
  const next = changeYarn(changed, yarns, 'cc', '#9988aa', true);
  const { backDesign } = doubleChart(next);
  assert.equal(sectionBackground(next, 'left'), '#9988AA');
  assert.equal(sectionBackground(backDesign, 'neck'), '#9988AA');
  assert.equal(compose(next).at(-6)[2], black);
  assert.equal(compose(backDesign).at(-6)[6], '#9988AA');
  assert.equal(compose(next)[2][6], '#9988AA');
  assert.equal(compose(backDesign)[2][2], black);
});

test('layer flips follow visible axes for scaled, turned and mirrored placements including custom backs', () => {
  for (const turned of [false, true]) for (const flipped of [false, true]) {
    const l = { ...make('left'), turned, flipped, width: 5, inverted: true,
      backMode: 'Custom', customBack: ['010','110','001','1..'] };
    for (const layer of [l, turnPlacement({ ...l, section: 'neck' }, 9, true)]) {
      for (const direction of ['vertical', 'horizontal']) {
        const next = flipLayer(layer, direction);
        const expected = rows => direction === 'vertical' ? rows.slice().reverse() : rows.map(s => [...s].reverse().join(''));
        assert.deepEqual(transformLayer(next).rows, expected(transformLayer(layer).rows));
        assert.deepEqual(backGrid(next, yarns, black).rows, expected(backGrid(layer, yarns, black).rows));
        assert.equal(next.source, layer.source);
        assert.deepEqual(flipLayer(next, direction), layer);
      }
    }
  }
});

test('turning the neck preserves exact resized pixels, transforms and editable backs', () => {
  for (const flipped of [false, true]) for (const turned of [false, true]) for (const width of [2, 4, 5]) {
    const l = { ...make('neck'), flipped, turned, width, inverted: true };
    const saved = turnPlacement(l, 9, true);
    const d = design(saved);
    const raw = transformLayer(l);
    const expected = turnRows(raw.rows, true);
    assert.deepEqual(transformLayer(saved).rows, expected);
    const canvas = panelCanvas(d, 'neck', true);
    assert.deepEqual([canvas.width, canvas.height, canvas.gauge], [9, 11, d.gauge]);
    assert.deepEqual(transformLayer(canvas.layers[0]), raw);
    assert.deepEqual(knittingRange(d, saved), {first: 13, last: 12 + layerHeight(l)});
    const back = panelCanvas(doubleChart(d).backDesign, 'neck', true).layers[0];
    assert.deepEqual(transformLayer(back).rows, backGrid(l, yarns, black, true).rows);
    const customBack = storeCustomRows(saved, expected);
    assert.deepEqual(backGrid({ ...saved, customBack, backMode: 'Custom' }, yarns, black).rows, expected);
    // Older horizontal placements can have non-reversible rounded sizes.
    const old = { ...l, source: { ...motif, width: 4, height: 3, rows: ['1100','0101','001.'] } };
    const shown = turnPlacement(old, 9, false);
    assert.deepEqual(transformLayer(shown).rows, turnRows(transformLayer(old).rows, false));
    assert.deepEqual(transformLayer(turnPlacement(shown, 9, true)), transformLayer(old));
  }
});

test('output swaps outside faces at exact section boundaries while keeping the design unchanged', () => {
  const p = newProject('scarf');
  const d = changeSectionBackground(design(...['left','neck','right'].map(section =>
    ({ ...make(section), backMode: 'Readable' }))), 'left', white, false, yarns);
  const original = doubleChart(d);
  const a = compose(d), b = compose(original.backDesign);
  for (const key of ['left','neck','right']) {
    const next = { ...d, layout: { ...d.layout, swapFaces: { [key]: true } } };
    const project = updateDesign({ ...p, activeId: d.id, designs: [d] }, next);
    const copy = currentDesign(readScarf(JSON.parse(JSON.stringify(project))));
    const result = doubleChart(copy);
    assert.deepEqual(compose(copy), a);
    assert.deepEqual(compose(result.backDesign), b);
    for (let r = 0; r < d.height; r++) {
      if ((r < 12 ? 'right' : r < 23 ? 'neck' : 'left') !== key)
        assert.equal(result.chart.rows[r], original.chart.rows[r]);
      else for (let x = 0; x < d.width; x++) {
        const pair = b[r][x] + a[r][d.width - 1 - x];
        assert.equal(+result.chart.rows[r][x], [black+white, white+black, white+white, black+black].indexOf(pair));
      }
    }
  }
});
