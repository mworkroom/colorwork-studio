import test from 'node:test';
import assert from 'node:assert/strict';
import { blankGrid, clampArea, colorCounts, copyArea, createMotif, flipPixels, flood, inspectPixels, place, readMotif, rectangle, resizeCanvas, stroke, transparentEdges } from '../src/motif.ts';

const sample = {
  format: 'colorwork-motif-test', version: 1, name: 'Mask', width: 4, height: 3,
  origin: 'top-left', rowOrder: 'top-to-bottom', columnOrder: 'left-to-right',
  palette: ['#000000', '#FFFFFF'], rows: ['0110', '0101', '0010'],
};

test('test JSON retains top-left coordinates, one-cell edit, immutable source gauge and transparent codes', () => {
  const m = readMotif(sample);
  const rows = stroke(m.rows, {x: 1, y: 2}, {x: 1, y: 2}, '.');
  const reopened = readMotif(JSON.parse(JSON.stringify({ ...m, rows, gauge: { stitches: 30, rows: 41 } })));
  assert.deepEqual(reopened.rows, ['0110', '0101', '0.10']);
  assert.equal(reopened.id, m.id);
  assert.deepEqual(reopened.sourceGauge, { stitches: 32, rows: 44 });
  assert.deepEqual(reopened.gauge, { stitches: 30, rows: 41 });
  assert.equal(m.rows[2], '0010');
  assert.equal(colorCounts(reopened.rows).get('1'), 5);
});

test('flips move transparent cells inside the exact selection or the entire grid', () => {
  const rows = Object.freeze(['01234', '5.678', '9AB.C', 'DEFGH']);
  const area = { x: 1, y: 1, width: 3, height: 2 };
  assert.deepEqual(flipPixels(rows, 'horizontal', area), ['01234', '576.8', '9.BAC', 'DEFGH']);
  assert.deepEqual(flipPixels(rows, 'vertical', area), ['01234', '5AB.8', '9.67C', 'DEFGH']);
  assert.deepEqual(flipPixels(rows, 'horizontal'), ['43210', '876.5', 'C.BA9', 'HGFED']);
  assert.deepEqual(flipPixels(rows, 'vertical'), rows.slice().reverse());
  for (const direction of ['horizontal', 'vertical']) {
    for (const region of [null, area, { ...area, width: 1 }, { ...area, height: 1 }])
      assert.deepEqual(flipPixels(flipPixels(rows, direction, region), direction, region), rows);
  }
});

test('canvas padding and trim preserve internal gaps, palette, gauges, ID and PNG through JSON', () => {
  const m = { ...readMotif(sample), rows: ['0..1','....','..10'], gauge: {stitches:20,rows:32}, sourceImage:'data:image/png;base64,AAAA' };
  const padded = resizeCanvas(m, {left:2,right:1,top:1,bottom:2});
  assert.equal(padded.removed,0);
  assert.deepEqual(padded.motif.rows,['.......','..0..1.','.......','....10.','.......','.......']);
  const reopened = readMotif(JSON.parse(JSON.stringify(padded.motif)));
  assert.deepEqual(resizeCanvas(reopened, transparentEdges(reopened.rows)), {motif:m, removed:0});
  assert.equal(transparentEdges(m.rows),null);
  assert.equal(transparentEdges(['...','...']),null);
  const single = { ...m, rows:['....','...0','....'] };
  assert.deepEqual(resizeCanvas(single, transparentEdges(single.rows)).motif.rows, ['0']);
});

test('canvas crop counts painted cells once even at corners and with opposite padding', () => {
  const m = readMotif(sample);
  for (let top = -3; top <= 1; top++) for (let bottom = -3; bottom <= 1; bottom++)
    for (let left = -4; left <= 1; left++) for (let right = -4; right <= 1; right++) {
      const result = resizeCanvas(m, {top,bottom,left,right});
      const w = m.width+left+right, h = m.height+top+bottom;
      if (w <= 0 || h <= 0) { assert.equal(result,null); continue; }
      const rows = Array.from({length:h}, (_,y) =>
        Array.from({length:w}, (_,x) => m.rows[y-top]?.[x-left] ?? '.').join(''));
      assert.deepEqual(result.motif.rows,rows);
      assert.equal(result.removed,12 - rows.join('').replaceAll('.','').length);
    }
});

