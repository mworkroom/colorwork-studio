import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fabricLayout, fabricTile } from '../src/fabric.ts';
import { stroke } from '../src/motif.ts';

const grid = {
  width: 3, height: 2, rows: ['01.', '220'],
  palette: ['#ff0000', '#00ff00', '#0000ff'],
};
const pitch = 32;
const pixel = (tile, x, y) => {
  const start = (y * tile.width + x) * 4;
  return Array.from(tile.pixels.subarray(start, start + 4));
};
const tileFor = (direction, background) => fabricTile(grid, direction, background, pitch);

test('direction moves only the stitch tips, including across the top and bottom seam', () => {
  const up = tileFor('top-down');
  const down = tileFor('bottom-up');
  const red = (tile, x, y) => pixel(tile, x, y)[0] > 100;
  // The red stitch in the top left points up into the previous repeat,
  // or down into the row below. Its outer legs go the other way.
  assert.ok(red(up, 16, 60) && !red(up, 16, 36));
  assert.ok(red(down, 16, 36) && !red(down, 16, 60));
  assert.ok(red(up, 3, 36) && red(down, 3, 60));
  for (const tile of [up, down]) {
    assert.ok(pixel(tile, 48, 16)[1] > 100);
    assert.ok(pixel(tile, 16, 48)[2] > 100);
    assert.equal(pixel(tile, 80, 16)[3], 0);
    assert.equal(tile.pixels.filter((v, i) => i % 4 === 3 && v === 0).length, pitch ** 2);
  }
});

test('background is display only, and a one-cell draft paints exactly one stitch per tile', () => {
  const cells = stroke(grid.rows, { x: 2, y: 0 }, { x: 2, y: 0 }, '1');
  const draft = fabricTile({ ...grid, rows: cells }, 'top-down', undefined, pitch);
  assert.deepEqual(draft.pixels, tileFor('top-down', '#00ff00').pixels);
  assert.equal(grid.rows[0], '01.');
  assert.equal(pixel(tileFor('top-down'), 80, 16)[3], 0);
});

test('a 6 by 12 repeat respects stitch and row gauge, fit and independent zoom', () => {
  const motif = { width: 6, height: 12 };
  const gauge = { stitches: 22, rows: 21 };
  const fit = fabricLayout(motif, gauge, 420, 528, null);
  assert.equal(fit.tileHeight, 176);
  assert.ok(Math.abs(fit.tileWidth - 84) < 1e-9);
  const zoom = fabricLayout(motif, gauge, 420, 528, 21);
  assert.equal(zoom.tileHeight, 264);
  assert.equal(zoom.tileWidth, 126);
  const tall = fabricLayout(motif, { stitches: 999, rows: 1 }, 420, 528, null);
  assert.ok(tall.tileWidth > 0 && tall.tileHeight <= 528);
});

test('a large repeat has a bounded raster even at high zoom', () => {
  const large = { ...grid, width: 512, height: 512, rows: Array(512).fill('0'.repeat(512)) };
  const tile = fabricTile(large, 'bottom-up', undefined, 128);
  assert.ok(tile.width <= 2048 && tile.height <= 2048);
  assert.equal(pixel(tile, tile.width - 1, tile.height - 1)[3], 255);
});