test('canvas limits reject fractional, empty and oversized grids', () => {
  const m = readMotif(sample);
  const resize = left => resizeCanvas(m,{left,top:0,right:0,bottom:0});
  for (const n of [-4, 0.5, 509, Infinity, NaN]) assert.equal(resize(n),null);
  assert.equal(resize(508).motif.width,512);
  assert.equal(resize(-3).motif.width,1);
});

test('rejects malformed grids, unsupported metadata and unsafe backup IDs', () => {
  for (const patch of [{width: 5}, {height: -1}, {version: 2}, {format: 'project'}, {origin: 'bottom-left'},
    {columnOrder: 'right-to-left'}, {rowOrder: 'bottom-to-top'}, {rows: ['1111','2222','0000']}, {palette: ['white']}])
    assert.throws(() => readMotif({ ...sample, ...patch }));
  const m = readMotif(sample);
  assert.throws(() => readMotif({ ...m, id: '../bad' }));
  assert.throws(() => readMotif({ ...m, gauge: { stitches: 0, rows: 44 } }));
  assert.throws(() => blankGrid(0, 10));
  assert.equal(createMotif(blankGrid(3, 2), 'new').rows[1], '...');
});

function pixels(rows, scale) {
  const w = rows[0].length * scale, h = rows.length * scale;
  const data = new Uint8ClampedArray(4 * w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const code = rows[Math.floor(y/scale)][Math.floor(x/scale)];
    const v = code === '1' ? 255 : code === '2' ? 254 : 0;
    data.set([v,v,v,code === '.' ? 0 : 255], (y*w+x)*4);
  }
  return { w,h,data };
}

test('all 16× block pixels must agree. Alternative exact grids and 1:1 imports retain close colors and transparency', () => {
  const rows = ['012.', '1000', '....'];
  for (const scale of [1, 3, 16]) {
    const { w,h,data } = pixels(rows, scale);
    const png = inspectPixels(w,h,data);
    assert.equal(png.defaultScale, scale);
    assert.deepEqual(png.restore(scale).rows, rows);
    assert.deepEqual(png.restore(scale).palette, ['#000000','#FFFFFF','#FEFEFE']);
    if (scale === 16) {
      assert.deepEqual(png.scales, [16,8,4,2,1]);
      data[0] = 1;
      assert.throws(() => inspectPixels(w,h,data).restore(16));
      data[3] = 128;
      assert.throws(() => inspectPixels(w,h,data));
    }
  }
});

test('48×64 motif at 16× resolves exactly, even when 1:1 exceeds the editor limit', () => {
  const rows = Array.from({length:64}, (_, i) => ('0'.repeat(i%48)+'1').padEnd(48,'0'));
  const {w,h,data} = pixels(rows, 16);
  const png = inspectPixels(w,h,data);
  assert.deepEqual(png.scales,[16,8,4,2]);
  // PNG colors are indexed by first appearance. This image starts in white.
  const restored = png.restore(png.defaultScale);
  assert.deepEqual(restored.palette, ['#FFFFFF', '#000000']);
  const blackFirst = restored.rows.map(row => [...row].map(n => restored.palette[+n] === '#FFFFFF' ? '1' : '0').join(''));
  assert.deepEqual(blackFirst, rows);
});

test('four-way fill and color removal distinguish closed interiors and diagonal pixels', () => {
  const rows = ['00000','01110','01010','01110','00000'];
  assert.equal(flood(rows, {x:0,y:0}, '.')[2], '.101.');
  assert.equal(flood(rows, {x:0,y:0}, '.', true)[2], '.1.1.');
  assert.deepEqual(flood(['01','10'], {x:0,y:0}, '1'), ['11','10']);
  assert.deepEqual(stroke(['.....'], {x:4,y:0},{x:0,y:0},'0'),['00000']);
});

test('reversed selections, overlapping moves, edge clamps and transparent paste preserve other pixels', () => {
  const a = rectangle({x:2,y:1},{x:0,y:0});
  const rows = ['01.10','10100'];
  const patch = copyArea(rows,a);
  assert.deepEqual(patch,['01.','101']);
  const to = clampArea({width:5,height:2},{...a,x:4,y:-1});
  assert.deepEqual(to,{...a,x:2,y:0});
  assert.deepEqual(place(rows,patch,to,a), ['..010','..101']);
  assert.deepEqual(place(rows,patch,{x:1,y:0}), ['00110','11010']);
  assert.deepEqual(rows, ['01.10','10100']);
});
